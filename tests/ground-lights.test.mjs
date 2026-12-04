import { afterEach, describe, expect, it, vi } from "vitest";
import { AIM, entersLowFuel, GROUND_LIGHT, groundFuel, registerGroundLights } from "../module/scripts/canvas/ground-lights.mjs";
import { MODULE_ID } from "../module/scripts/settings.mjs";

function fixture() {
  const api = { canReach: vi.fn(() => true), receive: vi.fn(async () => true), config: () => ({ bright: 18, dim: 36 }) };
  const light = {
    item: { name: "Lanterne sourde", system: { quantity: 1 } },
    profile: { angle: 53, fuel: "oil" }, down: false, direction: 270, expiresAt: 200, full: 100
  };
  const scene = { id: "scene", tokens: new Map() };
  const ground = { id: "lamp", name: "Lanterne sourde", parent: scene, getFlag: (_module, key) => key === GROUND_LIGHT ? light : undefined,
    update: vi.fn(async patch => {
      for ( const [key, value] of Object.entries(patch) ) {
        if ( key.startsWith(`flags.${MODULE_ID}.${GROUND_LIGHT}.`) ) light[key.split(".").at(-1)] = value;
      }
    }),
    delete: vi.fn(async () => scene.tokens.delete("lamp")) };
  const makeCarrier = id => ({
    id, parent: scene, getFlag: () => undefined, setFlag: vi.fn(), unsetFlag: vi.fn(),
    actor: {
      testUserPermission: vi.fn((user, permission) => (user.id === id) && (permission === "OWNER")),
      createEmbeddedDocuments: vi.fn(async () => [{ delete: vi.fn() }])
    }
  });
  const first = makeCarrier("first");
  const second = makeCarrier("second");
  for ( const token of [ground, first, second] ) scene.tokens.set(token.id, token);
  vi.stubGlobal("game", {
    users: { activeGM: { isSelf: true } }, scenes: new Map([[scene.id, scene]]),
    modules: new Map([["dnd5e-combat", { api: { lights: { native: api } } }]]),
    settings: { get: (_module, key) => ({ lockGroundLights: false, lowFuelThreshold: 10 })[key] ?? true },
    i18n: { format: (key, data) => `${key} ${data.sourceName} ${data.remainingMinutes ?? ""}` },
    time: { worldTime: 125 }
  });
  vi.stubGlobal("CONFIG", { queries: {} });
  vi.stubGlobal("Hooks", { on: vi.fn(), once: vi.fn() });
  vi.stubGlobal("foundry", { utils: { escapeHTML: value => value } });
  vi.stubGlobal("ChatMessage", { implementation: { create: vi.fn(async () => {}) } });
  registerGroundLights();
  const pickUp = (token, user=token) => CONFIG.queries[`${MODULE_ID}.transferLight`](
    { action: "pickUp", scene: scene.id, token: token.id, ground: ground.id },
    { user: { id: user.id, active: true } }
  );
  return { api, first, second, ground, light, pickUp };
}

afterEach(() => vi.unstubAllGlobals());

