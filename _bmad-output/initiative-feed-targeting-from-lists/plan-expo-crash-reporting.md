---
title: 'Add Expo crash reporting via expo-observe (EAS Observe)'
type: feature
ticket: ''
created: '2026-12-15'
status: built
baseline_revision: '7e150206c62023f920b15516ee4bb34c9ca8954f'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** WiSaw ships to production with zero crash visibility — unhandled JS errors, render errors, and native crashes (iOS MetricKit; Android JVM and native-signal crashes) are invisible until a user reports them. Expo's first-party EAS Observe error & crash reporting went GA on 2026-12-10, and the app is already fully on EAS (projectId, EAS Build, EAS Update), so first-party reporting needs no third-party processor, DSN, or secret.

**Approach:** Add `expo-observe` pinned to the SDK-58 blessed version (`58.0.19`, per the installed expo's bundledNativeModules map), wrap `app/_layout.tsx`'s `RootLayout` with `ObserveRoot.wrap`, set `uploadSourceMaps: true` and `uploadDebugSymbols: true` (android + ios) on the `production` profile in `eas.json`, and add `--upload-source-maps` to the `publish:prod` script so update stacks arrive symbolicated too. Per the supply-chain rule (decision, Option A): re-pin every ranged dependency in `package.json` to its exact lockfile version and align the AGENTS.md convention line.

**Success signal:** After the next hand-run production build, a deliberately thrown JS error from an installed build appears under Observe → Errors in the Expo dashboard with a symbolicated stack trace.

</frozen-after-approval>

## Implementation Notes

Oneshot route: one cohesive change, 4 files, well under 100 lines — plan-approval cycle limited to the Open Question above.

2026-12-15, branch `feat/expo-crash-reporting` from `7e150206`:

- Option A executed: 34 ranged deps re-pinned to their exact lockfile versions (resolution-identical); the JSON rewrite stripped trailing whitespace on the `ios:run` script line — restored to keep the diff honest.
- **Version deviation:** first pinned `expo-observe` to 58.0.19 (the map bundled with the installed `expo@58.0.26`), but `npx expo install --check` compares against the current SDK map and expects `~58.1.2` → switched to **58.1.2** (published 2026-12-12, the GA-era line; satisfies the docs' ≥58.0.5 symbolication requirement). The remaining `--check` "outdated" rows (expo-router, screens, …) are **pre-existing** — the project sits on an older 58.0.x line; `plan-dependency-refresh-sdk-58.md` covers that separately. Not touched here.
- Root layout wrapped: `function RootLayout` + `export default ObserveRoot.wrap(RootLayout)` at EOF, import beside the other expo imports, with a comment explaining why.
- `eas.json` production profile: `uploadSourceMaps: true` + `android/ios.uploadDebugSymbols: true`. Development/preview untouched (dev builds are unminified — uploads skip anyway).
- `publish:prod` gained `--upload-source-maps`. EAS CLI floors: ≥24.9.0 for update source maps, ≥28.3.0/28.1.0 for debug symbols — check `eas --version` before the first build.
- AGENTS.md: convention line rewritten to match the supply-chain rule; one crash-reporting line added to the bmad:context block.
- Skipped as out of scope: `ObserveErrorBoundary`/`errorBoundaryFallback` (render errors are still recorded by the global handler; handled errors already surface via ErrorDetailModal/toast), `markInteractive()` (performance/TTI, not crash reporting), `Observe.reportError` in existing catch blocks (follow-up candidate).
- Verification baselines (each confirmed pre-existing by stash → run → pop at HEAD): `tsc --noEmit` has 3 errors (app/_layout.tsx ×2: JSX namespace, `appConfig` on unknown; AppHeader ×1: trackStyle) — identical set after the change; `ts-standard app/_layout.tsx` findings identical, shifted one line by the new import; jest `queueWriteLock.test.js` "keeps the write lock usable after a throwing mutation" fails at baseline too.

## Plan Change Log

- 2026-12-15 (implementation, logged per AGENTS.md deviation rule): **expo-observe pin 58.0.19 → 58.1.2.** Trigger: `npx expo install --check` during verification — it compares against the current remote SDK map (which expects `~58.1.2` for SDK 58), not the older map bundled with the installed `expo@58.0.26` (`~58.0.19`). Amendment: shipped pin is exact `58.1.2`. Known-bad state avoided: pinning 58.0.19 would leave `expo install --check` failing on the newly added package and would ship the pre-GA line (58.1.2 published 2026-12-12, two days after error/crash-reporting GA; it also clears the docs' ≥58.0.5 iOS-symbolication floor). The frozen Intent still names 58.0.19 — renegotiation is human-owned and optional; the quick-review lens independently verified the remote-wins behavior.
- 2026-12-15 (review finding 1+2): **EAS CLI toolchain prerequisite recorded.** Trigger: quick review verified the installed global `eas-cli` is 18.5.0 — `eas update --help` has no `--upload-source-maps` (so `npm run publish:prod` fails outright on the unknown flag) and `eas build` predates all upload keys (so source-map/debug-symbol uploads would be silently skipped). Amendment: none to the change — the flag and eas.json keys are docs-prescribed and in the frozen Intent; the prerequisite is now recorded here and in Verification: upgrade the global EAS CLI (`npm install -g eas-cli`; ≥28.3.0 Android debug symbols, ≥28.1.0 iOS, ≥24.9.0 update source maps) before the next hand-run build/publish. Known-bad state avoided: a publish that fails on an unexplained unknown flag, and symbolication that silently never happens while the dashboard looks configured. KEEP: the `--upload-source-maps` flag, the eas.json upload keys, and the exact pin all stay. Repo-level pinning of eas-cli is out of scope (builds are hand-run; bare `eas` predates this change).

## Review Triage Log

Quick lens (1 reviewer, launched 2026-12-15): 3 findings — 0 high / 3 medium / 0 low / 0 false / 0 maybe-false.

1. `publish:prod` uses `--upload-source-maps`, absent from the installed eas-cli 18.5.0 (oclif rejects unknown flags → script fails outright). **Verdict: real, medium.** Evidence checked: `which eas` → nvm bin; `eas --version` → eas-cli/18.5.0 (CLI advertises 28.4.1); `eas update --help | grep -i upload` → empty. Grouped with finding 2 (same root cause: outdated global CLI, no in-repo enforcement). **Route: patch** — prerequisite recorded in Plan Change Log + Verification; flag kept (frozen Intent, docs-prescribed).
2. eas.json `uploadSourceMaps`/`uploadDebugSymbols` keys need CLI ≥22.0.0 / ≥28.3.0 / ≥28.1.0; installed 18.5.0 skips or rejects them. **Verdict: real, medium** (same group, same patch). Evidence checked: `eas build --help | grep -i upload` → empty on 18.5.0.
3. Shipped pin `58.1.2` deviates from the frozen Intent's `58.0.19`; rationale sat only in Implementation Notes while the Plan Change Log was empty. **Verdict: real, medium.** Evidence checked: diff pins 58.1.2; frozen block names 58.0.19; AGENTS.md requires deviations in the Plan Change Log. **Route: patch** — Change Log entry added; frozen block untouched (human-owned); deviation surfaced to the human in Present.

## Verification

**Commands:**
- `npx expo install --check` -- expected: `expo-observe` satisfies the current SDK map (`~58.1.2`); remaining "outdated" rows are pre-existing project staleness, not this change
- `npx tsc --noEmit` -- expected: no NEW type errors vs baseline (repo carries 3 pre-existing: app/_layout.tsx ×2, AppHeader ×1); the ObserveRoot.wrap export must typecheck
- `HOME="$TMPDIR" npx ts-standard app/_layout.tsx` -- expected: no new findings vs baseline (file's pre-existing findings shift by one line for the new import)
- `npx jest --watchman=false` -- expected: all pass except the pre-existing `queueWriteLock.test.js` failure (confirmed failing at baseline HEAD)

**Manual checks (builds are run by hand — never via agent):**
- `eas --version` — needs ≥ 28.3.0 for debug-symbol upload (Android) / 28.1.0 (iOS), ≥ 24.9.0 for `eas update --upload-source-maps`. **As of 2026-12-15 the installed global CLI is 18.5.0 — below every floor:** `npm run publish:prod` fails on the unknown flag and build uploads are skipped until `npm install -g eas-cli` upgrades it (28.4.1 was current at review time)
- Hand-run `eas build --profile production`: watch for upload warnings in the build log; confirm uploads under Project settings → Observe debug symbols
- Install the build, throw a test JS error, confirm it appears under Observe → Errors with a symbolicated stack; native crashes need a fresh build to be captured (instrumentation ships with the binary)