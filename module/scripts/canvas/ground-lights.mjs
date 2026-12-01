import { MODULE_ID, setting } from "../settings.mjs";

const QUERY = `${MODULE_ID}.transferLight`;
export const GROUND_LIGHT = "groundLight";
export const AIM = "lightDirection";
const lightsApi = () => game.modules.get("dnd5e-combat")?.api?.lights;
const transferApi = () => lightsApi()?.native;
const groundLight = token => token?.getFlag(MODULE_ID, GROUND_LIGHT);
export const groundAppearance = token => groundLight(token)?.profile.appearance;
const groundLightsLocked = () => game.settings.get(MODULE_ID, "lockGroundLights");
const expired = (light, worldTime=game.time.worldTime) => Number.isFinite(light?.expiresAt) && light.expiresAt <= worldTime;
const remaining = (light, worldTime=game.time.worldTime) => light.off ? (light.left ?? null)
  : Number.isFinite(light.expiresAt) ? Math.max(0, light.expiresAt - worldTime) : null;
const groundFlag = `flags.${MODULE_ID}.${GROUND_LIGHT}`;
let pending = Promise.resolve();
let stopGroundDrag;

function serialize(task) {
  const result = pending.then(task);
  pending = result.catch(() => {});
  return result;
}

export function lightLabel(key, data) {
  const path = `DND5E_LUMIERE.CarriedLight.${key}`;
  return data ? game.i18n.format(path, data) : game.i18n.localize(path);
}

export async function lightChat(token, key, data) {
  try {
    const escape = value => foundry.utils.escapeHTML(String(value ?? ""));
    const actor = token.actor;
    const text = lightLabel(`Chat.${key}`, Object.fromEntries(Object.entries({ tokenName: token.name, ...data })
      .map(([name, value]) => [name, escape(value)])));
    const whisper = token.hidden || actor ? game.users.filter(user =>
      user.isGM || (!token.hidden && actor?.testUserPermission(user, "OWNER"))).map(user => user.id) : null;
    await ChatMessage.implementation.create({
      speaker: { alias: token.name }, content: `<p>${text}</p>`, ...(whisper ? { whisper } : {})
    });
  } catch ( error ) { console.warn(`${MODULE_ID} | light chat`, error); }
}

export function entersLowFuel({ left, full }, delta, threshold) {
  const low = full * threshold;
  return delta > 0 && full > 0 && left > 0 && left <= low && left + delta > low;
}

async function burnOutGround(ground, light) {
  if ( !light.profile.fuel ) await ground.delete();
  else {
    if ( light.off ) return;
    await ground.update({ "light.bright": 0, "light.dim": 0,
      [`${groundFlag}.off`]: true, [`${groundFlag}.left`]: 0, [`${groundFlag}.expiresAt`]: null });
  }
  await lightChat(ground, light.profile.fuel ? "GroundEmpty" : "GroundBurnedOut", { sourceName: ground.name });
}

/** Un objet au sol est un seul document, avec son image, sa source native et son échéance. */
async function drop(api, token, item) {
  const snapshot = api.snapshot(item);
  if ( !snapshot ) return false;
  const { item: data, profile, down, full, left } = snapshot;
  const light = api.config(profile, down, token.parent);
  if ( !light.animation ) delete light.animation;
  const direction = light.angle < 360 ? token.getFlag(MODULE_ID, AIM) ?? token.rotation : 0;
  const { x, y } = token.getCenterPoint();
  const { sizeX, sizeY } = token.parent.grid;
  const [ground] = await token.parent.createEmbeddedDocuments("Token", [{
    name: item.name, actorId: null, actorLink: false, locked: groundLightsLocked(),
    x: Math.round(x - sizeX / 4), y: Math.round(y - sizeY / 4), width: 0.5, height: 0.5, depth: 0,
    level: token._source.level, elevation: token.elevation, sort: token.sort + 1,
    hidden: token.hidden, sight: { enabled: false }, texture: { src: item.img, scaleX: 0.7, scaleY: 0.7 },
    light, rotation: direction, lockRotation: true,
    flags: { [MODULE_ID]: { [GROUND_LIGHT]: {
      item: data, profile, down, full, direction, expiresAt: Number.isFinite(left) ? game.time.worldTime + left : null
    } } }
  }]);
  if ( !ground ) return false;
  try {
    if ( await api.release(item, token, snapshot) ) return true;
  } catch ( error ) {
    await ground.delete();
    throw error;
  }
  await ground.delete();
  return false;
}

