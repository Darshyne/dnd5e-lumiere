/**
 * The only file that knows DAS · Core (`dnd5e-combat`): its public API, its hooks and its flags. Every other file asks here
 * (`tests/das-tests.json`, rule `names`, keeps it so). The engine is a required dependency since 2026-11-05, but every read
 * stays careful: a missing or failing engine falls back to this module's own reading, never to an error.
 *
 * No hook router: the two engine hooks are only named here, each file still listens to them itself (decision of 2026-12-07,
 * `prive/AUDIT_STRUCTURE_2026-12-07.md` §3.1).
 */

const ENGINE_ID = "dnd5e-combat";

/** The engine switched the Ethereal Plane on or off (its GM switch). */
export const ETHEREAL_PLANE_HOOK = "dnd5e-combat.etherealPlane";

/** The engine asks whether a neighbour takes over its grey Ethereal view (answer `false` to take it). */
export const ETHEREAL_VIEW_HOOK = "dnd5e-combat.etherealView";

/**
 * Full daylight as the engine's rules see it (`api.ui.globalLight()`, dusk included).
 * @returns {boolean|null}  true when the global light is bright for the rules, false when not, null when the engine gives no
 *                          ruling (absent, inactive, or it failed): the caller then uses its own reading.
 */
export function engineDaylight() {
  const mod = game.modules.get(ENGINE_ID);
  const ruled = (mod?.active && mod.api?.active) ? mod.api.ui?.globalLight : null;
  if ( typeof ruled !== "function" ) return null;
  try { return ruled() === "bright"; }
  catch { return null; }
}

/** Has the engine switched the Ethereal Plane off (its GM switch)? Without the engine, false: the status alone decides. */
export function etherealSwitchedOff() {
  const mod = game.modules.get(ENGINE_ID);
  try { return !!(mod?.active && (mod.api?.ethereal?.enabled?.() === false)); }
  catch { return false; }
}

/** The engine's `api.settings.registerWindow` (the DAS settings window), or null when it does not offer it. */
export function settingsWindowRegistrar() {
  const register = game.modules.get(ENGINE_ID)?.api?.settings?.registerWindow;
  return (typeof register === "function") ? register : null;
}

/**
 * Is this token one of the engine's objects (`flags.dnd5e-combat.object`: placed trap, loot, object on the ground)?
 * The engine's generic flag, read on the data without calling the engine.
 * @param {object} doc  The TokenDocument (or its data).
 */
export function isEngineObject(doc) {
  return !!doc?.flags?.[ENGINE_ID]?.object;
}

/** Is this actor hidden by the engine's Stealth (an enabled effect flagged `flags.dnd5e-combat.hidden`)? */
export function isStealthHidden(actor) {
  return !!actor?.effects?.some?.(e => !e.disabled && e.getFlag?.(ENGINE_ID, "hidden"));
}

/** Does this document update touch the engine's flags (`flags.dnd5e-combat`)? */
export function touchesEngineFlags(changes) {
  return foundry.utils.hasProperty(changes, `flags.${ENGINE_ID}`);
}
