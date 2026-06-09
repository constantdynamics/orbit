// Cloud sync public API. No-op until Supabase env is configured + a space resolves.
// Implements anonymous auth, pairing codes, e-mail magic link, and per-row realtime sync
// on top of the store — without changing the UI contract.
export { initCloudSync, isCloudConfigured } from "./manager";
export { createPairingCode, redeemPairingCode } from "./pairing";
export { linkEmail, signInWithEmail, signOutCloud } from "./email";
