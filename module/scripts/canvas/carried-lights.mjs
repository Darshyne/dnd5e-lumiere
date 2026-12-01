import { MODULE_ID, setting } from "../settings.mjs";
import { AIM, entersLowFuel, groundFuel, lightChat, lightLabel } from "./ground-lights.mjs";
import { prepareLightAppearance, registerLightAppearance } from "./light-appearance.mjs";

const FADE_MS = 260;
const reserves = new WeakMap();
const visibleLights = new Map();
const fades = new Map();
let aiming = null;
let aimFrame = null;
let primed = false;

function litSources(token) {
  const api = game.modules.get("dnd5e-combat")?.api?.lights;
  return Array.from(token.document.actor?.items ?? [])
    .filter(item => api?.provider(item) === MODULE_ID).map(item => api.item(item)).filter(light => light?.lit);
}

function fuelFraction({ left, full }={}) {
  return (Number.isFinite(left) && full > 0) ? Math.min(1, Math.max(0, left / full)) : null;
}

function refreshFuel(delta=0) {
  if ( !canvas.ready ) return;
  const flicker = setting("lowFuelFlicker");
  const threshold = setting("lowFuelThreshold") / 100;
  const announced = flicker && delta > 0 && game.users.activeGM?.isSelf ? new Set() : null;
  for ( const token of canvas.tokens.placeables ) {
    const ground = groundFuel(token);
    const sources = ground ? (ground.off ? [] : [ground]) : flicker ? litSources(token) : [];
    const fractions = sources.map(fuelFraction).filter(value => value !== null);
    const low = flicker && fractions.some(value => value > 0 && value <= threshold);
    const state = ground?.left === 0 ? "out" : low ? "low" : "";
    if ( (reserves.get(token) ?? "") !== state ) {
      reserves.set(token, state);
      refreshSource(token);
    }
    if ( !ground && low && announced ) {
      for ( const source of sources ) {
        if ( !announced.has(source.uuid) && entersLowFuel(source, delta, threshold) ) {
          announced.add(source.uuid);
          void lightChat(token.document, "CarriedSputter", { sourceName: source.name });
        }
      }
    }
  }
}

function refreshSource(token) {
  token.initializeLightSource();
  canvas.perception.update({ refreshLighting: true, refreshVision: true });
}

function canAim(token) {
  const light = token?.document.light;
  return token?.isOwner && !token.destroyed && (game.user.isGM || !token.document.hidden)
    && light.angle > 0 && light.angle < 360 && (light.bright > 0 || light.dim > 0)
    && litSources(token).length > 0;
}

function beginAim() {
  if ( aiming || !setting("aimLight") || !canvas.ready ) return false;
  const [token, other] = canvas.tokens.controlled;
  if ( other || !canAim(token) ) return false;
  aiming = { token, direction: null };
  // Alt reste disponible aux commandes de Foundry et aux modificateurs des jets.
  return false;
}

export function beginGroundAim(ground, commit) {
  if ( !canvas.ready || !ground.object ) return;
  cancelAim();
  aiming = { token: ground.object, direction: null, commit };
  ui.notifications.info(lightLabel("GroundAimHint"));
}

function updateAim(event, { confirm=false }={}) {
  if ( !aiming || (!confirm && event.buttons) ) return;
  const { token } = aiming;
  const point = canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY });
  const { x, y } = token.document.getLightOrigin();
  const dx = point.x - x;
  const dy = point.y - y;
  if ( Math.hypot(dx, dy) < 1 ) return;
  const radians = Math.atan2(dy, dx);
  // Les cônes Foundry à rotation zéro sont orientés vers le bas.
  const direction = (Math.round(radians * 180 / Math.PI) + 270) % 360;
  if ( direction === aiming.direction ) return;
  aiming.direction = direction;
  if ( aimFrame !== null ) return;
  aimFrame = requestAnimationFrame(() => {
    aimFrame = null;
    if ( aiming && canvas.ready && !aiming.token.destroyed ) refreshSource(aiming.token);
  });
}

function clearAim() {
  const previous = aiming;
  aiming = null;
  if ( aimFrame !== null ) cancelAnimationFrame(aimFrame);
  aimFrame = null;
  return previous;
}

function cancelAim() {
  const previous = clearAim();
  if ( previous?.direction != null && canvas.ready && !previous.token.destroyed ) refreshSource(previous.token);
}

function endAim() {
  if ( !aiming ) return false;
  if ( aiming.commit ) return false;
  const { token, direction } = clearAim();
  if ( direction !== null && setting("aimLight") && token.controlled && canAim(token) ) {
    token.document.setFlag(MODULE_ID, AIM, direction)
      .catch(error => console.warn(`${MODULE_ID} | light direction`, error))
      .finally(() => { if ( canvas.ready && !token.destroyed ) refreshSource(token); });
  } else if ( direction !== null && canvas.ready && !token.destroyed ) {
    refreshSource(token);
  }
  return false;
}

function setFade(graphic, fade, ratio) {
  if ( !fade.in ) graphic.alpha = fade.alpha * (1 - ratio);
  else if ( fade.uniform ) fade.uniform.colorationAlpha = fade.alpha * ratio;
}

