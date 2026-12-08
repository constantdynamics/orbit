// The relay client (response validation) against the fake relay, and the fake relay's §6.3 semantics
// (the same cases the SQL tests cover: cross-space attempts, wrong nonce, join retry, fetch with a wrong
// msg_b, supersede, expiry and extension).
import { describe, expect, it } from "vitest";
import { randomBytes, toB64u } from "../../bytes";
import { SyncError } from "../../errors";
import { keysFor, newMaster } from "../../keys";
import { FakeClock } from "../../testing/fakeClock";
import { installRelay } from "../../testing/fakeRelay";
import { FakeServer } from "../../testing/fakeServer";
import { backoffMs, createRelay, Waker } from "../relay";

const b = (n: number) => toB64u(randomBytes(n));

async function setup() {
  const clock = new FakeClock(Date.UTC(2026, 11, 5, 9, 0, 0));
  const server = new FakeServer();
  server.now = clock.now;
  const fake = installRelay(server);
  const relay = createRelay(server.client());
  const space = async () => {
    const keys = await keysFor(newMaster());
    const { space: id } = await server.transport().createSpace(keys.auth);
    return { space: id, auth: keys.auth };
  };
  return { clock, server, fake, relay, space };
}

async function kind(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "resolved";
  } catch (e) {
    return e instanceof SyncError ? e.kind : String(e);
  }
}

