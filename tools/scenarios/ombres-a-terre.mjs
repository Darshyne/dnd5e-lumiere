/**
 * Fallen creatures cast no shadow (setting `fallenShadows`). On a temporary dark scene with one NPC token and one ambient light, the
 * GM client checks that the token's contact shadow and light-cast shadow:
 *  1. are drawn while it stands;
 *  2. go when it is prone, unconscious, dead, or its combatant is marked defeated — and come back when that ends;
 *  3. stay under a prone creature in mode « defeated », and under a dead one in mode « keep ».
 * Rendering only: the module writes nothing; the scenario itself toggles statuses and the combatant mark. Restored: scene, actor,
 * combat, settings.
 *
 * Run with the Core's runner: `node tools/scenario.mjs "../Foundry dnd5 Vision et lumière/tools/scenarios/ombres-a-terre.mjs"`
 * (on the bench: `npm run banc:passe -- "<that path>"`, after `npm run banc:moteur -- --module dnd5e-lumiere "<worktree>"` to try a
 * worktree).
 */
export default {
  name: "shadows — fallen creatures (dead, defeated, prone, unconscious) cast no shadow",

  async run(ctx) {
    const gm = async (code, args) => (await ctx.call("run-script", { code, ...(args ? { args } : {}), waitMs: 30000 }))?.result;

    const setup = await gm(`
      if ( !game.modules.get("dnd5e-lumiere")?.active ) return { missing: true };
      const previous = { scene: canvas.scene?.id ?? null, mode: game.settings.get("dnd5e-lumiere", "fallenShadows"),
        contact: game.settings.get("dnd5e-lumiere", "contactShadow"), cast: game.settings.get("dnd5e-lumiere", "lightShadows") };
      const TEST = { "dnd5e-lumiere": { test: true } };
      const scene = await Scene.create({ name: "DAS Shadows — fallen (test)", width: 1000, height: 800, padding: 0,
        grid: { size: 100, distance: 5 }, tokenVision: false,
        environment: { darknessLevel: 1, globalLight: { enabled: false } }, flags: TEST });
      const npc = await Actor.implementation.create({ name: "DAS test fallen", type: "npc", img: "icons/svg/mystery-man.svg",
        system: { attributes: { hp: { value: 10, max: 10 } }, details: { type: { value: "humanoid" } } }, flags: TEST });
      const [token] = await scene.createEmbeddedDocuments("Token", [{ name: npc.name, actorId: npc.id, actorLink: true, x: 400, y: 400 }]);
      await scene.createEmbeddedDocuments("AmbientLight", [{ x: 250, y: 450, config: { dim: 30, bright: 15, luminosity: 0.5 } }]);
      await game.settings.set("dnd5e-lumiere", "contactShadow", true);
      await game.settings.set("dnd5e-lumiere", "lightShadows", true);
      await game.settings.set("dnd5e-lumiere", "fallenShadows", "down");
      await scene.view();
      for ( let i = 0; i < 40 && ((canvas.scene?.id !== scene.id) || !canvas.ready); i++ ) await new Promise(r => setTimeout(r, 250));
      await new Promise(r => setTimeout(r, 800));
      return { previous, scene: scene.id, viewed: canvas.scene?.id === scene.id, actor: npc.id, token: token.id };`);
    if ( setup?.missing ) { ctx.log("dnd5e-lumiere is not active in this world: not applicable"); return; }
    if ( !ctx.expect(setup?.viewed, "scene, NPC token and light ready, viewed by the GM") ) return;
    ctx.restore(() => gm(`
      for ( const combat of game.combats.filter(c => c.getFlag("dnd5e-lumiere", "test")) ) await combat.delete();
      if ( args.previous.scene ) await game.scenes.get(args.previous.scene)?.view();
      await game.scenes.get(args.scene)?.delete();
      await game.actors.get(args.actor)?.delete();
      await game.settings.set("dnd5e-lumiere", "fallenShadows", args.previous.mode);
      await game.settings.set("dnd5e-lumiere", "contactShadow", args.previous.contact);
      await game.settings.set("dnd5e-lumiere", "lightShadows", args.previous.cast);
      return true;`, setup).catch(err => ctx.log(`cleanup: ${err.message}`)));

    // The shadows drawn for the token on this client: contact (one) and light-cast (visible ones).
    const shadows = () => gm(`
      await new Promise(r => setTimeout(r, 400));
      const token = canvas.tokens.get(args.token);
      if ( !token ) return null;
      const mine = canvas.primary.children.filter(c => !c.destroyed && c.name?.startsWith("dnd5e-lumiere.")
        && c.name.endsWith("." + token.objectId));
      return { contact: mine.filter(c => c.name.startsWith("dnd5e-lumiere.contact.")).length,
        cast: mine.filter(c => c.name.startsWith("dnd5e-lumiere.cast.") && c.visible).length };`, setup);
    const status = (id, active) => gm(`
      await game.actors.get(args.actor).toggleStatusEffect(args.id, { active: args.active, overlay: args.id === "dead" });
      return true;`, { ...setup, id, active });
    const mode = value => gm(`await game.settings.set("dnd5e-lumiere", "fallenShadows", args.value); return true;`, { ...setup, value });
    const shows = s => (s?.contact === 1) && (s?.cast >= 1);
    const hidden = s => (s?.contact === 0) && (s?.cast === 0);

    // 1. Standing: both shadows.
    const standing = await shadows();
    if ( !ctx.expect(shows(standing), `standing creature: contact and light-cast shadows drawn (${JSON.stringify(standing)})`) ) return;

    // 2. Each status removes them, and they come back with it.
    for ( const id of ["prone", "unconscious", "dead"] ) {
      await status(id, true);
      const down = await shadows();
      ctx.expect(hidden(down), `${id}: no shadow (${JSON.stringify(down)})`);
      await status(id, false);
      // Unconscious carries prone in dnd5e: clear it too.
      if ( id === "unconscious" ) await status("prone", false);
      const up = await shadows();
      ctx.expect(shows(up), `${id} ended: shadows back (${JSON.stringify(up)})`);
    }

    // The combatant's « defeated » mark alone (no status), as a tracker toggle by another module could leave it.
    const combat = await gm(`
      const combat = await Combat.implementation.create({ scene: args.scene, flags: { "dnd5e-lumiere": { test: true } } });
      const [combatant] = await combat.createEmbeddedDocuments("Combatant", [{ tokenId: args.token, sceneId: args.scene, actorId: args.actor }]);
      return { combat: combat.id, combatant: combatant.id };`, setup);
    const defeated = value => gm(`await game.combats.get(args.combat).combatants.get(args.combatant).update({ defeated: args.value }); return true;`,
      { ...combat, value });
    await defeated(true);
    const marked = await shadows();
    ctx.expect(hidden(marked), `combatant marked defeated: no shadow (${JSON.stringify(marked)})`);
    await defeated(false);
    const unmarked = await shadows();
    ctx.expect(shows(unmarked), `defeated mark removed: shadows back (${JSON.stringify(unmarked)})`);
    await defeated(true);
    await gm(`await game.combats.get(args.combat).delete(); return true;`, combat);
    const ended = await shadows();
    ctx.expect(shows(ended), `combat deleted with the creature marked defeated: shadows back (${JSON.stringify(ended)})`);

    // 3. Modes: « defeated » keeps the shadow under a prone creature, « keep » under a dead one.
    await mode("defeated");
    await status("prone", true);
    const proneKept = await shadows();
    ctx.expect(shows(proneKept), `mode « defeated »: prone creature keeps its shadows (${JSON.stringify(proneKept)})`);
    await status("prone", false);
    await status("dead", true);
    const deadGone = await shadows();
    ctx.expect(hidden(deadGone), `mode « defeated »: dead creature has none (${JSON.stringify(deadGone)})`);
    await mode("keep");
    const deadKept = await shadows();
    ctx.expect(shows(deadKept), `mode « keep »: dead creature keeps its shadows (${JSON.stringify(deadKept)})`);
    await status("dead", false);
  }
};
