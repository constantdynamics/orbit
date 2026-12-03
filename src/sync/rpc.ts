// Minimal PostgREST RPC client (no supabase-js): the anon key is public by
// design; every function checks the space secret server-side.

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://wmdopfocqufsquzvemka.supabase.co";
const KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndtZG9wZm9jcXVmc3F1enZlbWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg4NTQ0NDcsImV4cCI6MjA5NDQzMDQ0N30.-NlpzYaBBQajFcwEQODxMj2vkUYOqWoFX4AkMng9_30";

export class SyncError extends Error {
  constructor(message: string, readonly kind: "network" | "auth" | "server") {
    super(message);
  }
}

export async function rpc<T>(fn: string, args: Record<string, unknown>, timeoutMs = 20_000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal: ctl.signal,
    });
  } catch {
    throw new SyncError("Geen verbinding", "network");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let msg = `Serverfout (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string; code?: string };
      if (body?.message) msg = body.message.replace(/^orbit:\s*/, "");
      if (body?.code === "28000") throw new SyncError(msg, "auth");
    } catch (e) {
      if (e instanceof SyncError) throw e;
    }
    throw new SyncError(msg, res.status >= 500 ? "server" : "server");
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

export type WireDoc = { coll: string; id: string; updated_at: string; deleted: boolean; data: unknown; rev?: number };

export const api = {
  createSpace: (secret: string) => rpc<string>("orbit2_create_space", { p_secret: secret }),
  push: (space: string, secret: string, docs: WireDoc[]) =>
    rpc<{ applied: number; rev: number }>("orbit2_push", { p_space: space, p_secret: secret, p_docs: docs }),
  pull: (space: string, secret: string, since: number, limit = 500) =>
    rpc<{ docs: WireDoc[]; rev: number; more: boolean }>("orbit2_pull", { p_space: space, p_secret: secret, p_since: since, p_limit: limit }),
  makeCode: (space: string, secret: string) =>
    rpc<{ code: string; expires_at: string }>("orbit2_make_code", { p_space: space, p_secret: secret }),
  redeemCode: (code: string) => rpc<{ space: string; secret: string }>("orbit2_redeem_code", { p_code: code }),
  deleteSpace: (space: string, secret: string) => rpc<null>("orbit2_delete_space", { p_space: space, p_secret: secret }),
};