describe("ramassage d'une lumière au sol", () => {
  it("transfère une seule unité lorsque deux joueurs se présentent simultanément", async () => {
    const { api, first, second, ground, light, pickUp } = fixture();
    expect(await Promise.all([pickUp(first), pickUp(second)])).toEqual([true, false]);
    expect(first.actor.createEmbeddedDocuments).toHaveBeenCalledWith("Item", [light.item]);
    expect(second.actor.createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(api.receive).toHaveBeenCalledOnce();
    expect(api.receive).toHaveBeenCalledWith(expect.anything(), first,
      { profile: light.profile, down: false, left: 75 });
    expect(first.setFlag).toHaveBeenCalledWith(MODULE_ID, AIM, 270);
    expect(ground.delete).toHaveBeenCalledOnce();
  });

  it("revalide le propriétaire, la portée et l'autorité du MJ avant d'écrire", async () => {
    const { api, first, second, ground, pickUp } = fixture();
    expect(await pickUp(first, second)).toBe(false);
    api.canReach.mockReturnValueOnce(false);
    expect(await pickUp(first)).toBe(false);
    game.users.activeGM = null;
    expect(await pickUp(first)).toBe(false);
    expect(first.actor.createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(ground.delete).not.toHaveBeenCalled();
  });

  it("laisse une lanterne vide ramassable et consume une torche arrivée à échéance", async () => {
    const lamp = fixture();
    game.time.worldTime = 300;
    lamp.api.receive.mockResolvedValueOnce(false);
    expect(await lamp.pickUp(lamp.first)).toBe(true);
    expect(lamp.api.receive).toHaveBeenCalledWith(expect.anything(), lamp.first,
      { profile: lamp.light.profile, down: false, left: 0 });
    expect(lamp.first.setFlag).not.toHaveBeenCalled();

    const torch = fixture();
    torch.light.profile = { angle: 360 };
    game.time.worldTime = 300;
    expect(await torch.pickUp(torch.first)).toBe(false);
    expect(torch.ground.delete).toHaveBeenCalledOnce();
    expect(torch.first.actor.createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(ChatMessage.implementation.create).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringContaining("Chat.GroundBurnedOut")
    }));
  });
});

it("déverrouille les sources déjà déposées sans modifier les autres tokens", async () => {
  const { ground, first } = fixture();
  const scene = ground.parent;
  ground.locked = first.locked = true;
  scene.tokens.filter = predicate => [...scene.tokens.values()].filter(predicate);
  scene.updateEmbeddedDocuments = vi.fn(async () => []);
  game.scenes = [scene];
  const [, updateSetting] = Hooks.on.mock.calls.find(([hook]) => hook === "updateSetting");
  await updateSetting({ key: `${MODULE_ID}.lockGroundLights` });
  expect(scene.updateEmbeddedDocuments).toHaveBeenCalledWith("Token", [{ _id: ground.id, locked: false }]);
});

it("laisse un joueur déplacer une source visible par le MJ, avec validation de la cible et de la scène", async () => {
  const { ground, first } = fixture();
  const scene = ground.parent;
  scene.dimensions = { sceneX: 100, sceneY: 100, sceneWidth: 500, sceneHeight: 500 };
  scene.grid = { sizeX: 100, sizeY: 100 };
  ground.width = ground.height = 0.5;
  ground.update = vi.fn(async () => {});
  const move = (patch, user={ id: "another-player", active: true, viewedScene: scene.id }) =>
    CONFIG.queries[`${MODULE_ID}.transferLight`](
      { action: "move", scene: scene.id, ground: ground.id, x: 200, y: 300, ...patch }, { user });
  expect(await move({})).toBe(true);
  expect(ground.update).toHaveBeenCalledWith({ x: 200, y: 300 });
  expect(await move({ ground: first.id })).toBe(false);
  expect(await move({ x: 551 })).toBe(false);
  expect(await move({}, { active: true, viewedScene: "other" })).toBe(false);
  game.settings.get = () => true;
  expect(await move({})).toBe(false);
  game.settings.get = () => false;
  ground.hidden = true;
  expect(await move({})).toBe(false);
  ground.hidden = false;
  ground.locked = true;
  expect(await move({})).toBe(false);
  expect(ground.update).toHaveBeenCalledOnce();
});

