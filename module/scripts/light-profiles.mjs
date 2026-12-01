import { MODULE_ID } from "./settings.mjs";
import { groundFuel, groundActions } from "./canvas/ground-lights.mjs";

const PROFILE_SETTING = "lightProfiles";
const core = () => game.modules.get("dnd5e-combat")?.api;
const stored = () => game.settings.get(MODULE_ID, PROFILE_SETTING);
const identifiers = ["candle", "torch", "lamp", "lantern-hooded", "lantern-bullseye"];
const aliases = { "hooded-lantern": "lantern-hooded", "bullseye-lantern": "lantern-bullseye" };
const normalized = id => Object.hasOwn(aliases, id) ? aliases[id] : id;

function defaultProfile(id, native) {
  if ( !native || !identifiers.includes(id) ) return native;
  const strength = id === "torch" ? 2 : 1;
  return { ...native, color: native.color ?? "#ffb56b",
    animation: { type: id === "candle" ? "pulse" : "torch", speed: strength, intensity: strength } };
}

function profileOf(item) {
  const api = core();
  const native = api.lights.native.profile(item);
  if ( native?.whileEnchanted ) return native;
  const id = normalized(api.content.identifierOf(item).id);
  const profiles = stored();
  return Object.hasOwn(profiles, id) ? profiles[id] : defaultProfile(id, native);
}

function listProfiles() {
  const data = stored();
  const builtin = core()?.content.builtin ?? {};
  return [...new Set([...identifiers, ...Object.keys(data)])].map(id => ({
    id, custom: Object.hasOwn(data, id), profile: foundry.utils.deepClone(data[id] ?? defaultProfile(id, builtin[id]?.carriedLight))
  }));
}

async function setProfile(rawId, profile) {
  if ( !game.user.isGM ) throw new Error("Only a GM can change light profiles.");
  const id = normalized(rawId.trim());
  if ( !/^[a-z0-9][a-z0-9-]*$/.test(id) || id === "constructor" || id === "prototype" ) throw new Error("Invalid item identifier.");
  const next = { ...stored() };
  if ( profile == null ) delete next[id];
  else {
    if ( !["ft", "m"].includes(profile.units) ) throw new Error("Invalid light units.");
    const errors = core().content.validate({ carriedLight: profile });
    if ( errors.length ) throw new Error(errors.join("\n"));
    next[id] = profile;
  }
  await game.settings.set(MODULE_ID, PROFILE_SETTING, next);
}

function fuels(token) {
  const ground = groundFuel(token);
  if ( ground ) return [ground];
  const actor = token.document.actor;
  if ( !actor?.isOwner ) return [];
  return (core()?.lights?.list(actor) ?? []).filter(light => light.lit);
}

export const carriedLightsApi = Object.freeze({ listProfiles, setProfile, groundActions, fuels });

export function registerLightProfiles() {
  game.settings.register(MODULE_ID, PROFILE_SETTING, { scope: "world", config: false, type: Object, default: {} });
  Hooks.on("dnd5e-combat.lightProviders", api => api.registerProvider({
    id: MODULE_ID, label: "DAS · Shadows & Ambience",
    read: item => api.native.read(item, profileOf(item)),
    execute: (item, action, options) => api.native.execute(item, action, { ...options, profile: profileOf(item) })
  }));
}
