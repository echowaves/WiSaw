---
title: 'Make the iOS status bar follow the app theme, not the system appearance'
type: 'bugfix'
ticket: ''
created: '2026-12-31'
status: 'built'
baseline_revision: '8c275814b13fd7acc57a5cbb9f679ae33ff10570'
route: 'oneshot'
route_source: 'retrospective'
risk: 'medium'
review: 'medium'
review_source: 'subagent'
---

> **Retroactive backfill (2026-12-31).** This plan was written *after* the work it
> describes was implemented, reviewed, and committed (2026-12-30 23:55 → 2026-12-31
> 09:07 -0500). The normal flow (`bmad-build` plans first — "the plan is the spec")
> was not followed; the deviation and the reconstructed decisions are recorded here
> and in the Plan Change Log rather than silently. No frozen-intent block is claimed.

## Intent

**Problem:** In app light mode the phone status bar (clock, Wi-Fi/cellular/battery) is invisible from launch on iOS. Status-bar icons follow the *system* appearance instead of the app theme: with the app's defaults (light theme, `followSystemTheme=false`) on a dark-system device, white icons render over light headers. User-confirmed: happens always on iOS devices in light mode; Android untested, and the user asked for behaviour consistent with iOS.

**Approach:** Drive `statusBarStyle` explicitly per Stack navigator from the `isDarkMode` atom so react-native-screens reports the app theme instead of the system appearance; pin screens whose top area is dark by design; theme the one native header that was static-light; make the component-level `<StatusBar barStyle>` sites theme-conditional so both platforms agree.

## Root cause (verified against node_modules)

- react-native-screens 4.30.1: `RNSScreen`'s `statusBarStyle` defaults to `auto` (`RNSStatusBarStyleAuto` = enum 0, `RNSEnums.h:49-53`), and `auto` resolves against the **system** trait collection (`RNSScreenWindowTraits.mm:44-47`), not the app's rendered theme.
- The app never overrides the native window trait (no `overrideUserInterfaceStyle` anywhere in `src/` or `app/`), so `auto` genuinely tracks the system.
- Every screen overrides the root `<StatusBar>`: RNSScreen's swizzled `childViewControllerForStatusBarStyle` (`RNSScreen.mm:1877-1931`, traversal `RNSScreenContainer.mm:17-48`) makes the topmost screen answer `preferredStatusBarStyle`. expo-status-bar 58.0.5's `RCTStatusBarAppearance.style` is only consumed by RN's `<Modal>` host, not by navigator stacks.
- The expo-status-bar config plugin is registered bare (no props → no `UIStatusBarStyle` in Info.plist); `app.config.js` sets `userInterfaceStyle: 'automatic'`.
- Consequence: app defaults (light theme, `followSystemTheme=false`) on a dark-system iPhone → every screen reported `UIStatusBarStyleLightContent` → white icons over light headers → invisible.
- Android: RNSScreen also applies `statusBarStyle` (`ScreenWindowTraits.kt:98`), but a screen's own RN `<StatusBar>` writes the same window controller; which wins is device-order-dependent — hence the component-level fix below keeps both layers consistent.

## Code map

| File | Role |
|---|---|
| `app/_layout.tsx` | Root Stack: theme-driven `statusBarStyle` in screenOptions; `pinch` route pinned `'light'` |
| `app/(drawer)/(tabs)/_layout.tsx` | Tabs Stack: theme-driven `statusBarStyle`; `confirm-friendship` native header themed |
| `app/(drawer)/waves/_layout.tsx` | Waves Stack: theme-driven `statusBarStyle` |
| `src/screens/PhotosDetailsShared/index.js` | Component `<StatusBar barStyle>` ×2 (~135, ~154) → theme-conditional; dead props dropped |
| `src/screens/ModalInputText/index.js` | Component `<StatusBar barStyle>` (~180) → theme-conditional; dead props dropped |
| `src/state.js` | `isDarkMode` atom (default `false`) — single source of truth |
| `src/components/Photo/PinchableView.js` | Unchanged: always-dark header band (`rgba(0,0,0,0.5)`, both themes) justifies the route pin |
| `src/components/NamePicker/index.js` | Unchanged: already theme-conditional; RN `<Modal>` is the one case where component-level StatusBar works on iOS |

## Decisions

1. **Navigator-level, not global.** No global API exists (no `overrideUserInterfaceStyle` in RN/Expo); explicit per-stack `statusBarStyle` is the supported seam. Routes the diff does not touch individually — drawer-direct children (`identity`, `friends`, `feedback`) and `friendships/[friendUuid]`, `modal-input`, deep-link trampolines — have no own style, so RNSScreen's nearest-ancestor resolution falls through to the themed `(drawer)`/root screens (the drawer navigator does not forward `statusBarStyle`).
2. **`pinch` pinned to `'light'`.** PinchableView paints an always-dark header band under the status bar in both themes (`PinchableView.js:106-107`, white controls `:79`/`:91`, its own `<StatusBar barStyle='light-content'>` `:145`). A theme-driven style would render dark icons over the near-black band in light theme.
3. **`confirm-friendship` header themed.** It is the only screen with a native header (`headerShown` defaults true, `navigationStyles.js:41`), and its `headerStyle` used the static `SHARED_STYLES.theme` (= `THEME = LIGHT_THEME`, `sharedStyles.js:184`) — always `#f8f9fa`. Once the stack override landed, dark mode would force white icons over near-white; switching to `getTheme(isDarkMode)` also fixes the pre-existing light-header-in-dark-mode bug.
4. **Component-level `barStyle` made theme-conditional.** `PhotosDetailsShared` (×2) and `ModalInputText` hardcoded `dark-content`. On iOS the navigator style governs these routes; on Android the component-level `<StatusBar>` also writes the window (device-order-dependent), so both layers now agree on the theme.
5. **Dead props removed.** RN 0.88's `StatusBar.js` has zero handling for `backgroundColor`/`translucent` (grep = 0) — the props were silently dead. Dropped to match the root layout's own precedent; the `theme` variables stay (used elsewhere in both files).