it("envoie la destination à la fin du glisser d’un joueur en conservant le point de prise", async () => {
  const { ground } = fixture();
  const [board, outline] = [{}, { position: { set: vi.fn() }, destroy: vi.fn() }];
  outline.lineStyle = () => outline;
  outline.drawRect = vi.fn();
  Object.assign(ground, { x: 100, y: 110 });
  const token = { id: ground.id, document: ground, isVisible: true, w: 50, h: 50,
    bounds: { contains: vi.fn(() => true) } };
  const query = vi.fn(async () => true);
  Object.assign(game, { user: { isGM: false }, users: { activeGM: { isSelf: false, query } } });
  vi.stubGlobal("canvas", { tokens: { active: true, placeables: [token] }, app: { view: board },
    canvasCoordinatesFromClient: point => point, controls: { addChild: () => outline } });
  vi.stubGlobal("ui", { controls: { tool: { name: "select" } } });
  vi.stubGlobal("PIXI", { Graphics: class {} });
  const listeners = new Map();
  vi.stubGlobal("window", { addEventListener: (name, callback) => listeners.set(name, callback) });
  const [, begin] = Hooks.on.mock.calls.find(([hook]) => hook === "dnd5e-combat.claimClick");
  expect(begin({ pointerId: 1, clientX: 120, clientY: 125,
    preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() })).toBe(false);
  const end = { target: board, pointerId: 1, clientX: 220, clientY: 325 };
  listeners.get("pointermove")(end);
  expect(outline.position.set).toHaveBeenCalledWith(200, 310);
  listeners.get("pointerup")(end);
  expect(query).toHaveBeenCalledWith(`${MODULE_ID}.transferLight`, {
    action: "move", scene: ground.parent.id, token: ground.id, ground: ground.id, x: 200, y: 310
  });
  expect(outline.destroy).toHaveBeenCalledOnce();
});

it("éteint, oriente et rallume une lanterne au sol sans dépenser la réserve en pause", async () => {
  const { api, ground, first, light, pickUp } = fixture();
  const control = (action, data={}, user={ id: first.id, active: true }) =>
    CONFIG.queries[`${MODULE_ID}.transferLight`](
      { action, scene: ground.parent.id, token: first.id, ground: ground.id, ...data }, { user });
  api.canReach.mockReturnValueOnce(false);
  expect(await control("groundOff")).toBe(false);
  expect(await control("groundOff")).toBe(true);
  expect(groundFuel({ document: ground })).toEqual({ left: 75, full: 100, off: true });
  expect(ChatMessage.implementation.create).toHaveBeenCalledWith(expect.objectContaining({
    content: expect.stringContaining("Chat.GroundExtinguished")
  }));
  game.time.worldTime = 500;
  expect(await control("groundAim", { direction: 56 })).toBe(true);
  expect(light.direction).toBe(56);
  expect(await control("groundAim", { direction: -1 })).toBe(false);
  api.canReach.mockReturnValue(false);
  expect(await control("groundAim", { token: null, direction: 95 }, { active: true, isGM: true })).toBe(true);
  expect(light.direction).toBe(95);
  api.canReach.mockReturnValue(true);
  expect(await control("groundOn")).toBe(true);
  expect(light.expiresAt).toBe(575);
  expect(await control("groundOff")).toBe(true);
  api.receive.mockResolvedValueOnce(false);
  expect(await pickUp(first)).toBe(true);
  expect(api.receive).toHaveBeenLastCalledWith(expect.anything(), first,
    { profile: light.profile, down: false, left: 75, lit: false });
});

it("annonce les seuils et distingue les cendres d’une lanterne vide", async () => {
  const { ground, light } = fixture();
  const scene = ground.parent;
  scene.tokens[Symbol.iterator] = scene.tokens.values;
  game.scenes = [scene];
  const [, updateClock] = Hooks.on.mock.calls.find(([hook]) => hook === "updateWorldTime");
  expect(entersLowFuel({ left: 9, full: 100 }, 2, 0.1)).toBe(true);
  expect(entersLowFuel({ left: 8, full: 100 }, 1, 0.1)).toBe(false);
  game.time.worldTime = 191;
  await updateClock(191, 6);
  game.time.worldTime = 192;
  await updateClock(192, 1);
  game.time.worldTime = 200;
  await updateClock(200, 8);
  await updateClock(201, 1);
  expect(light.off).toBe(true);
  expect(ChatMessage.implementation.create.mock.calls.map(([message]) => message.content)).toEqual([
    expect.stringContaining("Chat.GroundSputter"), expect.stringContaining("Chat.GroundEmpty")
  ]);
  expect(ground.delete).not.toHaveBeenCalled();
});
