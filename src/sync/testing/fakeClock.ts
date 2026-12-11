// A fake clock for the pairing machines (PairClock) and the fake server (server.now = clock.now).
// Sleeps only end when the test moves time forward; real async work (the fake server's WebCrypto, the RPC
// client, the engine) still runs on the real event loop, so every step first lets it settle.
//
//   const clock = new FakeClock();
//   await clock.until(() => a.getView().phase === "showing");   // run timers in order until true
//   await clock.advance(6 * 60_000);                             // move time, firing due timers
import type { PairClock } from "../pairing/relay";

type Timer = { at: number; seq: number; fire: () => void };

const realTick = () => new Promise<void>((r) => setTimeout(r, 0));

export class FakeClock implements PairClock {
  private t: number;
  private seq = 0;
  private timers: Timer[] = [];

  constructor(start = Date.now()) {
    this.t = start;
  }

  now = (): number => this.t;

  sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
    new Promise<void>((resolve) => {
      if (signal?.aborted) return resolve();
      const timer: Timer = {
        at: this.t + Math.max(0, ms),
        seq: this.seq++,
        fire: () => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        },
      };
      const onAbort = () => {
        this.timers = this.timers.filter((x) => x !== timer);
        resolve();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.timers.push(timer);
    });

  /** Pending sleeps. */
  get pending(): number {
    return this.timers.length;
  }

  /** Let real async work settle (fake server calls, WebCrypto, engine cycles). */
  async settle(rounds = 6): Promise<void> {
    for (let i = 0; i < rounds; i++) await realTick();
  }

  private earliest(): Timer | null {
    let best: Timer | null = null;
    for (const x of this.timers) if (!best || x.at < best.at || (x.at === best.at && x.seq < best.seq)) best = x;
    return best;
  }

  private fire(x: Timer) {
    this.timers = this.timers.filter((y) => y !== x);
    this.t = Math.max(this.t, x.at);
    x.fire();
  }

  /** Move time forward by `ms`, firing every timer that falls due on the way (in order). */
  async advance(ms: number): Promise<void> {
    const end = this.t + ms;
    for (;;) {
      await this.settle();
      const x = this.earliest();
      if (!x || x.at > end) break;
      this.fire(x);
    }
    this.t = Math.max(this.t, end);
    await this.settle();
  }

  /**
   * Fire timers in order until `cond()` holds. Throws when it does not hold within `max` ms of fake time,
   * or when nothing is scheduled and real work has stopped.
   */
  async until(cond: () => boolean, { max = 30 * 60_000 }: { max?: number } = {}): Promise<void> {
    const end = this.t + max;
    let idle = 0;
    for (;;) {
      await this.settle();
      if (cond()) return;
      const x = this.earliest();
      if (!x) {
        if (++idle > 200) throw new Error("FakeClock.until: nothing scheduled and the condition is still false");
        await new Promise((r) => setTimeout(r, 2));
        continue;
      }
      idle = 0;
      if (x.at > end) throw new Error("FakeClock.until: condition not reached in time");
      this.fire(x);
    }
  }
}
