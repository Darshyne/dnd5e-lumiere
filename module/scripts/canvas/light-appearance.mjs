import { MODULE_ID } from "../settings.mjs";
import { groundAppearance } from "./ground-lights.mjs";

const appearances = new WeakMap();
const variants = new Map();

function twoZoneShader(Parent) {
  return class extends Parent {
    static get defaultUniforms() {
      return { ...super.defaultUniforms, dasBrightTint: [1, 1, 1, 1], dasDimTint: [1, 1, 1, 1] };
    }

    static _fragmentShaderCompatibility() { return null; }

    static _createFragmentShader(options) {
      const source = Parent._fragmentShaderCompatibility?.(options) ?? Parent._createFragmentShader(options);
      const main = /void\s+main\s*\(\s*(?:void\s*)?\)\s*\{/;
      const body = main.exec(source);
      if ( !body ) return source;
      const first = body.index + body[0].length;
      const fragmentBody = source.slice(first);
      // Some effects define their own local color rather than using the Foundry tint.
      if ( /\b(?:vec3\s+color|float\s+colorationAlpha)\b/.test(fragmentBody) ) {
        return twoZoneShader(foundry.canvas.rendering.shaders.AdaptiveColorationShader)._createFragmentShader(options);
      }
      return source.slice(0, body.index) + `
        uniform vec4 dasBrightTint;
        uniform vec4 dasDimTint;
        ${body[0]}
          float dasDistance = length(vUvs * 2.0 - 1.0);
          float dasOuter = ratio <= 0.0 ? 1.0 : smoothstep(ratio - 0.015, ratio + 0.015, dasDistance);
          vec4 dasTint = mix(dasBrightTint, dasDimTint, dasOuter);
      ` + fragmentBody.replace(/\b(colorationAlpha|color)\b/g, match =>
        match === "color" ? "dasTint.rgb" : "dasTint.a");
    }
  };
}

function variant(type) {
  if ( variants.has(type) ) return variants.get(type);
  const animations = CONFIG.Canvas.lightAnimations;
  const animation = animations[type] ?? {};
  const Parent = animation.colorationShader ?? foundry.canvas.rendering.shaders.AdaptiveColorationShader;
  const name = `${MODULE_ID}.two-zone.${type}`;
  // The runtime variants retain native animations without adding entries to Foundry's animation picker.
  Object.defineProperty(animations, name, { value: { ...animation, colorationShader: twoZoneShader(Parent) } });
  variants.set(type, name);
  return name;
}

export function prepareLightAppearance(token, data) {
  const api = game.modules.get("dnd5e-combat")?.api?.lights?.native;
  const style = groundAppearance(token.document) ?? api?.appearance?.(token.document.actor);
  if ( !style || data.disabled ) {
    appearances.delete(token);
    return;
  }
  appearances.set(token, style);
  data.color = style.bright.color;
  data.animation = { ...data.animation, type: variant(data.animation?.type ?? "") };
  const layer = token.light?.layers?.coloration;
  if ( layer ) layer.reset = true;
}

export function registerLightAppearance() {
  const prototype = foundry.canvas?.sources?.PointLightSource?.prototype;
  if ( !prototype ) return;
  const update = prototype._updateColorationUniforms;
  prototype._updateColorationUniforms = function (...args) {
    update.apply(this, args);
    const style = appearances.get(this.object);
    const uniforms = this.layers.coloration.shader?.uniforms;
    if ( !style || !uniforms?.dasBrightTint ) return;
    const strength = alpha => this.data.coloration === 0 ? alpha ** 2
      : [4, 5, 6, 9].includes(this.data.coloration) ? alpha : alpha * 2;
    for ( const [key, name] of [["bright", "dasBrightTint"], ["dim", "dasDimTint"]] ) {
      const { color, alpha } = style[key];
      const tint = uniforms[name];
      for ( let index = 0; index < 3; index++ ) tint[index] = Number.parseInt(color.slice(1 + index * 2, 3 + index * 2), 16) / 255;
      tint[3] = strength(alpha);
    }
  };
}