async function pickUp(api, token, ground) {
  const light = groundLight(ground);
  if ( !light || !api.canReach(token, ground) ) return false;
  if ( expired(light) && !light.profile.fuel ) {
    await burnOutGround(ground, light);
    return false;
  }
  const [item] = await token.actor.createEmbeddedDocuments("Item", [light.item]);
  if ( !item ) return false;
  const oldDirection = token.getFlag(MODULE_ID, AIM);
  let aimed = false;
  try {
    const left = remaining(light);
    if ( left === 0 && !light.profile.fuel ) {
      await item.delete();
      await burnOutGround(ground, light);
      return false;
    }
    const lit = await api.receive(item, token, { profile: light.profile, down: light.down, left,
      ...(light.off ? { lit: false } : {}) });
    if ( lit && light.profile.angle < 360 ) {
      await token.setFlag(MODULE_ID, AIM, light.direction);
      aimed = true;
    }
    await ground.delete();
    if ( ground.parent.tokens.has(ground.id) ) throw new Error("Ground light was not removed");
    if ( !lit && !light.off && left > 0 ) await lightChat(ground, "GroundExtinguished",
      { sourceName: ground.name, remainingMinutes: Math.ceil(left / 60) });
    return true;
  } catch ( error ) {
    await item.delete();
    if ( aimed ) {
      if ( oldDirection === undefined ) await token.unsetFlag(MODULE_ID, AIM);
      else await token.setFlag(MODULE_ID, AIM, oldDirection);
    }
    throw error;
  }
}

async function controlGround(api, ground, light, action, direction) {
  if ( expired(light) ) {
    await burnOutGround(ground, light);
    return light.profile.fuel && action === "groundOn" ? "noFuel" : false;
  }
  if ( action === "groundAim" ) {
    if ( !(light.profile.angle > 0 && light.profile.angle < 360) || !Number.isInteger(direction)
      || direction < 0 || direction >= 360 ) return false;
    await ground.update({ rotation: direction, [`${groundFlag}.direction`]: direction });
    return true;
  }
  const left = remaining(light);
  if ( action === "groundOff" && !light.off ) {
    await ground.update({ "light.bright": 0, "light.dim": 0,
      [`${groundFlag}.off`]: true, [`${groundFlag}.left`]: left, [`${groundFlag}.expiresAt`]: null });
    await lightChat(ground, Number.isFinite(left) ? "GroundExtinguished" : "GroundExtinguishedUntimed",
      { sourceName: ground.name, remainingMinutes: Math.ceil(left / 60) });
    return true;
  }
  if ( action !== "groundOn" || !light.off ) return false;
  if ( left === 0 ) return "noFuel";
  const { bright, dim } = api.config(light.profile, light.down, ground.parent);
  await ground.update({ "light.bright": bright, "light.dim": dim, [`${groundFlag}.off`]: false,
    [`${groundFlag}.expiresAt`]: Number.isFinite(left) ? game.time.worldTime + left : null });
  return true;
}

