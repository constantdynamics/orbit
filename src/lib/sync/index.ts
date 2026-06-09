// Cloud sync entry point. No-op until Supabase env is configured + a space is resolved.
// The full implementation (anonymous auth, pairing codes, e-mail magic link, per-row
// realtime sync) is layered on top of the same store without changing the UI.
export { initCloudSync, isCloudConfigured } from "./manager";
