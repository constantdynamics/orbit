import { beforeEach, describe, expect, it } from "vitest";
import { emptyCollections } from "../../../domain/seed";
import { keepWelcomeAfterImport, resetWelcomeGate, welcomeVisible, type WelcomeState } from "../welcomeGate";

const state = (over: { moments?: number; onboarded?: boolean; phase?: string } = {}): WelcomeState => {
  const db = emptyCollections();
  for (let i = 0; i < (over.moments ?? 0); i++) db.moments[`wk-${i}`] = { id: `wk-${i}`, deletedAt: null } as never;
  db.meta.settings = { ...db.meta.settings, onboarded: over.onboarded ?? false };
  return { migration: null, sync: { phase: over.phase ?? "off" }, db };
};

describe("welcomeVisible", () => {
  beforeEach(() => resetWelcomeGate());

  it("shows on a fresh, unpaired, not onboarded device only", () => {
    expect(welcomeVisible(state())).toBe(true);
    expect(welcomeVisible(state({ moments: 1 }))).toBe(false); // an existing user (e.g. after an update)
    expect(welcomeVisible(state({ onboarded: true }))).toBe(false);
    expect(welcomeVisible(state({ phase: "syncing" }))).toBe(false);
  });

  it("still shows after the fixed week was added from a link on a fresh device", () => {
    const before = state();
    keepWelcomeAfterImport(before.db, false);
    expect(welcomeVisible(state({ moments: 5 }))).toBe(true);
    expect(welcomeVisible(state({ moments: 5, onboarded: true }))).toBe(false); // until Welcome is finished
  });

  it("a device that already had data or was onboarded does not get Welcome from a week link", () => {
    keepWelcomeAfterImport(state({ moments: 1 }).db, false);
    keepWelcomeAfterImport(state().db, true);
    expect(welcomeVisible(state({ moments: 5 }))).toBe(false);
  });
});
