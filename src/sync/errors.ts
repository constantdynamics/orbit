// Typed sync errors (PROTOCOL §7) and the fixed Dutch copy (§8).
//
// toSyncError() classifies by type, name or code — NEVER by message text — and
// the UI only ever shows dutch(kind). Server-supplied text (PostgREST
// `message`, `details`, `hint`) is never surfaced.

export type SyncErrorKind =
  | "offline"
  | "timeout"
  | "auth"
  | "server"
  | "server-outdated"
  | "rate"
  | "quota"
  | "clock"
  | "crypto"
  | "unsupported"
  | "stale-build"
  | "corrupt-creds"
  | "changed-elsewhere"
  | "already-paired"
  | "code-format"
  | "code-gone"
  | "code-rejected"
  | "superseded"
  | "expired"
  | "too-many"
  | "pair-failed"
  | "outdated-link";

/** Which side of a pairing an error belongs to (only changes the wording of code-rejected / CPaceError). */
export type PairRole = "A" | "B";

export class SyncError extends Error {
  override readonly name = "SyncError";
  readonly kind: SyncErrorKind;
  /** SQLSTATE / PostgREST code or "HTTP<status>" for diagnostics. Never shown to the user. */
  readonly code: string | null;
  /** "same-space": already-paired with the very space that was offered. */
  readonly detail: "same-space" | null;

  constructor(kind: SyncErrorKind, opts: { cause?: unknown; code?: string | null; detail?: "same-space" | null } = {}) {
    // The message is the kind (for logs/devtools); the UI uses dutch().
    super(kind, opts.cause === undefined ? undefined : { cause: opts.cause });
    this.kind = kind;
    this.code = opts.code ?? null;
    this.detail = opts.detail ?? null;
  }
}

export const isSyncError = (e: unknown): e is SyncError => e instanceof SyncError;

/** SQLSTATE / PostgREST code → kind. `status` is the HTTP status when known. */
export function kindForCode(code: string | null, status?: number): SyncErrorKind {
  if (status === 404) return "server-outdated"; // PGRST202 "function not found" (and any 404 on /rpc)
  switch (code) {
    case "28000":
      return "auth";
    case "OR429":
      return "rate";
    case "PGRST202":
    case "42883": // undefined_function
      return "server-outdated";
    default:
      return "server"; // OR413, 22023, 22P02, 5xx, …
  }
}

/** Build the SyncError for a non-2xx PostgREST response. Only `body.code` is read. */
export function errorFromResponse(status: number, body: unknown): SyncError {
  const raw = body && typeof body === "object" ? (body as { code?: unknown }).code : undefined;
  const code = typeof raw === "string" && raw.length <= 16 ? raw : null;
  return new SyncError(kindForCode(code, status), { code: code ?? `HTTP${status}` });
}

function nameOf(e: unknown): string | null {
  if (!e || (typeof e !== "object" && typeof e !== "function")) return null;
  const n = (e as { name?: unknown }).name;
  return typeof n === "string" ? n : null;
}

/**
 * Classify anything that was thrown. Order matters: typed names first, then
 * fetch's TypeError, then a PostgREST/SQLSTATE `code`, else "server".
 */
export function toSyncError(e: unknown, opts: { role?: PairRole } = {}): SyncError {
  if (e instanceof SyncError) return e;
  const name = nameOf(e);
  switch (name) {
    case "AbortError": // our timeout aborts the request
    case "TimeoutError": // AbortSignal.timeout()
      return new SyncError("timeout", { cause: e });
    case "ChunkLoadError":
      return new SyncError("stale-build", { cause: e });
    case "CPaceError":
      return new SyncError(opts.role === "A" ? "code-rejected" : "code-gone", { cause: e });
    case "OperationError": // AES-GCM tag failure and friends
    case "DataError":
    case "InvalidAccessError":
      return new SyncError("crypto", { cause: e });
    case "NotSupportedError":
      return new SyncError("unsupported", { cause: e });
  }
  if (e instanceof TypeError) return new SyncError("offline", { cause: e }); // fetch: "Failed to fetch" / "fetch failed"
  const code = e && typeof e === "object" ? (e as { code?: unknown }).code : undefined;
  if (typeof code === "string") {
    const status = (e as { status?: unknown }).status;
    return new SyncError(kindForCode(code, typeof status === "number" ? status : undefined), { cause: e, code });
  }
  return new SyncError("server", { cause: e });
}

const DUTCH: Record<SyncErrorKind, string> = {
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

const CODE_REJECTED_A = "De code was niet goed ingevoerd. Gebruik deze nieuwe code.";
const SAME_SPACE = "Dit apparaat is al met deze koppeling verbonden.";

/**
 * The fixed Dutch sentence for an error. Only local strings, never e.message.
 * `role` picks the initiator (A) or responder (B) wording of code-rejected.
 */
export function dutch(e: SyncErrorKind | SyncError, opts: { role?: PairRole } = {}): string {
  const kind = typeof e === "string" ? e : e.kind;
  if (typeof e !== "string" && e.kind === "already-paired" && e.detail === "same-space") return SAME_SPACE;
  if (kind === "code-rejected" && opts.role === "A") return CODE_REJECTED_A;
  return DUTCH[kind] ?? DUTCH.server;
}

/** The one action button that belongs to an error, if any. */
export const ERROR_ACTION: Partial<Record<SyncErrorKind, { label: string; action: "reload" | "forget" }>> = {
  "stale-build": { label: "Herladen", action: "reload" },
  "changed-elsewhere": { label: "Herladen", action: "reload" },
  "corrupt-creds": { label: "Koppeling herstellen", action: "forget" },
  auth: { label: "Opnieuw koppelen", action: "forget" },
};

/** Status lines of the sync section (§8). */
export const STATUS_TEXT = {
  skipped: (n: number) => (n === 1 ? "1 item kon niet worden gelezen." : `${n} items konden niet worden gelezen.`),
  newerFormat: "Een ander apparaat gebruikt een nieuwere Orbit. Werk deze app bij.",
  tooLarge: (title: string) => `‘${title || "Een item"}’ is te groot om te synchroniseren.`,
  unsynced: (n: number) => (n === 1 ? "1 item kon niet worden gesynchroniseerd." : `${n} items konden niet worden gesynchroniseerd.`),
  privacy: "Je gegevens worden op dit apparaat versleuteld. De server ziet alleen wanneer je iets wijzigt, niet wat.",
  /** While createSpace() pushes before a code is shown (§5.6). */
  creating: "Je gegevens worden versleuteld opgeslagen…",
  /** rotate() explanation (§5.8). */
  rotate:
    "Je gegevens gaan naar een nieuwe, versleutelde cloudkopie. Het kwijtgeraakte apparaat kan daarna niets meer lezen. Koppel daarna je andere apparaten opnieuw.",
  /** leave(true): only the server copy is deleted (§5.8). */
  wipe: "Alleen de versleutelde kopie op de server wordt gewist. De gegevens op je apparaten blijven staan.",
  emptySpace: "Deze koppeling bevat nog geen gegevens.",
} as const;
