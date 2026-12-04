import { MODULE_ID } from "./settings.mjs";
import { groundFuel, groundActions } from "./canvas/ground-lights.mjs";
import { beginGroundAim } from "./canvas/carried-lights.mjs";

const PROFILE_SETTING = "lightProfiles";
const FUEL_SETTING = "lightFuelGroups";
const core = () => game.modules.get("dnd5e-combat")?.api;
const stored = () => game.settings.get(MODULE_ID, PROFILE_SETTING);
const identifiers = ["candle", "torch", "lamp", "lantern-hooded", "lantern-bullseye"];
const aliases = { "hooded-lantern": "lantern-hooded", "bullseye-lantern": "lantern-bullseye" };
const normalized = id => Object.hasOwn(aliases, id) ? aliases[id] : id;
const validId = id => /^[a-z0-9][a-z0-9-]*$/.test(id) && !["constructor", "prototype"].includes(id);

function itemReference(item) {
  if ( item?.documentName !== "Item" ) return null;
  const identifier = core()?.content.identifierOf(item).id;
  return identifier ? { identifier, uuid: item.uuid, name: item.name, img: item.img } : null;
}

function fuelGroups() {
  return { oil: { minutes: 360, items: [{ identifier: "oil" }] },
    ...game.settings.get(MODULE_ID, FUEL_SETTING) };
}

const lightSettingsLabel = key => game.i18n.localize(`DND5E_LUMIERE.CarriedLight.${key}`);

function listFuelGroups() {
  return Object.entries(fuelGroups()).map(([id, group]) => ({
    id, ...foundry.utils.deepClone(group), name: group.name ?? lightSettingsLabel("Oil"),
    items: group.items.map(item => ({ ...item, name: item.name ?? lightSettingsLabel("Oil") }))
  }));
}

async function setFuelGroup(id, { name, minutes, items }) {
  if ( !game.user.isGM ) throw new Error("Only a GM can change fuel groups.");
  if ( !validId(id) || !name.trim() || !Number.isFinite(minutes) || minutes < 1
    || !Number.isSafeInteger(Math.round(minutes * 60)) || !Array.isArray(items) || !items.length
    || items.some(item => !item.identifier || !item.name) ) throw new Error(lightSettingsLabel("InvalidFuel"));
  const groups = game.settings.get(MODULE_ID, FUEL_SETTING);
  await game.settings.set(MODULE_ID, FUEL_SETTING, { ...groups, [id]: { name: name.trim(), minutes, items } });
}

function fuelFor(profile) {
  const selected = profile.fuelGroups ?? (profile.fuel === "oil" ? ["oil"] : null);
  if ( !selected?.length ) return profile;
  const groups = fuelGroups();
  const fuels = selected.flatMap(id => (groups[id]?.items ?? []).map(item => ({
    identifier: item.identifier, uuid: item.uuid, seconds: Math.round(groups[id].minutes * 60)
  })));
  if ( !fuels.length ) return profile;
  return { ...profile, fuel: fuels[0].identifier, fuels,
    burn: profile.burn ?? { value: fuels[0].seconds, units: "second" } };
}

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
  const source = item._stats?.compendiumSource ?? item.flags?.dnd5e?.sourceId;
  const match = source ? Object.values(profiles).find(profile => profile.item?.uuid === source) : null;
  const profile = match ?? (Object.hasOwn(profiles, id) ? profiles[id] : defaultProfile(id, native));
  return profile ? fuelFor(profile) : null;
}

function listProfiles() {
  const data = stored();
  const builtin = core()?.content.builtin ?? {};
  return [...new Set([...identifiers, ...Object.keys(data)])].map(id => ({
    id, custom: Object.hasOwn(data, id), profile: foundry.utils.deepClone(data[id] ?? defaultProfile(id, builtin[id]?.carriedLight))
  }));
}

async function setProfile(rawId, profile, previous=null) {
  if ( !game.user.isGM ) throw new Error("Only a GM can change light profiles.");
  const id = normalized(rawId.trim());
  if ( !validId(id) ) throw new Error("Invalid item identifier.");
  const next = { ...stored() };
  if ( profile == null ) delete next[id];
  else {
    if ( !["ft", "m"].includes(profile.units) ) throw new Error("Invalid light units.");
    const { item, appearance, fuelGroups: selected, ...rule } = profile;
    if ( selected && (!Array.isArray(selected) || selected.some(id => !Object.hasOwn(fuelGroups(), id))) ) {
      throw new Error(lightSettingsLabel("InvalidFuel"));
    }
    if ( appearance && ["bright", "dim"].some(key => {
      const { color, alpha } = appearance[key] ?? {};
      return !/^#[0-9a-f]{6}$/i.test(color) || !Number.isFinite(alpha) || alpha < 0 || alpha > 1;
    }) ) throw new Error(lightSettingsLabel("InvalidAppearance"));
    const errors = core().content.validate({ carriedLight: rule });
    if ( errors.length ) throw new Error(errors.join("\n"));
    if ( previous && previous !== id && Object.hasOwn(next, previous) ) delete next[previous];
    next[id] = profile;
  }
  await game.settings.set(MODULE_ID, PROFILE_SETTING, next);
  return id;
}

function fuels(token) {
  const ground = groundFuel(token);
  if ( ground ) return [ground];
  const actor = token.document.actor;
  if ( !actor?.isOwner ) return [];
  return (core()?.lights?.list(actor) ?? []).filter(light => light.lit);
}

export const carriedLightsApi = Object.freeze({ listProfiles, setProfile, listFuelGroups, setFuelGroup, itemReference,
  groundActions: (token, target) => groundActions(token, target, beginGroundAim), fuels });

export function registerLightProfiles() {
  game.settings.register(MODULE_ID, PROFILE_SETTING, { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, FUEL_SETTING, { scope: "world", config: false, type: Object, default: {} });
  Hooks.on("dnd5e-combat.lightProviders", api => api.registerProvider({
    id: MODULE_ID, label: "DAS · Shadows & Ambience",
    read: item => api.native.read(item, profileOf(item)),
    execute: (item, action, options) => api.native.execute(item, action, { ...options, profile: profileOf(item) })
  }));
}