function fadeTick() {
  for ( const [graphic, fade] of fades ) {
    if ( graphic.destroyed ) {
      fades.delete(graphic);
      continue;
    }
    const t = Math.min(1, (performance.now() - fade.start) / FADE_MS);
    const eased = t * t * (3 - 2 * t);
    if ( !fade.in && !graphic.parent ) canvas.effects.coloration?.addChild(graphic);
    setFade(graphic, fade, eased);
    if ( t < 1 ) continue;
    fades.delete(graphic);
    if ( !fade.in ) graphic.destroy();
  }
  if ( !fades.size ) canvas.app?.ticker.remove(fadeTick);
}

function fade(graphic, fadeIn) {
  if ( !graphic || graphic.destroyed ) return;
  const uniform = fadeIn ? graphic.shader?.uniforms : null;
  const alpha = fadeIn ? uniform?.colorationAlpha : graphic.alpha;
  if ( !Number.isFinite(alpha) ) return;
  if ( !fades.size ) canvas.app.ticker.add(fadeTick);
  const state = { start: performance.now(), alpha, in: fadeIn, uniform };
  fades.set(graphic, state);
  setFade(graphic, state, 0);
}

function clearFades() {
  for ( const [graphic, fade] of fades ) {
    if ( graphic.destroyed ) continue;
    if ( fade.in ) setFade(graphic, fade, 1);
    else graphic.destroy();
  }
  fades.clear();
  visibleLights.clear();
  canvas.app?.ticker.remove(fadeTick);
  primed = false;
}

function refreshTransitions() {
  if ( !setting("lightFades") ) {
    if ( primed ) clearFades();
    return;
  }
  const present = new Set();
  for ( const source of canvas.effects.lightSources ) {
    const token = source.object;
    if ( !(token instanceof foundry.canvas.placeables.Token) || !source.active || !source.shape?.points?.length ) continue;
    if ( token.document.hidden && !game.user.isGM ) continue;
    if ( !groundFuel(token) && !litSources(token).length ) continue;
    const id = token.document.uuid;
    present.add(id);
    if ( primed && !visibleLights.has(id) ) fade(source.coloration, true);
    visibleLights.set(id, { points: [...source.shape.points],
      color: source.data.color == null ? 0xffdda5 : Number(source.data.color) });
  }
  for ( const [id, prior] of visibleLights ) {
    if ( present.has(id) ) continue;
    visibleLights.delete(id);
    const container = canvas.effects.coloration;
    if ( !container ) continue;
    const glow = container.addChild(new PIXI.Graphics());
    glow.eventMode = "none";
    glow.blendMode = PIXI.BLEND_MODES.ADD;
    glow.beginFill(prior.color, 0.18).drawPolygon(prior.points).endFill();
    fade(glow, false);
  }
  primed = true;
}

export function refreshCarriedVisuals() {
  if ( !canvas.ready ) return;
  if ( !aiming?.commit && !setting("aimLight") ) cancelAim();
  refreshFuel();
  refreshTransitions();
}

export function registerCarriedVisuals() {
  registerLightAppearance();
  const Token = CONFIG.Token.objectClass;
  const getLightSourceData = Token.prototype._getLightSourceData;
  Token.prototype._getLightSourceData = function (...args) {
    const data = getLightSourceData.apply(this, args);
    // L'orientation de prévisualisation reste dans le client qui tient le raccourci.
    const preview = aiming?.token === this ? aiming.direction : null;
    const direction = preview ?? this.document.getFlag(MODULE_ID, AIM);
    if ( data.angle < 360 && Number.isFinite(direction) ) data.rotation = direction;
    if ( reserves.get(this) === "low" ) {
      data.animation = { ...data.animation, type: "torch", speed: 5, intensity: 7 };
    }
    const ground = groundFuel(this);
    if ( ground?.off || ground?.left === 0 ) data.disabled = true;
    prepareLightAppearance(this, data);
    return data;
  };
  game.keybindings.register(MODULE_ID, "aimLight", {
    name: lightLabel("AimKey"), hint: lightLabel("AimHint"),
    editable: [{ key: "AltLeft" }], onDown: beginAim, onUp: endAim,
    precedence: CONST.KEYBINDING_PRECEDENCE.PRIORITY
  });
  window.addEventListener("pointermove", updateAim);
  window.addEventListener("blur", cancelAim);
  window.addEventListener("keydown", event => {
    if ( event.key === "Escape" && aiming ) {
      cancelAim();
      event.stopImmediatePropagation();
      event.preventDefault();
    }
  }, { capture: true });
  const syncFuel = foundry.utils.debounce(refreshFuel, 25);
  Hooks.on("lightingRefresh", () => { syncFuel(); refreshTransitions(); });
  Hooks.on("canvasReady", refreshCarriedVisuals);
  Hooks.on("updateWorldTime", (_worldTime, delta) => refreshFuel(delta));
  Hooks.on("dnd5e-combat.claimClick", event => {
    if ( !aiming?.commit ) return;
    updateAim(event, { confirm: true });
    const { direction, commit } = aiming;
    cancelAim();
    event.preventDefault();
    event.stopImmediatePropagation();
    if ( direction !== null ) void commit(direction);
    return false;
  });
  Hooks.on("controlToken", (token, controlled) => { if ( !controlled && aiming?.token === token ) cancelAim(); });
  Hooks.on("updateToken", (doc, changes) => {
    if ( doc.object && foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`) ) refreshSource(doc.object);
  });
  Hooks.on("destroyToken", token => {
    if ( aiming?.token === token ) clearAim();
  });
  Hooks.on("canvasTearDown", () => {
    clearAim();
    clearFades();
  });
}