describe("fake relay (§6.3 semantics) through the relay client", () => {
  it("happy path: open → peek → join → poll joined → deliver → fetch (repeatable) → close keeps fetched", async () => {
    const { relay, space } = await setup();
    const a = await space();
    const [nonce, msgA, msgB, tagB] = [b(16), b(32), b(32), b(64)];
    const { lookup, expiresIn } = await relay.open(a.space, a.auth, nonce, msgA);
    expect(lookup).toMatch(/^[A-HJ-NP-Z2-9]{3}$/);
    expect(expiresIn).toBe(600);
    expect(await relay.poll(a.space, a.auth, lookup)).toEqual({ state: "open", expiresIn: 600, msgB: null, tagB: null });
    expect(await relay.peek(lookup)).toEqual({ state: "open", nonce, msgA, expiresIn: 600 });
    expect(await relay.peek(lookup)).toMatchObject({ state: "open" }); // peek consumes nothing
    expect(await relay.join(lookup, nonce, msgB, tagB)).toEqual({ state: "joined", expiresIn: 600 });
    expect(await relay.peek(lookup)).toEqual({ state: "gone", expiresIn: null });
    expect(await relay.fetch(lookup, msgB)).toEqual({ state: "joined", expiresIn: 600, box: null });
    expect(await relay.poll(a.space, a.auth, lookup)).toEqual({ state: "joined", expiresIn: 600, msgB, tagB });
    const box = "1." + b(130);
    expect(await relay.deliver(a.space, a.auth, lookup, msgB, box)).toEqual({ state: "delivered", expiresIn: 600 });
    expect(await relay.deliver(a.space, a.auth, lookup, msgB, box)).toEqual({ state: "delivered", expiresIn: 600 }); // idempotent
    expect(await relay.fetch(lookup, msgB)).toEqual({ state: "fetched", expiresIn: 600, box });
    expect(await relay.fetch(lookup, msgB)).toEqual({ state: "fetched", expiresIn: 600, box }); // repeatable
    expect((await relay.poll(a.space, a.auth, lookup)).state).toBe("fetched");
    expect((await relay.close(a.space, a.auth, lookup)).state).toBe("fetched");
    expect((await relay.fetch(lookup, msgB)).state).toBe("fetched");
  });

  it("another space cannot poll, deliver, reject or close someone else's lookup", async () => {
    const { relay, space } = await setup();
    const a = await space();
    const other = await space();
    const [nonce, msgB, tagB] = [b(16), b(32), b(64)];
    const { lookup } = await relay.open(a.space, a.auth, nonce, b(32));
    await relay.join(lookup, nonce, msgB, tagB);
    expect((await relay.poll(other.space, other.auth, lookup)).state).toBe("gone");
    expect((await relay.deliver(other.space, other.auth, lookup, msgB, "1." + b(100))).state).toBe("gone");
    expect((await relay.reject(other.space, other.auth, lookup, msgB)).state).toBe("gone");
    expect((await relay.close(other.space, other.auth, lookup)).state).toBe("gone");
    expect((await relay.poll(a.space, a.auth, lookup)).state).toBe("joined");
    expect(await kind(relay.poll(a.space, other.auth, lookup))).toBe("auth"); // 28000
  });

  it("join: wrong nonce is gone; a retry with the same msg_b/tag_b is idempotent; a different one is gone", async () => {
    const { relay, space } = await setup();
    const a = await space();
    const [nonce, msgB, tagB] = [b(16), b(32), b(64)];
    const { lookup } = await relay.open(a.space, a.auth, nonce, b(32));
    expect((await relay.join(lookup, b(16), msgB, tagB)).state).toBe("gone");
    expect((await relay.join(lookup, nonce, msgB, tagB)).state).toBe("joined");
    expect((await relay.join(lookup, nonce, msgB, tagB)).state).toBe("joined");
    expect((await relay.join(lookup, nonce, b(32), tagB)).state).toBe("gone");
    expect((await relay.fetch(lookup, b(32))).state).toBe("gone"); // wrong msg_b
    expect((await relay.reject(a.space, a.auth, lookup, msgB)).state).toBe("rejected");
    expect((await relay.reject(a.space, a.auth, lookup, msgB)).state).toBe("rejected"); // idempotent
    expect((await relay.fetch(lookup, msgB)).state).toBe("rejected");
    expect((await relay.join(lookup, nonce, msgB, tagB)).state).toBe("rejected");
  });

  it("a new code supersedes the space's active one; B sees it as gone", async () => {
    const { relay, space } = await setup();
    const a = await space();
    const first = await relay.open(a.space, a.auth, b(16), b(32));
    const second = await relay.open(a.space, a.auth, b(16), b(32));
    expect((await relay.poll(a.space, a.auth, first.lookup)).state).toBe("superseded");
    expect((await relay.peek(first.lookup)).state).toBe("gone");
    expect((await relay.poll(a.space, a.auth, second.lookup)).state).toBe("open");
    expect((await relay.close(a.space, a.auth, second.lookup)).state).toBe("closed");
    expect((await relay.peek(second.lookup)).state).toBe("gone");
  });

  it("expiry after 10 minutes; join and deliver extend by 3 minutes, capped at 15 minutes", async () => {
    const { clock, relay, space } = await setup();
    const a = await space();
    const [nonce, msgB, tagB] = [b(16), b(32), b(64)];
    const { lookup } = await relay.open(a.space, a.auth, nonce, b(32));
    await clock.advance(599_000); // 9:59
    expect(await relay.join(lookup, nonce, msgB, tagB)).toEqual({ state: "joined", expiresIn: 180 }); // until 12:59
    await clock.advance(171_000); // 12:50
    expect(await relay.fetch(lookup, msgB)).toEqual({ state: "joined", expiresIn: 9, box: null }); // fetch does not extend
    const box = "1." + b(100);
    expect(await relay.deliver(a.space, a.auth, lookup, msgB, box)).toEqual({ state: "delivered", expiresIn: 130 }); // 15:50 capped at 15:00
    await clock.advance(60_000);
    expect(await relay.deliver(a.space, a.auth, lookup, msgB, box)).toEqual({ state: "delivered", expiresIn: 70 }); // a retry does not extend
    await clock.advance(70_000);
    expect((await relay.fetch(lookup, msgB)).state).toBe("gone");
    expect((await relay.poll(a.space, a.auth, lookup)).state).toBe("gone");
  });

  it("an unjoined code expires after exactly 10 minutes", async () => {
    const { clock, relay, space } = await setup();
    const a = await space();
    const { lookup } = await relay.open(a.space, a.auth, b(16), b(32));
    await clock.advance(10 * 60_000 - 1000);
    expect(await relay.peek(lookup)).toMatchObject({ state: "open", expiresIn: 1 });
    await clock.advance(1000);
    expect((await relay.peek(lookup)).state).toBe("gone");
    expect((await relay.poll(a.space, a.auth, lookup)).state).toBe("gone");
  });

  it("malformed parameters give 22023 (server); deleting the space removes its rows", async () => {
    const { server, fake, relay, space } = await setup();
    const a = await space();
    expect(await kind(relay.open(a.space, a.auth, "short", b(32)))).toBe("server");
    expect(await kind(relay.peek("ABI"))).toBe("server");
    expect(await kind(relay.join("ABC", b(16), b(32), b(63)))).toBe("server");
    const { lookup } = await relay.open(a.space, a.auth, b(16), b(32));
    expect(fake.rows.has(lookup)).toBe(true);
    await server.transport().deleteSpace(a.space, a.auth);
    expect(fake.rows.has(lookup)).toBe(false);
  });

  it("rate limits give OR429 (rate)", async () => {
    const { fake, relay, space } = await setup();
    const a = await space();
    fake.limits.lookupPer10Min = 2;
    await relay.peek("ABC");
    await relay.peek("ABC");
    expect(await kind(relay.peek("ABC"))).toBe("rate");
    fake.limits.openPerHour = 1;
    await relay.open(a.space, a.auth, b(16), b(32));
    expect(await kind(relay.open(a.space, a.auth, b(16), b(32)))).toBe("rate");
  });

  it("lookups that miss use the global bucket; hits only the row's own budget (a flood never blocks the right code)", async () => {
    const { fake, relay, space } = await setup();
    const a = await space();
    fake.nextLookups.push("ABC");
    const [nonce, msgA, msgB, tagB] = [b(16), b(32), b(32), b(64)];
    await relay.open(a.space, a.auth, nonce, msgA);
    fake.limits.lookupPer10Min = 3;
    for (let i = 0; i < 3; i++) await relay.peek("ZZZ");
    expect(await kind(relay.peek("ZZZ"))).toBe("rate");
    expect(await kind(relay.join("ZZZ", nonce, msgB, tagB))).toBe("rate");
    // The device with the right code still gets through.
    expect(await relay.peek("ABC")).toMatchObject({ state: "open" });
    expect(await relay.join("ABC", nonce, msgB, tagB)).toMatchObject({ state: "joined" });
    expect(await relay.join("ABC", nonce, msgB, tagB)).toMatchObject({ state: "joined" }); // idempotent retry
    expect(fake.rows.get("ABC")!.tries).toBe(3);
    // A wrong nonce is a miss; hits on one row are capped.
    expect(await kind(relay.join("ABC", b(16), msgB, tagB))).toBe("rate");
    fake.limits.triesPerLookup = 4;
    await relay.join("ABC", nonce, msgB, tagB);
    expect(await kind(relay.join("ABC", nonce, msgB, tagB))).toBe("rate");
    expect(fake.rows.get("ABC")!.tries).toBe(4);
  });
});

