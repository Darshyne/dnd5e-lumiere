/**
 * Creatures lying on the ground (dead, defeated, and per the `fallenShadows` setting prone or unconscious) cast no
 * shadow. Read on this client from the actor's statuses and the combatant's "defeated" mark — the same data DAS · Core
 * reads, without its API (its `creatureDefeated` hook only fires on the active GM, and this rendering is per client).
 *
 * Neither prone nor a combatant's "defeated" mark are special statuses for the core, so no `refreshToken` follows
 * them: `registerFallen` listens to effects and combatants and resyncs the tokens concerned. Nothing is written.
 */

import { FALLEN_MODES, isFallen } from "../core/shadowless.mjs";
import { setting } from "../settings.mjs";

/** @param {Token} token  @returns {boolean} */
export function isFallenToken(token) {
  const doc = token?.document;
  const mode = setting("fallenShadows") ?? FALLEN_MODES.down;
  if ( !doc || (mode === FALLEN_MODES.keep) ) return false;
  return isFallen({
    statuses: doc.actor?.statuses,
    defeated: doc.combatant?.defeated === true,
    deadStatus: CONFIG.specialStatusEffects?.DEFEATED ?? "dead"
  }, mode);
}

/**
 * @param {(token: Token) => void} sync  Resyncs one token (the entry's `syncToken`).
 */
export function registerFallen(sync) {
  const pending = new Set();
  // Statuses are prepared after the effect hook returns: resync on the next tick, once per token.
  const flush = foundry.utils.debounce(() => {
    for ( const token of pending ) if ( !token.destroyed ) sync(token);
    pending.clear();
  }, 0);
  const queue = tokens => {
    for ( const token of tokens ) if ( token ) pending.add(token);
    if ( pending.size ) flush();
  };
  const tokensOfActor = actor => {
    if ( !actor || !canvas.ready ) return [];
    return actor.getActiveTokens?.(true) ?? [];
  };

  const onEffect = effect => {
    // An effect on an actor, or on one of its items (transferred to the actor).
    const parent = effect?.parent;
    const actor = (parent?.documentName === "Actor") ? parent : parent?.actor;
    queue(tokensOfActor(actor));
  };
  for ( const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"] ) Hooks.on(hook, onEffect);

  const onCombatant = (combatant, changes) => {
    if ( changes && !("defeated" in changes) ) return;
    queue([combatant?.token?.object]);
  };
  Hooks.on("createCombatant", combatant => onCombatant(combatant));
  Hooks.on("updateCombatant", onCombatant);
  Hooks.on("deleteCombatant", combatant => onCombatant(combatant));
  // A deleted combat takes its combatants (and their "defeated" marks) with it.
  Hooks.on("deleteCombat", combat => queue((combat?.combatants ?? []).map(c => c.token?.object)));
}
