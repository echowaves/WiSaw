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
lenses_ran: ['adversarial', 'edge-case-hunter', 'verification-gap']
review_loop_iteration: 2
context: ['_bmad-output/plan-frame-wave-brand-swap.md', '_bmad-output/plan-camera-pin-logo-icon-swap.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Per `_bmad-output/spec-theme-aware-brand-mark.md` (the frozen spec for this change, as amended):
the in-app logo mark renders the bare coral mark on a transparent field
(`assets/brand/wisaw-mark-transparent.png`) in every mode at both call sites (drawer footer, Terms
hero), with no theme-dependent selection. The spec's history records the superseded treatments: the
original navy-tile badge, then a theme-conditional layer chosen in conversation on 2026-12-31
("tile on light, bare mark on dark"; "drawer + terms hero"), which the human renegotiated away the
same day post-merge ("the logo with transparent background should be used in both light and dark
mode and it will work correctly. Let's remove the conditional logic"), followed by the rename away
from the misleading `-dark` suffix.

</frozen-after-approval>

## Code Map

- `assets/brand/wisaw-mark.svg` — vector master (coral strokes, no field); source for the dark mark.
- `assets/brand/build-brand-assets.sh` — generator; new block renders `wisaw-mark-dark.png` from the
  SVG with `-background none -density 300 -resize 256x256 -define png:color-type=6 -depth 8`.
- `assets/brand/wisaw-mark.png` — light badge; byte-identical to baseline (must-not-change).
- `app/(drawer)/_layout.tsx` — drawer footer `<Image>` renders the bare mark unconditionally.
- `src/screens/TandC/index.tsx` — Terms hero `<Image>` renders the bare mark unconditionally.
- `assets/brand/__tests__/brandAssets.test.js` — byte-level IHDR contract test for both committed marks.
- `package.json` — buildNumber/versionCode 762→763 (commit `122c7165`): the PR author's release
  build bump riding this branch; release tooling, not feature logic.

## Tasks & Acceptance

- [x] Generator emits `assets/brand/wisaw-mark-dark.png` (256², TrueColorAlpha at IHDR, transparent
      field, zero navy pixels); all five previously derived assets regenerate pixel-identical.
- [x] Drawer footer and Terms hero render the mark unconditionally (renegotiated 2026-12-31);
      rendered box sizes and `accessibilityLabel` unchanged.
- [x] Light badge byte-identical to baseline; no other derived asset, `app.config.js` or
      theme-token change (the `package.json` build bump is the separate release commit
      `122c7165`, recorded in the Code Map).
- [x] Generator preflight guard: a missing SVG master aborts before any derived asset is rewritten.
- [x] Regression guards: byte-level PNG contract test (`brandAssets.test.js`) and call-site wiring
      contract test (`markWiring.test.js`); the superseded mapping test was removed with the
      conditional logic.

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
- Selection was centralised in `src/utils/logoMark.js` (`getLogoMark`) so both surfaces shared one
  tested mapping — added in PR #71, removed in the 2026-12-31 post-merge revision; the wiring is
  now guarded by `assets/brand/__tests__/markWiring.test.js`.
- Rename ruling (2026-12-31, human instruction): `wisaw-mark-dark.png` →
  `wisaw-mark-transparent.png`; the old suffix described the superseded dark-only treatment.
  Recorded in the spec's INV-6.
- ImageMagick used to record and verify: 7.1.2-39 Q16-HDRI aarch64 c3c401152:20261225. INV-3's
  pixel-identity guarantee is scoped to this build; other builds may differ in anti-aliasing.
- Restore ritual covers the sixth asset too: `wisaw-mark-transparent.png` carries the same
  `tIME`/`tEXt`/`iTXt` run-timestamp chunks, so byte diffs after a regeneration run are expected
  noise on it as well, not a contract violation.
- Geometry probe (INV-2's cross-variant clause): light-badge coral bbox `170x170+43+43` vs dark-mark
  opaque bbox `174x174+42+42` at 256px — within anti-alias tolerance, so the two derivation paths
  keep the same stroke geometry.

## Plan Change Log

- Post-planning (review): generator gained `-define png:color-type=6` on the dark-mark invocation —
  the bare mark's 243 colours fell under ImageMagick's PNG8 threshold and first shipped as a
  palette PNG, violating REQ-01's TrueColorAlpha contract; re-render verified pixel-identical
  (`AE 0`) with IHDR byte `06`.
- Post-planning (review): spec verification reworded from byte-identity to pixel-identity for
  generator re-runs (timestamp chunks make byte-identity unachievable for every derived asset).
- Post-review (bmad-review lenses, 2026-12-31): 14 of 15 findings patched or recorded — package.json
  bump and its provenance recorded here and in the result record; frontmatter synced with the
  triage log; REQ-05 citation fixed; generator preflight guard added; cold-start hydration window
  acknowledged in the spec; ImageMagick version, restore-ritual extension and geometry probe
  recorded; manual-check owner named; regression tests added with the shared `getLogoMark` helper.
  One finding rejected as stated (manifest column alignment — see Review Triage Log).
- Post-merge renegotiation (2026-12-31, human decision in chat): the theme-conditional treatment
  was judged overdone — the bare transparent mark reads correctly on both surfaces, so it is the
  in-app mark unconditionally. Removed: the `getLogoMark` helper, its mapping test, and both
  call-site ternaries; both call sites now hold a plain import of `wisaw-mark-dark.png`. Spec
  amended in place (INV-1/INV-2/INV-4/INV-6, REQ-02/03/04, edge table, failure paragraph,
  verification bullets). The navy-tile badge stays in the kit as unrendered artwork; the generator
  and its comments were reworded to match. Landed on `feat/transparent-mark-both-modes`.
- Post-review (bmad-review lenses on PR #77, 2026-12-31): 15 findings — 12 adversarial, 2
  edge-case (overlaps of the manifest and REQ-05 gaps), 1 verification gap (overlap of the
  unguarded-wiring gap). Fixed in one pass: stale generator manifest line and three stale comments;
  spec Intent lead, frontmatter source, INV-1/INV-2/INV-6, REQ-02/03/05, edge table and
  verification bullets; plan frozen block via its escape hatch and superseded Tasks/Notes lines;
  result table rows annotated as superseded, 279→277 figure corrected, pending-check sentence
  fixed; `markWiring.test.js` added as the wiring contract; mark renamed to
  `wisaw-mark-transparent.png` per human instruction. None rejected.

## Review Triage Log

- medium review (one independent reviewer, fresh two-pass): 0 high / 0 medium / 2 low; both patched
  (see Plan Change Log). No code defects found; theme-reactivity, caller coverage, asset contracts,
  policy surface and lint/tsc/jest claims all verified reproducing by the reviewer.
  - Rejected findings: none.
- bmad-review lenses (adversarial, edge-case-hunter, verification-gap; three independent fresh
  reviewers): 15 findings — 12 adversarial, 1 edge-case claim (overlap of the package.json gap),
  2 verification gaps. All confirmed against the code/diff; 14 patched or recorded via the Plan
  Change Log, 1 rejected:
  - **manifest column alignment — rejected as stated:** the asset name `wisaw-mark-dark.png`
    (19 chars) is longer than the manifest's description column (18), so padding to the shared
    column is impossible without renaming the committed asset; cosmetic only, left as-is.

## Verification

See `spec-theme-aware-brand-mark-result.md` for the per-requirement proof table and executed
commands. Live theme-toggle on a device: NOT VERIFIED (no tap automation in this environment);
composited previews of badge-over-light and bare-mark-over-dark QC'd instead.