describe("relay client validation", () => {
  const client = (body: unknown) => createRelay({ rpc: async () => body as never });

  it("rejects malformed responses as server errors", async () => {
    expect(await kind(client({ state: "weird" }).poll("s", "a", "ABC"))).toBe("server");
    expect(await kind(client({ state: "joined", expires_in: 3 }).poll("s", "a", "ABC"))).toBe("server"); // joined without msg_b/tag_b
    expect(await kind(client({ state: "open", expires_in: -1 }).poll("s", "a", "ABC"))).toBe("server");
    expect(await kind(client([]).fetch("ABC", "m"))).toBe("server");
    expect(await kind(client({ state: "fetched", expires_in: 3 }).fetch("ABC", "m"))).toBe("server"); // no box
    expect(await kind(client({ lookup: 5, expires_in: 600 }).open("s", "a", "n", "m"))).toBe("server");
    expect(await kind(client({ state: "open", expires_in: 600 }).peek("ABC"))).toBe("server"); // open without nonce
    expect(await client({ state: "closed", expires_in: 2.2 }).close("s", "a", "ABC")).toEqual({ state: "closed", expiresIn: 3 });
    expect(await client({ state: "superseded" }).peek("ABC")).toEqual({ state: "gone", expiresIn: null });
  });

  it("backoff is 2, 4, 8 s, then 10 s; a wake cuts a pause short (or the next one)", async () => {
    expect([1, 2, 3, 4, 9].map(backoffMs)).toEqual([2000, 4000, 8000, 10000, 10000]);
    const clock = new FakeClock(0);
    const w = new Waker(clock);
    let done = false;
    void w.wait(60_000).then(() => (done = true));
    await clock.settle();
    expect(done).toBe(false);
    w.wake();
    await clock.settle();
    expect(done).toBe(true);
    w.wake(); // no pause running: the next one returns at once
    await w.wait(60_000);
    expect(clock.now()).toBe(0);
  });
});
