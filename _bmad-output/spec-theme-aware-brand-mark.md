---
title: 'Theme-aware WiSaw mark in the drawer and Terms hero'
source: 'User report 2026-12-31: "the hamburger slider menu shows only the logo on the dark background, it should adjust based on the light/dark theme"; treatment and scope settled in-conversation (tile on light, bare mark on dark; drawer + Terms hero).'
references:
  - _bmad-output/plan-frame-wave-brand-swap.md
  - _bmad-output/plan-camera-pin-logo-icon-swap.md
---

## Intent & Invariants

The in-app logo mark — the drawer footer badge and the Terms of Use hero — ships one fixed
artwork (`assets/brand/wisaw-mark.png`, a navy `#0B1E33` tile with coral `#EA5E3D` strokes) and
never consults the theme. On dark backgrounds the navy tile has almost no contrast against the
drawer's `#121212`/`#1F1F1F` surfaces, so the badge silhouette disappears and the mark reads as
loose strokes; on light backgrounds the same tile reads as a heavy dark patch. The mark shall
follow the app theme: the existing navy-tile badge on light, and the bare coral mark (same stroke
geometry, transparent field) on dark.

1. **INV-1**: WHEN the app theme is light THEN the drawer footer and the Terms hero shall render
   the navy-tile badge (`assets/brand/wisaw-mark.png`), unchanged pixel-for-pixel.
2. **INV-2**: WHEN the app theme is dark THEN the drawer footer and the Terms hero shall render
   the bare coral mark on a transparent field (`assets/brand/wisaw-mark-dark.png`).
3. **INV-3**: The dark variant shall be derived from the vector master
   `assets/brand/wisaw-mark.svg` by `assets/brand/build-brand-assets.sh` under the same 256×256
   contract as the badge; no artwork is hand-edited and the generator stays the single source.
4. **INV-4**: Switching theme at runtime (Light / Dark / Auto buttons in the drawer, or a system
   appearance change) shall swap the rendered mark immediately, without an app relaunch.
5. **Out of scope**: app icon, adaptive icon, splash, favicon, lockups, `app.config.js` branding
   keys, theme token tables, and any surface other than the two mark call sites.
6. **Must not change**: the pixels, filename and import path of `wisaw-mark.png`; the rendered
   box sizes (56×56 in the drawer; `heroLogo` box in Terms); the `accessibilityLabel`
   ("WiSaw logo") on both `<Image>` nodes.

## Requirements

1. **REQ-01**: WHEN `assets/brand/build-brand-assets.sh` runs THEN it shall also write
   `assets/brand/wisaw-mark-dark.png`: 256×256, TrueColorAlpha, corner alpha 0, coral `#EA5E3D`
   strokes on a fully transparent field, no navy pixels.
2. **REQ-02**: WHEN the drawer footer renders its logo THEN it shall pick the mark source from the
   `isDarkMode` atom — light: `wisaw-mark.png`, dark: `wisaw-mark-dark.png`.
3. **REQ-03**: WHEN the Terms of Use hero renders its logo THEN it shall apply the same
   theme-driven source selection.
4. **REQ-04**: WHILE the theme mode changes at runtime (including Auto resolving to either mode)
   THEN both surfaces shall re-render with the mark matching the resolved mode.
5. **REQ-05**: WHEN either surface renders the dark variant THEN it shall keep the same rendered
   box size and accessibility label as the light variant.

| Input state | Drawer footer mark | Terms hero mark |
| --- | --- | --- |
| `isDarkMode === false` (Light) | navy-tile badge | navy-tile badge |
| `isDarkMode === true` (Dark, or Auto resolved dark) | bare coral mark, transparent | bare coral mark, transparent |

No failure mode applies to the selection itself: both assets are bundled at build time, so a
missing file fails the bundle, not the running app, and the selection is a pure read of an
always-defined atom. Known boundary (pre-existing and app-wide, not introduced by this change):
`isDarkMode` hydrates asynchronously from storage after launch, so on cold start a dark-mode user
may briefly paint the light badge until the atom settles; runtime and system-appearance swaps stay
reactive (REQ-04).

## Verification

- **REQ-01**: run `bash assets/brand/build-brand-assets.sh`; then check the dark mark's file
  contract with `xxd -s 25 -l 1 -p assets/brand/wisaw-mark-dark.png` = `06` (TrueColorAlpha at
  IHDR — the check `plan-frame-wave-brand-swap.md` documents, because
  `magick identify %[type]` collapses flat ≤256-colour art to PaletteAlpha on load even when the
  file is truecolor) plus pixel probes — corner `srgba(0,0,0,0)`, wave centre
  `srgba(234,94,61,1)`, and zero exact-navy pixels. Also confirm `wisaw-mark.png` is byte-identical
  to `HEAD` (`git diff --stat` must not list it).
- **INV-3**: `git diff` on the generator shows only the added dark-mark block plus its header
  comment line; re-running the generator twice yields a **pixel-identical** dark mark
  (`magick compare -metric AE` = 0). Byte-identity is not achievable and not claimed: ImageMagick
  embeds `tIME`/`date:create` run-timestamp chunks in every derived asset (pre-existing behaviour
  for all of them, baseline included).
- **REQ-02/03/04/05** (live runtime): boot the app (`npm run start:ios`), open the hamburger
  drawer in Light, toggle to Dark and back (and to Auto), confirming the footer badge swaps and
  resizes not at all; open Terms of Use in both modes. Where no simulator is available in the
  build environment, the swap is proven by code inspection of the two call sites plus a
  composited preview of each variant over `#f8f9fa` and `#121212`; the live toggle check is then
  recorded as a pending manual check.
- **Lint**: `HOME="$TMPDIR" npx ts-standard` on the two changed source files, compared against
  the known baseline (no new findings).
- **Not applicable**: `npm run audit:theme` (no theme token or text-colour change); jest (the repo
  has no jest config and no component-test seam for image selection; adding one is out of scope
  for this change — recorded as a ruling in the result/plan record).