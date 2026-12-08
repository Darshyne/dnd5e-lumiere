# DAS · Shadows & Ambience (`dnd5e-lumiere`)

[![Tests](https://github.com/Darshyne/dnd5e-lumiere/actions/workflows/tests.yml/badge.svg)](https://github.com/Darshyne/dnd5e-lumiere/actions/workflows/tests.yml)

**[Website](https://darshyne.github.io)** · **[Discord](https://discord.gg/PDSq8dYdTP)** (questions, bugs, ideas)

> **Beta.** Darshyne's Automation Suite is still in beta: not every spell and feature is covered yet, and things may change
> between versions. If something doesn't behave as it should, tell us on [Discord](https://discord.gg/PDSq8dYdTP) or
> [open an issue](https://github.com/Darshyne/dnd5e-lumiere/issues).

Part of **Darshyne's Automation Suite (DAS)**. Token visual effects for **Foundry VTT V14** and **dnd5e 6.x**:

- a contact shadow under every token;
- up to two elliptical shadows cast by the scene's lights and by the sun;
- bobbing for flying creatures;
- elevation perspective, specific to each viewer (lower = smaller, higher = larger and semi-transparent);
- blur beyond darkvision range;
- a view from the **Ethereal Plane**: when a token you look from is Ethereal, the Material Plane turns blurred, grey and
  misty, and Ethereal creatures stand out, sharp, with a faint bluish halo;
- custom **scene transitions** (watercolour ink…), a world-wide transition for every scene, and import / export of
  transition presets as JSON;
- **carried sounds**: an ambient sound carried by a creature or an area, with an idle sound and a combat sound.
- **facing**: side-view tokens flip left or right according to their movement.

**Purely visual and local**: nothing is ever written to a token or actor during play, each client computes its own
rendering (the only writes are the GM's settings, such as a token's carried sound).
There are no vision or light rules here: those belong to the
[`dnd5e-combat`](https://github.com/Darshyne/dnd5e-combat) engine (DAS · Core), which is **required** (0.241.0 or
later): its settings window holds this module's settings, sorted by category, and "is it daylight" is read from its API.
Incompatible with Token Elevation Shadows,
Sprite Shadows and Flying Tokens; compatible with Token Magic FX.

## Carried sounds

A creature can carry an ambient sound, a growl, a buzz or a chant: in the token configuration (or the prototype token,
so every token placed afterwards has it), tab *Appearance*, block **Carried sound (DAS)**. An area carries one with the
region behavior **Ambient sound (DAS)**: full volume inside, fading beyond its edge.

- Two sounds: **idle**, and **combat**, played instead while the creature is in a started combat (for an area, while a
  combat is started on its scene). Without a combat sound, the idle sound goes on.
- Each player hears it from their own token, like Foundry's ambient sounds, on the **Ambience** volume channel. Behind
  a wall the sound is muffled, or cut off if *Stopped by walls* is ticked.
- A creature falls silent while hidden by the GM, dead, hidden by Stealth (DAS · Core), or on the Ethereal Plane
  (unless you listen from the Ethereal Plane too).
- Several creatures with the same sound file play it once, at the volume of the nearest one.
- After installing or updating to this version, **relaunch the world** once: Foundry only registers a new region
  behavior then.

## Facing

For side-view token art (portraits, standees): a token moving left faces left, a token moving right faces right. Turn it
on for every token with the world setting **Flip tokens according to their movement** (off by default), or per token in
its configuration (or the prototype token), tab *Appearance*, block **Facing (DAS)**: *follow the world setting*,
*always* or *never*, and which way the art faces (right by default; the token's own horizontal mirror is taken into
account).

- Only the horizontal part of a move counts: a step straight up or down keeps the current facing. The token turns at
  the start of a step and at each bend of a path, with a short animated half-turn.
- A teleport (Misty Step) faces the direction of travel; a forced move (shove) keeps the facing.
- A flipping token keeps its art upright, like Foundry's *Lock artwork rotation*; its saved rotation still drives
  vision. A ceiling walker (DAS · Core) is upside down and still faces its way.
- Nothing is written: after a reload, a token shows its art as drawn until its next step.

## Scene transitions

The module adds its transitions to Foundry V14's own list (*Scene configuration* → *Transition Animation*, the
*Teleport Token* region behavior, `canvas.transition.run`), prefixed « DAS · »: **Ink (watercolour)**, **Ink (wash
reveal)** and **Blood ink**.

*Configure Settings* → *Shadows & Ambience* → **Transitions** (GM only) opens a window to:

- pick a **world transition**, played when entering any scene that has none of its own (optionally replacing the
  scenes' own transitions, or only when a scene is activated);
- **preview** any transition on the current scene;
- **export** a transition as JSON, and **import** a JSON file of transitions into the world.

A transition file only holds the parameters of one of the module's built-in effects — never code:

```json
{
  "format": "das-transitions",
  "version": 1,
  "transitions": [
    {
      "id": "greenInk",
      "label": { "en": "Green ink", "fr": "Encre verte" },
      "base": "ink",
      "duration": 4000,
      "params": { "ink": "#0b3a12", "reveal": "wash", "grain": 0.4 }
    }
  ]
}
```

`base: "ink"` parameters: `hold` (% of the duration on full ink, 0–60), `drops` (1–6), `stagger` (0–1), `warp` (0–3),
`lobeScale` (0.5–10), `lobeAmt` (0–2), `tendrils` (0–2), `density` (0–1.5), `rim` (0–1), `rimWidth` (0.005–0.5),
`soft` (0.001–0.2), `grain` (0–1), `ink` (`#rrggbb`), `reveal` (`holes` or `wash`), `holes` (1–6). Missing parameters
take their default; out-of-range values are clamped. Importing an `id` that already exists replaces it. Macro API:
`game.modules.get("dnd5e-lumiere").api.transitions` (`list()`, `preview(id)`, `import(data)`, `open()`).

**Level change (alpha, off by default)**: the world setting *Level change transition* plays a depth effect when the
view moves to another level of the same scene — going up, the level left behind shrinks and fades away while the new
one settles from above the screen; going down, the reverse. Experimental.

## Reporting a bug

DAS · Core has a built-in bug report. Right after the problem, before reloading: *Game Settings* tab → **DAS Settings** →
*General* → **DAS bug report** → *Open the report* (or right-click a token → **Bug report…**). It gathers your Foundry,
dnd5e and DAS versions, your active modules, the errors DAS recorded (on the active GM, the players' too) and the engine's
latest actions. Player names become roles and the world name is hidden; nothing leaves your computer until you click.

Then [open a bug report](https://github.com/Darshyne/dnd5e-lumiere/issues/new?template=bug-report.yml): say what happens, what you
expected and how to make it happen again, and paste the report (**Copy** in its window). The window's **Open on GitHub**
button also opens a new issue with the report already in it. Never paste text from a book: this tracker is public.

Questions are welcome on [Discord](https://discord.gg/PDSq8dYdTP); a bug reported there is copied here, so GitHub stays the
one list to follow.

## Installation

In Foundry (or on The Forge), *Install Module* → paste the manifest URL:

```
https://github.com/Darshyne/dnd5e-lumiere/releases/latest/download/module.json
```

It requires **DAS · Core** (`dnd5e-combat`), which Foundry offers to install along with it.

From source: the Foundry module is the `module/` subfolder, to copy or link into `Data/modules/dnd5e-lumiere`.
Tests: `npm install && npm test`.

## Translations

The module ships in English, French, Brazilian Portuguese (pt-BR translation by Henrique, [@henriquebot](https://github.com/henriquebot)), Italian, and Simplified Chinese (cn). To add a language, copy `module/lang/en.json` to
`module/lang/<code>.json`, translate the values (keep the keys and the `{placeholders}` as they are), and add an
entry to `languages` in `module/module.json`. Any key missing from a translation falls back to English.

## License

Code under the MIT license (see `LICENSE`).

This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC,
available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0
International License, available at https://creativecommons.org/licenses/by/4.0/legalcode. This module is not
affiliated with, nor endorsed by, Wizards of the Coast.
