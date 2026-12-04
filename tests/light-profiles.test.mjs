import { afterEach, expect, it, vi } from "vitest";
import { carriedLightsApi, registerLightProfiles } from "../module/scripts/light-profiles.mjs";

afterEach(() => vi.unstubAllGlobals());

it("resolves accepted fuel groups and matches a profile by its compendium item", async () => {
  const settings = new Map();
  const api = {
    content: { validate: vi.fn(() => []), identifierOf: item => ({ id: item.system.identifier }) },
    lights: { native: { profile: () => null, read: vi.fn() } }
  };
  vi.stubGlobal("game", { user: { isGM: true }, i18n: { localize: key => key },
    modules: new Map([["dnd5e-combat", { api }]]),
    settings: { register: (_module, key, cfg) => settings.set(key, cfg.default),
      get: (_module, key) => settings.get(key), set: async (_module, key, value) => settings.set(key, value) }
  });
  vi.stubGlobal("foundry", { utils: { deepClone: structuredClone } });
  vi.stubGlobal("Hooks", { on: vi.fn() });
  registerLightProfiles();
  const registerProvider = vi.fn();
  Hooks.on.mock.calls[0][1]({ native: api.lights.native, registerProvider });
  const provider = registerProvider.mock.calls[0][0];
  const oil = { documentName: "Item", uuid: "Compendium.world.fuel.Item.oil", name: "Oil",
    system: { identifier: "custom-oil" }, img: "oil.webp" };
  const lamp = { documentName: "Item", uuid: "Compendium.world.gear.Item.lamp", name: "Lamp",
    system: { identifier: "custom-lamp" }, img: "lamp.webp" };
  await carriedLightsApi.setFuelGroup("long-burn", { name: "Long burn", minutes: 480,
    items: [carriedLightsApi.itemReference(oil)] });
  const appearance = { bright: { color: "#ffff00", alpha: 0.8 }, dim: { color: "#ff8800", alpha: 0.2 } };
  await carriedLightsApi.setProfile("custom-lamp", { units: "ft", bright: 20, dim: 40, appearance,
    item: carriedLightsApi.itemReference(lamp), fuelGroups: ["oil", "long-burn"] });
  const carried = { system: { identifier: "renamed-lamp" }, _stats: { compendiumSource: lamp.uuid } };
  provider.read(carried);
  expect(api.lights.native.read).toHaveBeenLastCalledWith(carried, expect.objectContaining({
    appearance, fuel: "oil",
    fuels: [
      expect.objectContaining({ identifier: "oil", seconds: 21600 }),
      { identifier: "custom-oil", uuid: oil.uuid, seconds: 28800 }
    ]
  }));
  expect(api.content.validate).toHaveBeenCalledWith({ carriedLight: { units: "ft", bright: 20, dim: 40 } });
});
