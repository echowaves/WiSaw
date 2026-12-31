---
title: "Theme-aware WiSaw mark in the drawer and Terms hero"
ticket: ""
source: "_bmad-output/spec-theme-aware-brand-mark.md"
status: built
interactive: true
review: "medium"
baseline_revision: "cb470068fdb4c169177efeddf70364354011f04c"
---

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| REQ-01 | `assets/brand/build-brand-assets.sh:52-59` (dark-mark block) | `bash assets/brand/build-brand-assets.sh`; `xxd -s 25 -l 1 -p assets/brand/wisaw-mark-dark.png`; pixel probes; `txt:` grep for navy | IHDR byte `06` (TrueColorAlpha); corner `srgba(0,0,0,0)`; wave centre `srgba(234,94,61,1)`; 0 exact-navy pixels |
| REQ-02 | `app/(drawer)/_layout.tsx` footer `<Image source={getLogoMark(isDark)}>` | `src/utils/__tests__/logoMark.test.js` mapping test; code inspection; live device toggle | helper returns the badge for light, the bare mark for dark (test green); live toggle NOT VERIFIED (no tap automation) — superseded by the post-merge revision below |
| REQ-03 | `src/screens/TandC/index.tsx` hero `<Image source={getLogoMark(isDarkMode)}>` | `src/utils/__tests__/logoMark.test.js` mapping test; code inspection; live device toggle | same mapping — superseded by the post-merge revision below |
| REQ-04 | `src/state.js:11` atom; `src/utils/themeStorage.js:62`; `app/_layout.tsx:263-271` | reviewer traced both providers (drawer Light/Dark/Auto buttons + `Appearance.addChangeListener`) | runtime and system-appearance swaps re-render both surfaces; live toggle NOT VERIFIED |
| REQ-05 | `app/(drawer)/_layout.tsx:53` (`logoMarkStyle`, 56×56), `src/screens/TandC/index.tsx` `heroLogo` (72×72), `accessibilityLabel='WiSaw logo'` | `git diff` of both files | rendered boxes and labels untouched |
| INV-1 | `assets/brand/wisaw-mark.png` | `git diff cb470068 --stat` over derived-asset paths; `magick compare -metric AE` vs HEAD | byte-identical to baseline (AE 0, no diff) |
| INV-2 | new `assets/brand/wisaw-mark-dark.png` + `getLogoMark` wiring | pixel probes; composited previews over `#f8f9fa` and `#121212`; cross-variant geometry probe (light coral bbox `170x170+43+43` vs dark opaque bbox `174x174+42+42` at 256px) | dark surfaces render the bare coral mark, crisp, no tile silhouette; stroke geometry matches the badge within anti-alias tolerance — superseded by the post-merge revision below (asset now `wisaw-mark-transparent.png`, rendered in every mode) |
| INV-3 | generator block renders from `wisaw-mark.svg` | two generator re-runs; `magick compare -metric AE` run1 vs run2 and vs committed | pixel-identical (AE 0); IHDR `06`; byte-identity not claimed (timestamp chunks) |
| INV-4 | atom wiring as REQ-04 | reviewer trace | immediate swap, no relaunch — superseded by the post-merge revision below (the mark no longer swaps; it is mode-independent) |
| INV-5 | change scope | `git status --short` / `git diff --stat` | feature touches only the 2 call sites, generator, new asset, helper, tests and records; no icon/splash/favicon/app.config/token change. The `package.json` 762→763 bump (commit `122c7165`) is the PR author's release build bump riding the branch, recorded in the plan Code Map |
| INV-6 | both tsx diffs | `git diff` of the two files | pixels/filenames/imports of `wisaw-mark.png`, box sizes, accessibility labels unchanged |

Pre-existing failures named, not caused by this change: `src/screens/PhotosList/upload/__tests__/queueWriteLock.test.js` (1 failed, confirmed failing on stashed HEAD); `npx tsc --noEmit` 3 errors in untouched files (`app/_layout.tsx` ×2, `src/components/AppHeader/index.tsx` ×1); ts-standard 6 pre-existing findings on the two changed files (identical finding set at baseline, TandC lines shifted +1 by the new import). `npm run audit:theme` N/A: no theme token or text-colour change.

Post-review regression guards added and green: `assets/brand/__tests__/brandAssets.test.js` (IHDR colour-type `06` + 256×256 for both committed marks, pure fs) and `src/utils/__tests__/logoMark.test.js` (light/dark selection mapping via png factory stubs); `npx jest --watchman=false` ended at 279 passed with the single pre-existing `queueWriteLock` failure remaining — 277 passed after the post-merge revision removed the two mapping tests, and `assets/brand/__tests__/markWiring.test.js` now guards the call-site wiring. ts-standard on all changed and new files: same 6 pre-existing findings, none new.

Live boundary: NOT VERIFIED — simulator present but no tap automation in this environment; the spec's sanctioned fallback (composited previews + code inspection of both call sites and the atom providers) was executed instead. Pending manual check: toggle Light/Dark/Auto in the drawer and open Terms in both modes on a device.
Owner: PR author (@dmitryame), as a post-merge device pass — recorded here and in the plan so the
obligation survives the merge.

## Review

- Level: medium (default). Reviewer: default host subagent (no reviewer target configured); one fresh reviewer, two-pass protocol, diff scoped to baseline `cb470068` incl. untracked files.
- Verdict: 0 high / 0 medium / 2 low, no code defects; both low findings confirmed and patched in one pass (palette-PNG leak → `-define png:color-type=6`; byte-identity check reworded to pixel-identity), then all checks re-run fresh.
- Coverage: reviewer's Checked list covers both call sites, generator, SVG master, both PNGs, spec, state/theme-sync path, sharedStyles, tsconfig, docs/specs and AGENTS.md policy surface; no gaps reported.
- Rejected findings: none.
- Lens review (bmad-review, 2026-12-31, lenses adversarial / edge-case-hunter / verification-gap; three fresh independent reviewers, run one at a time per machine memory policy): 15 findings — 12 adversarial, 1 edge-case claim (overlap of the package.json scope gap), 2 verification gaps (untested selection wiring, untested PNG contract). All confirmed against the code/diff; 14 patched or recorded (see plan Plan Change Log and Review Triage Log); guards added: generator SVG preflight, brand-asset byte-contract test, `getLogoMark` mapping test. One rejected as stated: manifest column alignment (asset name exceeds the manifest column; cosmetic).

## Post-merge revision (2026-12-31)

Human decision in chat superseded the theme-conditional treatment: the bare transparent mark
(`wisaw-mark-transparent.png`, renamed from `wisaw-mark-dark.png` by human instruction — the old
suffix described the superseded dark-only treatment) reads correctly on both surfaces, so it is
the in-app mark unconditionally. Removed the `getLogoMark` helper (`src/utils/logoMark.js`), its
mapping test, and both call-site ternaries; the drawer footer and Terms hero now hold a plain
import of the transparent mark. Added `assets/brand/__tests__/markWiring.test.js` as the wiring
contract (both call sites import the transparent mark unconditionally). The byte-contract test
(`assets/brand/__tests__/brandAssets.test.js`) and the generator's SVG preflight and TrueColorAlpha
guard remain. Spec amended in place; plan Plan Change Log records the renegotiation. Verification
after the revision: `npx jest --watchman=false` green except the pre-existing `queueWriteLock`
failure; ts-standard on both call sites identical to baseline; `npx tsc --noEmit` unchanged
(3 pre-existing errors in untouched files). The manual device check remains pending; when run it
must confirm the mark renders identically in Light, Dark and Auto.