function handleTransfer(payload, { user }={}) {
  return serialize(async () => {
    const api = transferApi();
    if ( !api || !user?.active || !game.users.activeGM?.isSelf ) return false;
    const scene = game.scenes.get(payload?.scene);
    if ( !scene ) return false;
    if ( payload.action === "move" ) {
      const ground = scene.tokens.get(payload.ground);
      if ( !groundLight(ground) || ground.actorId || ground.locked || groundLightsLocked() ) return false;
      if ( !user.isGM && (ground.hidden || user.viewedScene !== scene.id) ) return false;
      const { x, y } = payload;
      const { sceneX, sceneY, sceneWidth, sceneHeight } = scene.dimensions;
      const { sizeX, sizeY } = scene.grid;
      if ( !Number.isInteger(x) || !Number.isInteger(y) || x < sceneX || y < sceneY
        || x + ground.width * sizeX > sceneX + sceneWidth || y + ground.height * sizeY > sceneY + sceneHeight ) return false;
      await ground.update({ x, y });
      return true;
    }
    if ( !setting("groundLights") ) return false;
    const token = scene.tokens.get(payload.token);
    if ( ["groundOn", "groundOff", "groundAim"].includes(payload.action) ) {
      const ground = scene.tokens.get(payload.ground);
      const light = groundLight(ground);
      if ( !light || (!user.isGM && (ground.hidden || token?.hidden
        || !token?.actor?.testUserPermission(user, "OWNER") || !api.canReach(token, ground))) ) return false;
      return controlGround(api, ground, light, payload.action, payload.direction);
    }
    if ( !token?.actor?.testUserPermission(user, "OWNER") || (token.hidden && !user.isGM) ) return false;
    if ( payload.action === "drop" ) {
      const item = token.actor.items.get(payload.item);
      return lightsApi().provider(item) === MODULE_ID && drop(api, token, item);
    }
    if ( payload.action !== "pickUp" ) return false;
    const ground = scene.tokens.get(payload.ground);
    if ( !ground || (ground.hidden && !user.isGM) ) return false;
    return pickUp(api, token, ground);
  });
}

function beginGroundDrag(event) {
  if ( game.user.isGM || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
    || !canvas.tokens.active || (ui.controls?.tool?.name ?? game.activeTool ?? "select") !== "select"
    || groundLightsLocked() ) return;
  const position = e => canvas.canvasCoordinatesFromClient({ x: e.clientX, y: e.clientY });
  const start = position(event);
  const token = canvas.tokens.placeables.findLast(token => token.isVisible && !token.document.hidden
    && !token.document.locked && groundLight(token.document) && token.bounds.contains(start.x, start.y));
  if ( !token ) return;

  stopGroundDrag?.();
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  const outline = canvas.controls.addChild(new PIXI.Graphics());
  outline.eventMode = "none";
  outline.lineStyle(2, 0xffc971, 0.9).drawRect(0, 0, token.w, token.h);
  outline.visible = false;
  const { x, y } = token.document;
  const destination = e => {
    const point = position(e);
    return { x: Math.round(x + point.x - start.x), y: Math.round(y + point.y - start.y) };
  };
  const moved = e => Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) > 6;
  stopGroundDrag = () => {
    controller.abort();
    if ( !outline.destroyed ) outline.destroy();
    stopGroundDrag = null;
  };
  window.addEventListener("pointermove", e => {
    if ( e.pointerId !== event.pointerId ) return;
    outline.visible = moved(e);
    const { x, y } = destination(e);
    outline.position.set(x, y);
  }, options);
  window.addEventListener("pointerup", e => {
    if ( e.pointerId !== event.pointerId ) return;
    stopGroundDrag();
    if ( e.target === canvas.app?.view && moved(e) && !token.destroyed ) {
      void request("move", token.document, { ground: token.id, ...destination(e) });
    }
  }, options);
  window.addEventListener("pointercancel", e => {
    if ( e.pointerId === event.pointerId ) stopGroundDrag();
  }, options);
  window.addEventListener("keydown", e => { if ( e.key === "Escape" ) stopGroundDrag(); }, options);
  window.addEventListener("blur", stopGroundDrag, options);
  event.preventDefault();
  event.stopImmediatePropagation();
  return false;
}

async function request(action, token, data) {
  const gm = game.users.activeGM;
  if ( !gm ) return ui.notifications.warn(lightLabel("NoGM"));
  const payload = { action, scene: token.parent.id, token: token.id, ...data };
  try {
    const ok = gm.isSelf ? await handleTransfer(payload, { user: game.user }) : await gm.query(QUERY, payload);
    if ( ok === "noFuel" ) return ui.notifications.warn(lightLabel("GroundNoFuel"));
    if ( ok ) return;
  } catch ( error ) {
    console.warn(`${MODULE_ID} | light transfer`, error);
  }
  ui.notifications.warn(lightLabel("TransferFailed"));
}

