import { describe, expect, it } from "vitest";
import { FALLEN_MODES, castsNoShadow, isFallen } from "../module/scripts/core/shadowless.mjs";

const npc = type => ({ actor: { system: { details: { type } } } });

describe("castsNoShadow", () => {
  it("un objet du moteur n'a pas d'ombre", () => {
    // The caller reads the engine flag (adapter/engine.mjs, isEngineObject) and passes the answer.
    expect(castsNoShadow({ flags: {} }, true)).toBe(true);
    expect(castsNoShadow(npc({ value: "humanoid" }), true)).toBe(true);
  });

  it("un piège du DMG (type personnalisé « Trap ») n'a pas d'ombre", () => {
    expect(castsNoShadow(npc({ value: "custom", custom: "Trap" }))).toBe(true);
    expect(castsNoShadow(npc({ value: "custom", custom: " piège " }))).toBe(true);
  });

  it("un trésor (acteur Groupe sans type) n'a pas d'ombre, un groupe de personnages ou une rencontre si", () => {
    const group = value => ({ actor: { type: "group", system: { type: { value } } } });
    expect(castsNoShadow(group(""))).toBe(true);
    expect(castsNoShadow(group(undefined))).toBe(true);
    expect(castsNoShadow(group("party"))).toBe(false);
    expect(castsNoShadow(group("encounter"))).toBe(false);
  });

  it("une créature ordinaire garde son ombre", () => {
    expect(castsNoShadow(npc({ value: "humanoid" }))).toBe(false);
    expect(castsNoShadow(npc({ value: "custom", custom: "Trapper" }))).toBe(false);
    expect(castsNoShadow({ flags: {} })).toBe(false);
    expect(castsNoShadow(null)).toBe(false);
  });
});

describe("isFallen", () => {
  const st = (...ids) => new Set(ids);

  it("a dead or defeated creature lies on the ground in both active modes", () => {
    for ( const mode of [FALLEN_MODES.down, FALLEN_MODES.defeated] ) {
      expect(isFallen({ statuses: st("dead") }, mode)).toBe(true);
      expect(isFallen({ statuses: st(), defeated: true }, mode)).toBe(true);
      expect(isFallen({ statuses: st("ko"), deadStatus: "ko" }, mode)).toBe(true);
    }
  });

  it("prone and unconscious count only in the default mode", () => {
    expect(isFallen({ statuses: st("prone") })).toBe(true);
    expect(isFallen({ statuses: ["unconscious", "incapacitated"] }, FALLEN_MODES.down)).toBe(true);
    expect(isFallen({ statuses: st("prone") }, FALLEN_MODES.defeated)).toBe(false);
    expect(isFallen({ statuses: st("unconscious") }, FALLEN_MODES.defeated)).toBe(false);
  });

  it("\"keep\" never hides a shadow", () => {
    expect(isFallen({ statuses: st("dead", "prone"), defeated: true }, FALLEN_MODES.keep)).toBe(false);
  });

  it("a standing creature keeps its shadow", () => {
    expect(isFallen({ statuses: st("poisoned", "grappled", "incapacitated") })).toBe(false);
    expect(isFallen({})).toBe(false);
    expect(isFallen()).toBe(false);
  });
});
