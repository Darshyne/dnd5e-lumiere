import { afterEach, expect, it, vi } from "vitest";
import { prepareLightAppearance, registerLightAppearance } from "../module/scripts/canvas/light-appearance.mjs";

afterEach(() => vi.unstubAllGlobals());

it("keeps the native animation and applies separate bright and dim coloration uniforms", () => {
  class AdaptiveColorationShader {
    static get defaultUniforms() { return { ratio: 0.5 }; }
    static _fragmentShaderCompatibility() { return null; }
    static _createFragmentShader() { return "void main() { finalColor = color * colorationAlpha; }"; }
  }
  class PointLightSource {
    _updateColorationUniforms() {}
  }
  const style = { bright: { color: "#ffff00", alpha: 0.8 }, dim: { color: "#ff0000", alpha: 0.2 } };
  vi.stubGlobal("foundry", { canvas: { sources: { PointLightSource }, rendering: { shaders: { AdaptiveColorationShader } } } });
  vi.stubGlobal("game", { modules: new Map() });
  const animate = vi.fn();
  vi.stubGlobal("CONFIG", { Canvas: { lightAnimations: { torch: { animation: animate } } } });
  const token = { document: { getFlag: () => ({ profile: { appearance: style } }) } };
  const data = { animation: { type: "torch" } };
  registerLightAppearance();
  prepareLightAppearance(token, data);
  const variant = CONFIG.Canvas.lightAnimations[data.animation.type];
  expect(variant.animation).toBe(animate);
  expect(Object.keys(CONFIG.Canvas.lightAnimations)).toEqual(["torch"]);
  const Shader = variant.colorationShader;
  expect(Shader._createFragmentShader()).toContain("finalColor = dasTint.rgb * dasTint.a");
  const uniforms = Shader.defaultUniforms;
  const source = Object.assign(new PointLightSource(), {
    object: token, data: { coloration: 1 }, layers: { coloration: { shader: { uniforms } } }
  });
  source._updateColorationUniforms();
  expect(uniforms.dasBrightTint).toEqual([1, 1, 0, 1.6]);
  expect(uniforms.dasDimTint).toEqual([1, 0, 0, 0.4]);
});
