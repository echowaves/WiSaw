---
title: 'Theme-aware WiSaw mark in the drawer and Terms hero'
type: feature
ticket: ''
created: '2026-12-31'
status: built
baseline_revision: 'cb470068fdb4c169177efeddf70364354011f04c'
route: oneshot
route_source: auto
risk: low
review: medium
review_source: default
lenses_ran: []
review_loop_iteration: 0
context: ['_bmad-output/plan-frame-wave-brand-swap.md', '_bmad-output/plan-camera-pin-logo-icon-swap.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Per `_bmad-output/spec-theme-aware-brand-mark.md` (the frozen spec for this change): the in-app
logo mark ships one fixed navy-tile badge and never consults the theme, so on dark surfaces the
tile loses its silhouette. Light keeps the badge; dark renders the bare coral mark on transparent.
Both mark call sites (drawer footer, Terms hero) follow the `isDarkMode` atom. Treatment and scope
were chosen by the user in conversation on 2026-12-31 ("tile on light, bare mark on dark";
"drawer + terms hero").

</frozen-after-approval>

## Code Map

- `assets/brand/wisaw-mark.svg` — vector master (coral strokes, no field); source for the dark mark.
- `assets/brand/build-brand-assets.sh` — generator; new block renders `wisaw-mark-dark.png` from the
  SVG with `-background none -density 300 -resize 256x256 -define png:color-type=6 -depth 8`.
- `assets/brand/wisaw-mark.png` — light badge; byte-identical to baseline (must-not-change).
- `app/(drawer)/_layout.tsx` — drawer footer `<Image>` source ternary on `isDark`.
- `src/screens/TandC/index.tsx` — Terms hero `<Image>` source ternary on `isDarkMode`.

## Tasks & Acceptance

- [x] Generator emits `assets/brand/wisaw-mark-dark.png` (256², TrueColorAlpha at IHDR, transparent
      field, zero navy pixels); all five previously derived assets regenerate pixel-identical.
- [x] Drawer footer and Terms hero select the mark from the theme atom; rendered box sizes and
      `accessibilityLabel` unchanged.
- [x] Light badge byte-identical to baseline; no other asset, config or theme-token change.

## Implementation Notes

- Oneshot: one generator block, two one-line source ternaries, one new derived asset. Risk low:
  pixels only, no logic, no config or native surface touched.
- The dark mark renders from the SVG, not the raster master: the master carries the navy field the
  dark variant must not have. `-density` stays paired with `-resize` per the documented
  oversized-raster pitfall (`plan-frame-wave-brand-swap.md`).
- Regeneration on this machine is pixel-identical for all derived assets but differs in PNG encoder
  bytes (ImageMagick build difference) and embeds `tIME`/`date:*` run-timestamp chunks, so the five
  committed assets were restored to baseline bytes after each generator run; the spec's identity
  check is pixel-identity (`magick compare -metric AE` = 0), not byte-identity.
- `magick identify %[type]` reports PaletteAlpha for the dark mark even after the truecolor guard:
  documented ImageMagick load-time collapse for ≤256-colour flat art (same false signal the favicon
  hit). The IHDR colour-type byte (`xxd -s 25 -l 1 -p` = `06`) is the authoritative check.

## Plan Change Log

- Post-planning (review): generator gained `-define png:color-type=6` on the dark-mark invocation —
  the bare mark's 243 colours fell under ImageMagick's PNG8 threshold and first shipped as a
  palette PNG, violating REQ-01's TrueColorAlpha contract; re-render verified pixel-identical
  (`AE 0`) with IHDR byte `06`.
- Post-planning (review): spec verification reworded from byte-identity to pixel-identity for
  generator re-runs (timestamp chunks make byte-identity unachievable for every derived asset).

## Review Triage Log

- medium review (one independent reviewer, fresh two-pass): 0 high / 0 medium / 2 low; both patched
  (see Plan Change Log). No code defects found; theme-reactivity, caller coverage, asset contracts,
  policy surface and lint/tsc/jest claims all verified reproducing by the reviewer.
  - Rejected findings: none.

## Verification

See `spec-theme-aware-brand-mark-result.md` for the per-requirement proof table and executed
commands. Live theme-toggle on a device: NOT VERIFIED (no tap automation in this environment);
composited previews of badge-over-light and bare-mark-over-dark QC'd instead.