## Commits

| Commit | Date (-0500) | Scope |
|---|---|---|
| `0520eecd` | 2026-12-30 23:55 | Navigator-level fix: root/tabs/waves `statusBarStyle`, pinch pin, confirm-friendship header themed. 3 files, +34/−9 |
| `cd32981d` | 2026-12-31 07:55 | Theme-conditional `barStyle` on PhotosDetailsShared (×2) + ModalInputText. 2 files, +3/−3 |
| `91b29a95` | 2026-12-31 09:07 | Drop dead `backgroundColor`/`translucent` props. 2 files, +3/−3 |

## Review Triage Log

Medium two-pass review by an independent subagent (session `ses_d35cc57a0ffeKq4YRVU5koS2Kj`; cold-diff pass + contract/standards pass, native contracts verified in `node_modules`). Verdict: mechanism confirmed; **2 findings, both verified against the code, both fixed before commit; zero rejected findings.**

- **Medium — `pinch` regression:** the blanket theme-driven override would render dark status-bar text over the always-dark viewer band in light theme (baseline `auto` at least gave white on a dark-system device). → Fixed by decision 2 (route pinned `'light'`).
- **Low — `confirm-friendship` dark-mode conflict:** the tabs override forced white icons over the static light native header (`#f8f9fa`) in dark mode. → Fixed by decision 3 (header themed via `getTheme`).

The reviewer enumerated every route's behind-the-status-bar surface and cross-checked it against the override; these were the only gaps. Android last-write ordering between screen-level `statusBarStyle` and component `<StatusBar>` could not be settled from source — addressed by making both layers agree (decision 4).

## Verification actually run

Per commit, each compared against a stashed baseline (`8c275814`):

- `HOME="$TMPDIR" npx ts-standard <changed files>` → zero new findings (main fix: 8→8 across the 3 layout files; component fix + cleanup: 2→2, both pre-existing unused-vars at `ModalInputText/index.js:29,31`).
- `npx tsc --noEmit` → zero new errors; 2 pre-existing in `app/_layout.tsx` (`:73` TS2503 JSX namespace, `:111` TS2339 appConfig). `.js` files are not covered by tsc (no `checkJs`/`allowJs`); ts-standard covers them.
- `npx jest --watchman=false` → 275/276; the one failure (`src/screens/PhotosList/upload/__tests__/queueWriteLock.test.js:106`) fails identically on the stashed baseline (sandbox file-lock timing), unrelated.
- `npm run audit:theme` → exit 0, output byte-identical to baseline (234 low / 61 hardcoded / 36 island). No theme tokens or text colours changed, so the gate is unaffected by design.

**Not verified:** live iOS/Android device behaviour — builds and releases are manual per repo policy; no simulator was available. Device check for the user: system Dark + app Light → dark icons everywhere from launch; photo viewer keeps white icons; flip app to Dark → icons flip to light.

**Regression tests:** none written — the bug chain is native iOS behaviour (RNSScreen swizzle → `preferredStatusBarStyle`) with no clean jest seam, and the repo has no layout-test precedent under `app/`.

## Out of scope / follow-ups (recorded, not silently skipped)

- Device verification (above) — the fix is source-verified only.
- **Unexplained remote pushes:** `origin/fix/status-bar-follows-app-theme` advanced to `0520eecd` and later to `cd32981d` without any `git push` run by the agent (remote-tracking reflog: "update by push" ×2). An external actor (user, IDE, or automation) is pushing this branch; `91b29a95` was local-only at backfill time. Flagged to the user; unresolved.
- The frozen `SHARED_*` preset layer and `navigationStyles.js` light-only colours remain recorded follow-up from `plan-theme-contrast-dark-light.md`; this change does not expand that scope.

## Plan Change Log

- 2026-12-31: **backfilled retroactively.** Implementation, review, and all three commits (2026-12-30 23:55 → 2026-12-31 09:07) preceded this document. Deviation from "the plan is the spec" (`bmad-build` plans before code) recorded here rather than silently; decisions 2–5 above reconstruct what was actually built, including the two review-driven resolutions.
- 2026-12-31: scope grew across the session per user direction — the theme-conditional `barStyle` fix (`cd32981d`) was approved as a follow-up to a flagged Android-ordering risk; the dead-prop cleanup (`91b29a95`) was offered and accepted. Both folded into this record.
- 2026-12-31: remote-push anomaly recorded under follow-ups; no action taken beyond flagging to the user.