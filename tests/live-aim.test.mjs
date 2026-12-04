import { afterEach, describe, expect, it, vi } from "vitest";
import { beginGroundAim, registerCarriedVisuals } from "../module/scripts/canvas/carried-lights.mjs";

afterEach(() => vi.unstubAllGlobals());

describe("visée locale d'une lanterne", () => {
  it("recalcule le faisceau et la perception pendant Alt, puis écrit seulement au relâchement", async () => {
    class Token {
      _getLightSourceData() { return { angle: 53, rotation: 0 }; }
      initializeLightSource() { this.source = this._getLightSourceData(); }
    }
    let stored = 0;
    const token = Object.assign(new Token(), {
      isOwner: true, controlled: true,
      document: {
        actor: { items: [{}] }, light: { angle: 53, bright: 18, dim: 36 },
        getLightOrigin: () => ({ x: 0, y: 0 }),
        getFlag: (_namespace, key) => key === "lightDirection" ? stored : undefined,
        setFlag: vi.fn(async (_namespace, _key, direction) => { stored = direction; })
      }
    });
    const listeners = {};
    let frame;
    let binding;
    vi.stubGlobal("CONFIG", { Token: { objectClass: Token } });
    vi.stubGlobal("CONST", { KEYBINDING_PRECEDENCE: { PRIORITY: 0 } });
    vi.stubGlobal("game", { user: { isGM: false }, settings: { get: () => true },
      keybindings: { register: (_id, _action, options) => { binding = options; } },
      i18n: { localize: key => key },
      modules: new Map([["dnd5e-combat", { api: { lights: { provider: () => "dnd5e-lumiere", item: () => ({ lit: true }) } } }]])
    });
    vi.stubGlobal("canvas", { ready: true, tokens: { controlled: [token] }, perception: { update: vi.fn() },
      canvasCoordinatesFromClient: point => point });
    vi.stubGlobal("Hooks", { on: vi.fn() });
    vi.stubGlobal("ui", { notifications: { info: vi.fn() } });
    vi.stubGlobal("foundry", { utils: { debounce: callback => callback } });
    vi.stubGlobal("window", { addEventListener: (name, callback) => { listeners[name] = callback; } });
    vi.stubGlobal("requestAnimationFrame", callback => { frame = callback; return 1; });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    registerCarriedVisuals();

    binding.onDown();
    listeners.pointermove({ clientX: 100, clientY: 0, buttons: 0 });
    frame();
    expect(token.source.rotation).toBe(270);
    expect(canvas.perception.update).toHaveBeenCalledWith({ refreshLighting: true, refreshVision: true });
    expect(token.document.setFlag).not.toHaveBeenCalled();

    listeners.keydown({ key: "Escape", stopImmediatePropagation() {}, preventDefault() {} });
    expect(token.source.rotation).toBe(0);
    expect(token.document.setFlag).not.toHaveBeenCalled();

    binding.onDown();
    listeners.pointermove({ clientX: 0, clientY: -100, buttons: 0 });
    frame();
    binding.onUp();
    await Promise.resolve();
    expect(token.document.setFlag).toHaveBeenCalledExactlyOnceWith("dnd5e-lumiere", "lightDirection", 180);
    expect(token._getLightSourceData().rotation).toBe(180);

    const commit = vi.fn();
    beginGroundAim({ object: token }, commit);
    listeners.pointermove({ clientX: 100, clientY: 0, buttons: 0 });
    frame();
    expect(token.source.rotation).toBe(270);
    expect(commit).not.toHaveBeenCalled();
    const [, confirm] = Hooks.on.mock.calls.find(([hook]) => hook === "dnd5e-combat.claimClick");
    expect(confirm({ clientX: 100, clientY: 0, buttons: 1, stopImmediatePropagation() {}, preventDefault() {} })).toBe(false);
    expect(commit).toHaveBeenCalledExactlyOnceWith(270);
  });
});
