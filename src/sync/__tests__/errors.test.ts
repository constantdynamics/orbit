// §7: toSyncError classifies by type/name/code (never message text) — tested
// with REAL error objects produced by Node 24 (fetch, WebCrypto, AbortSignal,
// PostgREST-shaped responses through the real RPC client).
import { describe, expect, it } from "vitest";
import { dutch, ERROR_ACTION, errorFromResponse, STATUS_TEXT, SyncError, type SyncErrorKind, toSyncError } from "../errors";
import { FakeServer, PgError } from "../testing/fakeServer";
import { createRpcClient } from "../transport";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function caught(fn: () => unknown | Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  throw new Error("expected a throw");
}

/** A webpack ChunkLoadError exactly as the runtime builds it (webpack/lib/runtime/LoadScriptRuntimeModule). */
function chunkLoadError(): Error {
  const e = new Error();
  e.message = "Loading chunk 912 failed.\n(error: https://constantdynamics.github.io/orbit/_next/static/chunks/912.abc.js)";
  e.name = "ChunkLoadError";
  return e;
}

class CPaceError extends Error {
  override name = "CPaceError";
}

async function aesKey(usages: KeyUsage[]) {
  return crypto.subtle.importKey("raw", crypto.getRandomValues(new Uint8Array(32)), { name: "AES-GCM" }, false, usages);
}

describe("toSyncError (real error objects)", () => {
  const server = new FakeServer();
  server.define("orbit2_raise", ["p_code"], (a) => {
    throw new PgError(String(a.p_code));
  });
  const client = server.client();

  const table: [string, () => Promise<unknown>, SyncErrorKind][] = [
    ["fetch TypeError (connection refused)", () => caught(() => fetch("http://127.0.0.1:1/")), "offline"],
    ["fetch TypeError (unsupported scheme)", () => caught(() => fetch("foo://bar")), "offline"],
    ["RPC client: network failure", () => caught(() => createRpcClient({ url: "http://127.0.0.1:1" }).rpc("orbit2_check", {})), "offline"],
    [
      "RPC client: our own 20 s timeout (shortened)",
      () =>
        caught(() =>
          createRpcClient({
            url: "https://x.test",
            timeoutMs: 5,
            fetch: (_u, init) => new Promise((_r, rej) => init.signal?.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError")))),
          }).rpc("orbit2_check", {}),
        ),
      "timeout",
    ],
    ["AbortError DOMException", async () => caught(async () => {
      const c = new AbortController();
      const p = fetch("http://10.255.255.1/", { signal: c.signal });
      c.abort();
      await p;
    }), "timeout"],
    ["AbortSignal.timeout() reason (TimeoutError)", async () => {
      const s = AbortSignal.timeout(1);
      await sleep(10);
      return s.reason;
    }, "timeout"],
    ["SQLSTATE 28000 via PostgREST", () => caught(() => client.rpc("orbit2_raise", { p_code: "28000" })), "auth"],
    ["OR429 via PostgREST", () => caught(() => client.rpc("orbit2_raise", { p_code: "OR429" })), "rate"],
    ["OR413 via PostgREST", () => caught(() => client.rpc("orbit2_raise", { p_code: "OR413" })), "server"],
    ["22023 via PostgREST", () => caught(() => client.rpc("orbit2_raise", { p_code: "22023" })), "server"],
    ["PGRST202 (function not found, HTTP 404)", () => caught(() => client.rpc("orbit2_pair_open", { p_space: "x" })), "server-outdated"],
    ["HTTP 404 with an HTML body", () => caught(() => createRpcClient({ url: "https://x.test", fetch: async () => new Response("<html>404</html>", { status: 404 }) }).rpc("orbit2_check", {})), "server-outdated"],
    ["HTTP 502 with an HTML body", () => caught(() => createRpcClient({ url: "https://x.test", fetch: async () => new Response("<html>bad gateway</html>", { status: 502 }) }).rpc("orbit2_check", {})), "server"],
    ["HTTP 200 with a non-JSON body", () => caught(() => createRpcClient({ url: "https://x.test", fetch: async () => new Response("oops", { status: 200 }) }).rpc("orbit2_check", {})), "server"],
    ["AES-GCM tag failure (OperationError)", async () => {
      const iv = new Uint8Array(12);
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(["encrypt"]), new Uint8Array([1])));
      const other = await aesKey(["decrypt"]);
      return caught(() => crypto.subtle.decrypt({ name: "AES-GCM", iv }, other, ct));
    }, "crypto"],
    ["WebCrypto DataError (bad key length)", () => caught(() => crypto.subtle.importKey("raw", new Uint8Array(5), { name: "AES-GCM" }, false, ["encrypt"])), "crypto"],
    ["WebCrypto InvalidAccessError (wrong usage)", async () => {
      const k = await aesKey(["encrypt"]);
      return caught(() => crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(12) }, k, new Uint8Array(32)));
    }, "crypto"],
    ["WebCrypto NotSupportedError (unknown algorithm)", () => caught(() => crypto.subtle.importKey("raw", new Uint8Array(32), { name: "ROT13" }, false, ["encrypt"])), "unsupported"],
    ["webpack ChunkLoadError", async () => chunkLoadError(), "stale-build"],
    ["CPaceError (responder B)", async () => new CPaceError("CPace: invalid point encoding"), "code-gone"],
    ["SyntaxError from JSON.parse", () => caught(() => JSON.parse("{")), "server"],
    ["plain Error that only LOOKS like a network error", async () => new Error("Failed to fetch"), "server"],
    ["RangeError", async () => new RangeError("x"), "server"],
    ["a thrown string", async () => "network error", "server"],
    ["null", async () => null, "server"],
    ["undefined", async () => undefined, "server"],
    ["PostgREST-shaped plain object", async () => ({ code: "28000", message: "orbit: secret mismatch" }), "auth"],
  ];

  for (const [what, make, kind] of table) {
    it(`${what} → ${kind}`, async () => {
      const e = await make();
      const s = toSyncError(e);
      expect(s).toBeInstanceOf(SyncError);
      expect(s.kind).toBe(kind);
      expect(s.message).toBe(kind); // never the original message text
    });
  }

  it("CPaceError on the initiator (A) is code-rejected", () => {
    expect(toSyncError(new CPaceError("bad tag"), { role: "A" }).kind).toBe("code-rejected");
  });

  it("returns a SyncError unchanged", () => {
    const e = new SyncError("quota");
    expect(toSyncError(e)).toBe(e);
  });

  it("errorFromResponse reads only body.code (never message/details/hint)", () => {
    const e = errorFromResponse(403, { code: "28000", message: "secret mismatch", details: "x", hint: "y" });
    expect(e.kind).toBe("auth");
    expect(e.code).toBe("28000");
    expect(JSON.stringify(e)).not.toContain("secret mismatch");
    expect(errorFromResponse(404, null).kind).toBe("server-outdated");
    expect(errorFromResponse(500, { code: "XX000" }).kind).toBe("server");
    expect(errorFromResponse(400, { code: "x".repeat(200) }).code).toBe("HTTP400"); // absurd codes are not kept
  });
});

