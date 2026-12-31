---
title: 'Theme-aware WiSaw mark in the drawer and Terms hero'
source: 'User report 2026-12-31: "the hamburger slider menu shows only the logo on the dark background, it should adjust based on the light/dark theme"; treatment and scope settled in-conversation (tile on light, bare mark on dark; drawer + Terms hero); renegotiated 2026-12-31 post-merge (PR #77): the bare transparent mark is the in-app mark in every mode and the conditional selection was removed.'
references:
  - _bmad-output/plan-frame-wave-brand-swap.md
  - _bmad-output/plan-camera-pin-logo-icon-swap.md
---

## Intent & Invariants

The in-app logo mark — the drawer footer and the Terms of Use hero — shall render the bare coral
mark on a transparent field (`assets/brand/wisaw-mark-transparent.png`) in every mode, per the
2026-12-31 renegotiation (human decision in chat). Superseded context: the original report was
that the mark "shows only the logo on the dark background" — the shipped navy-tile badge
(`assets/brand/wisaw-mark.png`, navy `#0B1E33` tile with coral `#EA5E3D` strokes) loses its
silhouette on dark drawer surfaces (`#121212`/`#1F1F1F`) while reading as a heavy dark patch on
light ones; a first fix made the treatment theme-conditional, and that conditional layer was
rejected as overdone because the transparent mark reads correctly on both surfaces.

1. **INV-1**: The drawer footer and the Terms hero shall render the bare coral mark on a
   transparent field (`assets/brand/wisaw-mark-transparent.png`) when the app theme is light.
2. **INV-2**: The same asset and treatment apply when the app theme is dark — the rendered mark
   does not vary by mode.
3. **INV-3**: The mark shall be derived from the vector master
   `assets/brand/wisaw-mark.svg` by `assets/brand/build-brand-assets.sh` under the same 256×256
   contract; no artwork is hand-edited and the generator stays the single source.
4. **INV-4**: Switching theme at runtime (Light / Dark / Auto buttons in the drawer, or a system
   appearance change) shall not alter the rendered mark — the mark no longer depends on the theme.
5. **Out of scope**: app icon, adaptive icon, splash, favicon, lockups, `app.config.js` branding
   keys, theme token tables, and any surface other than the two mark call sites.
6. **Must not change**: the pixels, filename and import path of `wisaw-mark.png` (the navy-tile
   badge remains kit artwork, no longer rendered in-app); the rendered box sizes (56×56 in the
   drawer; `heroLogo` box in Terms); the `accessibilityLabel` ("WiSaw logo") on both `<Image>`
   nodes. The transparent mark is named `wisaw-mark-transparent.png` — renamed from
   `wisaw-mark-dark.png` on 2026-12-31 by human instruction, because the old suffix described the
   superseded dark-only treatment.

## Requirements

1. **REQ-01**: WHEN `assets/brand/build-brand-assets.sh` runs THEN it shall also write
   `assets/brand/wisaw-mark-dark.png`: 256×256, TrueColorAlpha, corner alpha 0, coral `#EA5E3D`
   strokes on a fully transparent field, no navy pixels.
2. **REQ-02**: WHEN the drawer footer renders its logo THEN it shall render the bare coral mark
   asset unconditionally — no theme-dependent source selection.
3. **REQ-03**: WHEN the Terms of Use hero renders its logo THEN it shall render the same bare coral
   mark asset unconditionally.
4. **REQ-04**: WHILE the theme mode changes at runtime (including Auto resolving to either mode)
   THEN the rendered mark shall stay the bare coral mark in every mode.
5. **REQ-05**: WHEN either surface renders the mark THEN the rendered box size (56×56 drawer;
   72×72 Terms `heroLogo`) and the `accessibilityLabel` ("WiSaw logo") shall be unchanged.

Every mode — Light, Dark, and Auto resolved either way — renders the same bare coral mark at both
call sites; there is no per-mode input state left to tabulate.

No failure mode applies to the rendering: the asset is bundled at build time, so a missing file
fails the bundle, not the running app, and the call sites hold a plain unconditional import — the
render path no longer reads the theme atom at all, so the pre-existing cold-start hydration window
of `isDarkMode` no longer touches the mark (it did under the superseded conditional treatment).

## Verification

- **REQ-01**: run `bash assets/brand/build-brand-assets.sh`; then check the mark's file
  contract with `xxd -s 25 -l 1 -p assets/brand/wisaw-mark-transparent.png` = `06` (TrueColorAlpha
  at IHDR — the check `plan-frame-wave-brand-swap.md` documents, because
  `magick identify %[type]` collapses flat ≤256-colour art to PaletteAlpha on load even when the
  file is truecolor) plus pixel probes — corner `srgba(0,0,0,0)`, wave centre
  `srgba(234,94,61,1)`, and zero exact-navy pixels. Also confirm `wisaw-mark.png` is byte-identical
  to `HEAD` (`git diff --stat` must not list it).
- **INV-3**: `git diff` on the generator shows only the added transparent-mark block and comment
  rewording (the 2026-12-31 revision renamed its output from `wisaw-mark-dark.png`); re-running the
  generator twice yields a **pixel-identical** mark
  (`magick compare -metric AE` = 0). Byte-identity is not achievable and not claimed: ImageMagick
  embeds `tIME`/`date:create` run-timestamp chunks in every derived asset (pre-existing behaviour
  for all of them, baseline included).
- **REQ-02/03/04/05** (live runtime): boot the app (`npm run start:ios`), open the hamburger
  drawer in Light, toggle to Dark and back (and to Auto), confirming the footer mark stays the
  bare coral mark in every mode and resizes not at all; open Terms of Use in both modes. Where no
  simulator is available in the build environment, the unconditional import is proven by code
  inspection of the two call sites plus a composited preview of the mark over `#f8f9fa` and
  `#121212`; the live both-modes check is then recorded as a pending manual check.
- **Lint**: `HOME="$TMPDIR" npx ts-standard` on the two changed source files, compared against
  the known baseline (no new findings).
- **Not applicable**: `npm run audit:theme` (no theme token or text-colour change). Jest was
  originally ruled out for the conditional treatment (no component-test seam) but now guards the
  asset contract: `assets/brand/__tests__/brandAssets.test.js` (IHDR/dimensions of both committed
  marks). The superseded selection-mapping test was removed with the conditional logic.