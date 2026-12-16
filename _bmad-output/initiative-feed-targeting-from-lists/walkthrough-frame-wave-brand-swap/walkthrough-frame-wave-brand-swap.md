# Walkthrough: WiSaw brand swap — viewfinder + wave mark

Target: commit `aef0890d` on `feat/frame-wave-brand-swap` (diff vs `main`)
Review: wrapped up by user at block 1 (blocks 2-5 unvisited)

## Block 1 — Intent — [ ] in progress

Source: the Intent section of `_bmad-output/plan-frame-wave-brand-swap.md` (frozen block), pasted verbatim; it was renegotiated in-conversation when the user rejected the frame+wave draft and chose the viewfinder direction.

> **Problem:** Every brand surface still ships the glossy camera-pin tile (master `assets/brand/wisaw-logo.png`, from the 2026-11-04 swap). The user approved a new flat mark as WiSaw's icon and logo and asked for it to be promoted to production surfaces: open viewfinder corner brackets with a single wave stroke inside, coral `#EA5E3D` on navy `#0B1E33`. (Renegotiated in conversation 2026-12-15: a first draft — rounded photo frame plus wave stroke — was promoted, then rejected by the user as too simplistic; from the v2 contact sheet the user chose the viewfinder direction.)
>
> **Approach:** Overwrite the master `assets/brand/wisaw-logo.png` in place with artwork rendered from the vector source `assets/brand/wisaw-mark.svg` under the same 1254×1254 opaque contract (so config keys and imports keep working), move `BRAND_FIELD` in `app.config.js` from `#01122D` to the new flat field navy `#0B1E33` (value only — keys and paths untouched), re-run `assets/brand/build-brand-assets.sh` unchanged, and add the approved horizontal lockup as unreferenced brand artwork.

Note: "unchanged" refers to the generator as planned; the review retuned two of its lines (padded adaptive foreground, favicon colour type) — recorded in the plan's Plan Change Log and covered in block 3.

## Block 2 — Broad strokes — [ ] unvisited

- [wisaw-mark.svg](../../../assets/brand/wisaw-mark.svg) — the master vector: four corner brackets + one wave stroke; every shipped PNG derives from it.
- [build-brand-assets.sh](../../../assets/brand/build-brand-assets.sh) — the generator: master → feathered emblem → icon, adaptive foreground, favicon, in-app mark, splash; retuned twice during review.
- [wisaw-logo.png](../../../assets/brand/wisaw-logo.png) — the 1254² opaque master raster, overwritten in place so no config key or import moves.
- [app.config.js:5](../../../app.config.js) — `BRAND_FIELD` navy moved to `#0B1E33`; the splash and adaptive backgrounds sit on it.
- [plan-frame-wave-brand-swap.md](../../../_bmad-output/plan-frame-wave-brand-swap.md) — the plan record: intent, Plan Change Log (design pivot, generator retune), Review Triage Log.

## Block 3 — Slice: the pixel pipeline — [ ] unvisited

Mechanism: one SVG is the single source; the generator owns every output contract (opaque 1024² icon, alpha-feathered emblem, transparent splash canvas). Worked example: the adaptive foreground line — a 660px master tile centred on flat `BRAND_FIELD` instead of a copy of the icon, keeping bracket corners at r = 0.305 inside Android's safe zone with no seam because the flat field equals `backgroundColor`. Same treatment: full-bleed icon resize, favicon `-define png:color-type=6`, emblem mask recipe (untouched), splash composite.

## Block 4 — Slice: field alignment — [ ] unvisited

Mechanism: the feathered emblem and splash only blend invisibly when the artwork's field navy equals the config field navy; a one-step mismatch shows as a visible edge at the feather. Places: `app.config.js:5` (`BRAND_FIELD`), its uses at :133 (adaptive background) and :281 (splash background); master field sampled `#0B1E33` at corners and edges.

## Block 5 — Periphery — [ ] unvisited

- [wisaw-lockup.png](../../../assets/brand/wisaw-lockup.png) / [wisaw-lockup-dark.png](../../../assets/brand/wisaw-lockup-dark.png) — horizontal lockups, unreferenced marketing artwork like the master.
- [concept-preview.png](../../../assets/brand/concept-preview.png), [concept-preview-2.png](../../../assets/brand/concept-preview-2.png), [concept-sizes.png](../../../assets/brand/concept-sizes.png) — design-decision records (v1 and v2 contact sheets, size legibility).
- [deferred-work.md](../../../_bmad-output/deferred-work.md) — two entries closed with resolution notes (adaptive safe zone; stale cyan-mark palette item).