describe("dutch() — fixed local strings only (§8)", () => {
  const expected: Record<SyncErrorKind, string> = {
    offline: "Geen verbinding. Orbit probeert het straks opnieuw.",
    timeout: "De server reageert niet. Orbit probeert het straks opnieuw.",
    auth: "Deze koppeling werkt niet meer. Koppel dit apparaat opnieuw.",
    server: "Er ging iets mis bij de server. Orbit probeert het straks opnieuw.",
    "server-outdated": "De server is nog niet bijgewerkt voor deze versie van Orbit.",
    rate: "Even te veel pogingen. Probeer het over een paar minuten opnieuw.",
    quota: "De cloudopslag van deze koppeling is vol.",
    clock: "De klok van dit apparaat loopt voor. Zet de tijd goed om te synchroniseren.",
    crypto: "Versleutelen of ontsleutelen lukte niet op dit apparaat.",
    unsupported: "Koppelen werkt alleen via een beveiligde verbinding (https) in een recente browser.",
    "stale-build": "Orbit is net bijgewerkt. Herlaad de pagina en probeer het opnieuw.",
    "corrupt-creds": "De koppelgegevens op dit apparaat zijn beschadigd.",
    "changed-elsewhere": "Orbit is in een ander venster gewijzigd. Herlaad dit venster.",
    "already-paired": "Dit apparaat is al gekoppeld. Ontkoppel eerst als je wilt overstappen.",
    "code-format": "Een code heeft 8 tekens, zonder O, 0, I of 1.",
    "code-gone": "Deze code klopt niet of is verlopen. Maak op je andere apparaat een nieuwe code.",
    "code-rejected": "De code klopte niet. Typ de nieuwe code die je andere apparaat nu laat zien.",
    superseded: "Er is in een ander venster of op een ander apparaat een nieuwe code gemaakt.",
    expired: "De code is verlopen.",
    "too-many": "Te veel mislukte pogingen. Probeer het later opnieuw.",
    "pair-failed": "Er ging iets mis bij het koppelen. Maak een nieuwe code.",
    "outdated-link": "Deze koppellink is verouderd. Maak een nieuwe code.",
  };

  for (const [kind, text] of Object.entries(expected) as [SyncErrorKind, string][]) {
    it(kind, () => {
      expect(dutch(kind)).toBe(text);
      expect(dutch(new SyncError(kind, { cause: new Error("Could not find the function public.orbit2_x in the schema cache") }))).toBe(text);
    });
  }

  it("has role- and detail-specific wording", () => {
    expect(dutch("code-rejected", { role: "A" })).toBe("De code was niet goed ingevoerd. Gebruik deze nieuwe code.");
    expect(dutch("code-rejected", { role: "B" })).toBe(expected["code-rejected"]);
    expect(dutch(new SyncError("already-paired", { detail: "same-space" }))).toBe("Dit apparaat is al met deze koppeling verbonden.");
    expect(dutch("bogus" as SyncErrorKind)).toBe(expected.server);
  });

  it("names the action buttons of the errors that have one", () => {
    expect(ERROR_ACTION["stale-build"]).toEqual({ label: "Herladen", action: "reload" });
    expect(ERROR_ACTION["changed-elsewhere"]).toEqual({ label: "Herladen", action: "reload" });
    expect(ERROR_ACTION["corrupt-creds"]).toEqual({ label: "Koppeling herstellen", action: "forget" });
    expect(ERROR_ACTION.auth).toEqual({ label: "Opnieuw koppelen", action: "forget" });
  });

  it("status lines", () => {
    expect(STATUS_TEXT.skipped(3)).toBe("3 items konden niet worden gelezen.");
    expect(STATUS_TEXT.skipped(1)).toBe("1 item kon niet worden gelezen.");
    expect(STATUS_TEXT.newerFormat).toBe("Een ander apparaat gebruikt een nieuwere Orbit. Werk deze app bij.");
    expect(STATUS_TEXT.tooLarge("Notities")).toBe("‘Notities’ is te groot om te synchroniseren.");
    expect(STATUS_TEXT.unsynced(2)).toBe("2 items konden niet worden gesynchroniseerd.");
    expect(STATUS_TEXT.privacy).toBe("Je gegevens worden op dit apparaat versleuteld. De server ziet alleen wanneer je iets wijzigt, niet wat.");
  });
});
