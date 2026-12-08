import { afterEach, describe, expect, it } from "vitest";
import {
  ETHEREAL_PLANE_HOOK, ETHEREAL_VIEW_HOOK, engineDaylight, etherealSwitchedOff, isEngineObject, isStealthHidden,
  settingsWindowRegistrar, touchesEngineFlags
} from "../module/scripts/adapter/engine.mjs";

/** A fake `game` whose module list holds the engine (or not). */
function withEngine(mod) {
  globalThis.game = { modules: { get: id => ((id === "dnd5e-combat") ? mod : undefined) } };
}

afterEach(() => {
  delete globalThis.game;
  delete globalThis.foundry;
});

describe("adapter/engine.mjs — the only reader of DAS · Core", () => {
  it("names the engine's two hooks", () => {
    expect(ETHEREAL_PLANE_HOOK).toBe("dnd5e-combat.etherealPlane");
    expect(ETHEREAL_VIEW_HOOK).toBe("dnd5e-combat.etherealView");
  });

  it("engineDaylight: the engine's ruling, or null when it gives none", () => {
    withEngine({ active: true, api: { active: true, ui: { globalLight: () => "bright" } } });
    expect(engineDaylight()).toBe(true);
    withEngine({ active: true, api: { active: true, ui: { globalLight: () => "dim" } } });
    expect(engineDaylight()).toBe(false);
    withEngine({ active: true, api: { active: false, ui: { globalLight: () => "bright" } } });
    expect(engineDaylight()).toBeNull();
    withEngine({ active: false, api: { active: true, ui: { globalLight: () => "bright" } } });
    expect(engineDaylight()).toBeNull();
    withEngine({ active: true, api: { active: true, ui: { globalLight: () => { throw new Error("boom"); } } } });
    expect(engineDaylight()).toBeNull();
    withEngine(undefined);
    expect(engineDaylight()).toBeNull();
  });

  it("etherealSwitchedOff: only an explicit false from an active engine", () => {
    withEngine({ active: true, api: { ethereal: { enabled: () => false } } });
    expect(etherealSwitchedOff()).toBe(true);
    withEngine({ active: true, api: { ethereal: { enabled: () => true } } });
    expect(etherealSwitchedOff()).toBe(false);
    withEngine({ active: false, api: { ethereal: { enabled: () => false } } });
    expect(etherealSwitchedOff()).toBe(false);
    withEngine({ active: true, api: { ethereal: { enabled: () => { throw new Error("boom"); } } } });
    expect(etherealSwitchedOff()).toBe(false);
    withEngine(undefined);
    expect(etherealSwitchedOff()).toBe(false);
  });

  it("settingsWindowRegistrar: the function, or null", () => {
    const registerWindow = () => {};
    withEngine({ api: { settings: { registerWindow } } });
    expect(settingsWindowRegistrar()).toBe(registerWindow);
    withEngine({ api: { settings: {} } });
    expect(settingsWindowRegistrar()).toBeNull();
    withEngine(undefined);
    expect(settingsWindowRegistrar()).toBeNull();
  });

  it("reads the engine's flags on the data", () => {
    expect(isEngineObject({ flags: { "dnd5e-combat": { object: true } } })).toBe(true);
    expect(isEngineObject({ flags: {} })).toBe(false);
    expect(isEngineObject(null)).toBe(false);
    const effect = (hidden, disabled=false) => ({ disabled, getFlag: (scope, key) => ((scope === "dnd5e-combat") && (key === "hidden")) ? hidden : undefined });
    expect(isStealthHidden({ effects: [effect(false), effect(true)] })).toBe(true);
    expect(isStealthHidden({ effects: [effect(true, true)] })).toBe(false);
    expect(isStealthHidden(null)).toBe(false);
  });

  it("touchesEngineFlags: an update of flags.dnd5e-combat", () => {
    globalThis.foundry = { utils: { hasProperty: (object, key) => key.split(".").reduce((o, k) => ((o != null) && (k in Object(o)) ? o[k] : undefined), object) !== undefined } };
    expect(touchesEngineFlags({ flags: { "dnd5e-combat": { object: true } } })).toBe(true);
    expect(touchesEngineFlags({ flags: { "dnd5e-lumiere": {} } })).toBe(false);
  });
});
