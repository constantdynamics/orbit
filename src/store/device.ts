// Device-local settings (PROTOCOL §5.5).
//
// `onboarded` and `notify.enabled` belong to THIS device (a fresh device must
// never stamp the synced settings doc by finishing onboarding or allowing
// notifications). They live in their own localStorage key and are overlaid on
// db.meta.settings by the store, so every reader (Welcome, NotifySection,
// WatNu, reminders, the Android snapshot) keeps reading settings as before.
// The sync engine seals the settings doc with these fields reset to their
// defaults (stripDevice), so they never travel.
import { defaultSettings } from "@/domain/seed";
import type { Settings, SettingsDoc } from "@/domain/types";

export type DeviceLocal = { onboarded: boolean; notifyEnabled: boolean };

export const DEVICE_DEFAULTS: DeviceLocal = { onboarded: defaultSettings.onboarded, notifyEnabled: defaultSettings.notify.enabled };

type KV = Pick<Storage, "getItem" | "setItem">;

export function deviceOf(s: Pick<Settings, "onboarded" | "notify">): DeviceLocal {
  return { onboarded: !!s.onboarded, notifyEnabled: !!s.notify?.enabled };
}

/**
 * Read the device record. Migrated ONCE from the current settings doc when it
 * does not exist yet (existing installs keep their onboarding/notification state).
 */
export function loadDevice(storage: KV, key: string, settings: Pick<Settings, "onboarded" | "notify">): DeviceLocal {
  try {
    const raw = storage.getItem(key);
    const p = raw ? (JSON.parse(raw) as Partial<DeviceLocal> & { v?: number }) : null;
    if (p && p.v === 1) return { onboarded: !!p.onboarded, notifyEnabled: !!p.notifyEnabled };
  } catch {
    /* corrupt: migrate again */
  }
  const d = deviceOf(settings);
  saveDevice(storage, key, d);
  return d;
}

export function saveDevice(storage: KV, key: string, d: DeviceLocal): void {
  try {
    storage.setItem(key, JSON.stringify({ v: 1, ...d }));
  } catch {
    /* quota: in-memory value still applies */
  }
}

/** The settings doc with this device's values. Same object when nothing differs. Never changes updatedAt. */
export function overlayDevice<T extends Pick<Settings, "onboarded" | "notify">>(s: T, d: DeviceLocal): T {
  if (s.onboarded === d.onboarded && s.notify?.enabled === d.notifyEnabled) return s;
  return { ...s, onboarded: d.onboarded, notify: { ...s.notify, enabled: d.notifyEnabled } };
}

/** The synced form of the settings doc: device-local fields at their defaults. */
export function stripDevice(s: SettingsDoc): SettingsDoc {
  return overlayDevice(s, DEVICE_DEFAULTS);
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Split a settings patch into its device-local part and the part that really
 * changes the synced doc (unchanged keys are dropped, so a device-only change
 * stamps nothing). `notify` patches are merged with the current value.
 */
export function splitSettingsPatch(cur: Settings, patch: Partial<Settings>): { device: Partial<DeviceLocal>; synced: Partial<Settings> } {
  const device: Partial<DeviceLocal> = {};
  const synced: Partial<Settings> = { ...patch };
  if ("onboarded" in synced) {
    if (typeof synced.onboarded === "boolean" && synced.onboarded !== cur.onboarded) device.onboarded = synced.onboarded;
    delete synced.onboarded;
  }
  if (synced.notify) {
    if (typeof synced.notify.enabled === "boolean" && synced.notify.enabled !== cur.notify.enabled) device.notifyEnabled = synced.notify.enabled;
    synced.notify = { ...cur.notify, ...synced.notify, enabled: cur.notify.enabled };
  }
  for (const k of Object.keys(synced) as (keyof Settings)[]) {
    if (synced[k] === undefined || sameJson(synced[k], cur[k])) delete synced[k];
  }
  return { device, synced };
}
