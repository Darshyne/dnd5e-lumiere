/**
 * Tokens that cast no shadow: they are not creatures standing on the map.
 * - a combat engine object (placed trap, loot, object on the ground) — told by the caller, which reads the engine's
 *   generic flag through adapter/engine.mjs (`isEngineObject`);
 * - an actor whose creature type is "Trap" (DMG 2024 traps: NPCs with the custom type "Trap");
 * - a Group actor that is neither a party nor an encounter: a treasure, a chest (DAS · Loot container contents,
 *   converted loot).
 * And, depending on the `fallenShadows` setting, creatures lying on the ground (`isFallen`).
 * Pure computation on the token's data.
 */

const TRAP_TYPE = /^(traps?|pièges?)$/i;

/** dnd5e group types (`CONFIG.DND5E.groupTypes`) whose token stands for creatures. */
const CREATURE_GROUPS = new Set(["party", "encounter"]);

/**
 * @param {object} doc                   The TokenDocument (or its data).
 * @param {boolean} [engineObject=false]  Is it one of the combat engine's objects (`isEngineObject`)?
 * @returns {boolean}
 */
export function castsNoShadow(doc, engineObject=false) {
  if ( engineObject ) return true;
  if ( doc?.actor?.type === "group" ) return !CREATURE_GROUPS.has(doc.actor.system?.type?.value);
  const type = doc?.actor?.system?.details?.type;
  return (type?.value === "custom") && TRAP_TYPE.test(String(type.custom ?? "").trim());
}

/** Values of the `fallenShadows` world setting. */
export const FALLEN_MODES = Object.freeze({
  /** Every creature keeps its shadow. */
  keep: "keep",
  /** Dead or defeated creatures lose their shadow. */
  defeated: "defeated",
  /** Also prone and unconscious ones (sleeping carries unconscious in dnd5e). */
  down: "down"
});

/** Statuses that lay a living creature on the ground. dnd5e's `sleeping` and `unconscious` both carry `unconscious`. */
const DOWN_STATUSES = ["prone", "unconscious"];

/**
 * Does this creature lie on the ground, so that it casts no shadow?
 * @param {object} state
 * @param {Set<string>|string[]} [state.statuses]  The actor's statuses (`actor.statuses`).
 * @param {boolean} [state.defeated]               The combatant's "defeated" mark (`combatant.defeated`).
 * @param {string} [state.deadStatus="dead"]       Foundry's DEFEATED status (`CONFIG.specialStatusEffects.DEFEATED`).
 * @param {string} [mode="down"]                   One of `FALLEN_MODES`.
 * @returns {boolean}
 */
export function isFallen({ statuses, defeated=false, deadStatus="dead" }={}, mode=FALLEN_MODES.down) {
  if ( mode === FALLEN_MODES.keep ) return false;
  const has = id => !!id && ((statuses instanceof Set) ? statuses.has(id) : Array.isArray(statuses) && statuses.includes(id));
  if ( defeated || has(deadStatus) || has("dead") ) return true;
  return (mode === FALLEN_MODES.down) && DOWN_STATUSES.some(has);
}