export function groundActions(token, target, aim) {
  const api = transferApi();
  const actions = [];
  if ( !api || !setting("groundLights") ) return actions;
  const ground = groundLight(target);
  const ownsCarrier = token?.actor?.isOwner;
  if ( ground && (game.user.isGM || (ownsCarrier && !target.hidden && target.object?.isVisible && api.canReach(token, target))) ) {
    const carrier = token ?? target;
    const action = ground.off || expired(ground) ? "groundOn" : "groundOff";
    actions.push({ action, name: target.name, run: () => request(action, carrier, { ground: target.id }) });
    if ( aim && ground.profile.angle > 0 && ground.profile.angle < 360 ) {
      actions.push({ action: "groundAim", name: target.name, run: () => aim(target,
        direction => request("groundAim", carrier, { ground: target.id, direction })) });
    }
  }
  if ( !ownsCarrier ) return actions;
  if ( token === target ) {
    for ( const item of token.actor.items ) {
      if ( lightsApi().provider(item) !== MODULE_ID || !api.snapshot(item) ) continue;
      actions.push({ action: "drop", name: item.name,
        run: () => request("drop", token, { item: item.id }) });
    }
  }
  // Le menu du porteur fonctionne aussi si sa figurine recouvre l'objet déposé à ses pieds.
  const candidates = token === target ? token.parent.tokens : [target];
  for ( const ground of candidates ) {
    const light = groundLight(ground);
    if ( !light || (expired(light) && !light.profile.fuel) || (!game.user.isGM && (ground.hidden || !ground.object?.isVisible))
      || !api.canReach(token, ground) ) continue;
    actions.push({ action: "pickUp", name: ground.name,
      run: () => request("pickUp", token, { ground: ground.id }) });
  }
  return actions;
}

function reapGroundLights(worldTime=game.time.worldTime, delta=0) {
  // La suppression s'effectue aussi dans les scènes que le MJ ne regarde pas.
  if ( !game.users.activeGM?.isSelf ) return;
  return serialize(async () => {
    if ( !game.users.activeGM?.isSelf ) return;
    const flicker = delta > 0 && setting("lowFuelFlicker");
    const threshold = flicker ? setting("lowFuelThreshold") / 100 : 0;
    for ( const scene of game.scenes ) {
      for ( const token of scene.tokens ) {
        const light = groundLight(token);
        if ( !light || light.off ) continue;
        if ( expired(light, worldTime) ) await burnOutGround(token, light);
        else if ( flicker && entersLowFuel({ left: remaining(light, worldTime), full: light.full }, delta, threshold) ) {
          await lightChat(token, "GroundSputter", { sourceName: token.name });
        }
      }
    }
  }).catch(error => console.warn(`${MODULE_ID} | ground light expiry`, error));
}

export function groundFuel(token) {
  const state = groundLight(token.document);
  if ( !state ) return null;
  return { left: remaining(state), full: state.full, off: !!state.off };
}

export function registerGroundLights() {
  CONFIG.queries[QUERY] = handleTransfer;
  const syncGroundLocks = () => {
    if ( !game.users.activeGM?.isSelf ) return;
    return serialize(async () => {
      if ( !game.users.activeGM?.isSelf ) return;
      const locked = groundLightsLocked();
      for ( const scene of game.scenes ) {
        const updates = scene.tokens.filter(token => groundLight(token) && token.locked !== locked)
          .map(token => ({ _id: token.id, locked }));
        if ( updates.length ) await scene.updateEmbeddedDocuments("Token", updates);
      }
    }).catch(error => console.warn(`${MODULE_ID} | ground light lock`, error));
  };
  for ( const hook of ["createSetting", "updateSetting", "deleteSetting"] ) {
    Hooks.on(hook, doc => { if ( doc.key === `${MODULE_ID}.lockGroundLights` ) return syncGroundLocks(); });
  }
  Hooks.on("dnd5e-combat.claimClick", beginGroundDrag);
  Hooks.on("canvasTearDown", () => stopGroundDrag?.());
  Hooks.on("updateWorldTime", reapGroundLights);
  Hooks.on("userConnected", () => reapGroundLights());
  Hooks.once("ready", syncGroundLocks);
  Hooks.once("ready", () => reapGroundLights());
}
