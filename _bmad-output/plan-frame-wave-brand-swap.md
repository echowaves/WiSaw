---
title: 'Swap WiSaw branding to the flat frame+wave mark'
type: feature
ticket: ''
created: '2026-12-15'
status: built
baseline_revision: '70388eff9800d9d7f4735720365694f23d8a3828'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context: ['_bmad-output/plan-camera-pin-logo-icon-swap.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Every brand surface still ships the glossy camera-pin tile (master `assets/brand/wisaw-logo.png`, from the 2026-11-04 swap). The user approved a new flat mark as WiSaw's icon and logo and asked for it to be promoted to production surfaces: open viewfinder corner brackets with a single wave stroke inside, coral `#EA5E3D` on navy `#0B1E33`. (Renegotiated in conversation 2026-12-15: a first draft — rounded photo frame plus wave stroke — was promoted, then rejected by the user as too simplistic; from the v2 contact sheet the user chose the viewfinder direction.)

**Approach:** Overwrite the master `assets/brand/wisaw-logo.png` in place with artwork rendered from the vector source `assets/brand/wisaw-mark.svg` under the same 1254×1254 opaque contract (so config keys and imports keep working), move `BRAND_FIELD` in `app.config.js` from `#01122D` to the new flat field navy `#0B1E33` (value only — keys and paths untouched), re-run `assets/brand/build-brand-assets.sh` unchanged, and add the approved horizontal lockup as unreferenced brand artwork.

Success signal: all five derived assets render the frame+wave mark with no colour seam over light, dark, or navy fields, and `expo config` still resolves every branding key.

Decisions settled autonomously (mirroring the 2026-11-04 delegation precedent): `BRAND_FIELD` moves to `#0B1E33` because the new field is flat and keeping `#01122D` would show a visible step against the emblem and splash field; the lockup PNGs are marketing artwork never referenced by app code, like the master; the generator's feather-mask recipe stays as-is because the new tile is likewise a square field whose corners the mask feathers.

</frozen-after-approval>

## Implementation Notes

Oneshot: one master swap rendered from an existing vector source, one config value, one generator re-run, two lockup PNGs — no logic change, mechanical. Risk medium because wrong formats fail store builds and every user sees these pixels (same rationale as the 2026-11-04 swap).

- Design iterated twice per user feedback. v1 (frame+wave, `concept-preview.png`) was promoted to master but the user judged it too simplistic / not original. v2 drafts (wavy square, threading wave, viewfinder+wave, wave-W, `concept-preview-2.png`) were drafted and shown; user chose viewfinder+wave. The refined mark (symmetric wave, softer bracket corners) is now master `assets/brand/wisaw-mark.svg`; draft concept SVGs deleted, both preview sheets kept as the design record.
- Pitfall: an ImageMagick SVG raster at `-density N` comes out ~10x the expected pixel size; a master render without an explicit `-resize` composites the centre of an oversized raster (produced a zoomed stripe, caught by visual QC). Fixed with `-resize 1250x1250`; every render in this plan pairs `-density` with `-resize`.
- Lockups rebuilt from the refined mark: `wisaw-lockup.png` (white field, navy wordmark) and `wisaw-lockup-dark.png` (navy field, white wordmark); unreferenced by app code, like the master.
- `npm run lint` per-changed-file (`ts-standard app.config.js`) reports one comma-dangle at app.config.js:53, verified present at baseline HEAD too — pre-existing, not introduced.
- Review patches: favicon colour type pinned with `-define png:color-type=6` (IHDR byte 06 verified); `adaptive-icon.png` is now a padded foreground — mark tile shrunk to 660px centred on flat BRAND_FIELD instead of a copy of the icon — putting outermost content at r = 0.305, inside the safe zone, and resolving the deferred safe-zone item whose precondition (flat field, no baked-in tile) the new artwork finally satisfies; `concept-sizes.png` kept as the v1 size-legibility record.

## Plan Change Log

- Post-planning (design): the frozen intent's first draft (frame+wave) was promoted to master, then rejected by the user in conversation as too simplistic and not original; four v2 drafts were shown and the user chose viewfinder+wave. The frozen block was renegotiated in place per that human decision, and the refined mark became master `assets/brand/wisaw-mark.svg`. Known-bad state avoided: shipping artwork the user rejected while the plan still described it as approved.
- Post-planning (implementation): favicon verification reworded after review — the file contract is TrueColorAlpha at IHDR (`xxd` byte 06); `identify %[type]` and a 48px centre pixel are unreliable signals for flat artwork (load-time palette collapse; edge antialiasing). Adaptive foreground padded to the safe zone per the same review; generator changed accordingly. KEEP: full-bleed opaque icon.png and the feathered-emblem recipe for mark/splash.

## Review Triage Log

- quick lens: 0 high / 1 medium / 4 low; 1 finding false as stated.
  - **favicon colour type — false as stated, wording patched:** IHDR colour-type byte is 06 (TrueColorAlpha) on disk; the reported 2-unit centre delta is ~1% field antialiasing at the 48px stroke edge, not quantisation, and `identify %[type]` collapses ≤256-colour flat art to PaletteAlpha on load. Real residue was the plan AC text → reworded to the IHDR check; `-define png:color-type=6` kept in the generator because it is what pins the file type.
  - **adaptive safe zone — medium → patched:** new mark's bracket corners sat at r ≈ 0.47, worse than the deferred entry's 0.39 and outside the 0.305 safe zone. The entry's clean-fix precondition (flat field, no baked-in tile) now holds, so the generator writes a padded adaptive foreground (r = 0.305 measured); deferred entry closed with a resolution note.
  - **frozen intent describes rejected v1 — low → patched:** frozen block renegotiated in place after the user's in-conversation design choice; Plan Change Log entry added.
  - **stale cyan-mark deferred entry — low → patched:** obsoleted by the 2026-11-04 swap, before this change; resolution note added (current mark is coral = `MAIN_COLOR`).
  - **concept-sizes.png undocumented — low → patched:** recorded in Implementation Notes as the v1 size-legibility record.

## Verification

**Commands:**
- `magick identify assets/icon.png assets/adaptive-icon.png assets/favicon.png assets/brand/wisaw-mark.png assets/splash.png` -- expected: icon/adaptive-icon 1024² opaque TrueColor; favicon 48², mark 256², splash 1242×2436 with corner alpha 0. Check the favicon file contract with `xxd -s 25 -l 1 -p assets/favicon.png` = `06` (TrueColorAlpha): IM's `identify %[type]` collapses ≤256-colour flat art to a PaletteAlpha representation on load even when the file is truecolor, and a 48px centre sample lands on a stroke edge (≈1% field mix), so neither signal proves quantisation.
- `HOME="$TMPDIR/fakehome" CI=1 npx expo config --type prebuild` -- exit 0, every branding key resolves to an existing file
- `npm run lint` -- no new findings against the ~600-finding baseline
- `git status --short` -- only brand assets, `app.config.js`, and this plan

**Manual checks:**
- Composite mark and splash emblem over `#F5F5F5`, `#0D1117`, and `#0B1E33`: soft halo only, no box seam or colour step
- Adaptive foreground keeps outermost content inside Google's 66dp-of-108dp safe zone: trim bbox 442² at +291+291 → corner r = 0.305 of canvas. Circular launcher mask over icon.png clips nothing (frame corner distance ≈ 0.47 < 0.5)