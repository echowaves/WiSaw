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
| REQ-02 | `app/(drawer)/_layout.tsx:358` (`isDark ? logoMarkDark : logoMark`) | code inspection + independent review trace; live device toggle | ternary reads the `isDarkMode` atom; correct branch per mode; live toggle NOT VERIFIED (no tap automation) |
| REQ-03 | `src/screens/TandC/index.tsx:59` (`isDarkMode ? logoMarkDark : logoMark`) | code inspection + independent review trace; live device toggle | same as REQ-02; live toggle NOT VERIFIED |
| REQ-04 | `src/state.js:11` atom; `src/utils/themeStorage.js:62`; `app/_layout.tsx:263-271` | reviewer traced both providers (drawer Light/Dark/Auto buttons + `Appearance.addChangeListener`) | runtime and system-appearance swaps re-render both surfaces; live toggle NOT VERIFIED |
| REQ-05 | `app/(drawer)/_layout.tsx:52` (56×56), `src/screens/TandC/index.tsx` `heroLogo` (72×72), `accessibilityLabel='WiSaw logo'` | `git diff` of both files | rendered boxes and labels untouched |
| INV-1 | `assets/brand/wisaw-mark.png` | `git diff cb470068 --stat` over derived-asset paths; `magick compare -metric AE` vs HEAD | byte-identical to baseline (AE 0, no diff) |
| INV-2 | new `assets/brand/wisaw-mark-dark.png` + both ternaries | pixel probes; composited previews over `#f8f9fa` and `#121212` | dark surfaces render the bare coral mark, crisp, no tile silhouette |
| INV-3 | generator block renders from `wisaw-mark.svg` | two generator re-runs; `magick compare -metric AE` run1 vs run2 and vs committed | pixel-identical (AE 0); IHDR `06`; byte-identity not claimed (timestamp chunks) |
| INV-4 | atom wiring as REQ-04 | reviewer trace | immediate swap, no relaunch; live toggle NOT VERIFIED |
| INV-5 | change scope | `git status --short` / `git diff --stat` | only the 2 call sites, generator, new asset, and records touched; no icon/splash/favicon/config/token change |
| INV-6 | both tsx diffs | `git diff` of the two files | pixels/filenames/imports of `wisaw-mark.png`, box sizes, accessibility labels unchanged |

Pre-existing failures named, not caused by this change: `src/screens/PhotosList/upload/__tests__/queueWriteLock.test.js` (1 failed, confirmed failing on stashed HEAD); `npx tsc --noEmit` 3 errors in untouched files (`app/_layout.tsx` ×2, `src/components/AppHeader/index.tsx` ×1); ts-standard 6 pre-existing findings on the two changed files (identical finding set at baseline, TandC lines shifted +1 by the new import). `npm run audit:theme` N/A: no theme token or text-colour change.

Live boundary: NOT VERIFIED — simulator present but no tap automation in this environment; the spec's sanctioned fallback (composited previews + code inspection of both call sites and the atom providers) was executed instead. Pending manual check: toggle Light/Dark/Auto in the drawer and open Terms in both modes on a device.

## Review

- Level: medium (default). Reviewer: default host subagent (no reviewer target configured); one fresh reviewer, two-pass protocol, diff scoped to baseline `cb470068` incl. untracked files.
- Verdict: 0 high / 0 medium / 2 low, no code defects; both low findings confirmed and patched in one pass (palette-PNG leak → `-define png:color-type=6`; byte-identity check reworded to pixel-identity), then all checks re-run fresh.
- Coverage: reviewer's Checked list covers both call sites, generator, SVG master, both PNGs, spec, state/theme-sync path, sharedStyles, tsconfig, docs/specs and AGENTS.md policy surface; no gaps reported.
- Rejected findings: none.