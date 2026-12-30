---
title: "Inline comment input: Enter inserts a newline instead of submitting"
ticket: ""
source: "_bmad-output/plan-comment-multiline-enter.md"
status: built
interactive: true
review: "medium"
baseline_revision: "d7d593519d36a4e621edfeba9f1d3e41d2838e96"
---

## What changed

- `src/components/Photo/index.js` — inline comment `TextInput` is now `multiline`; the dead-on-multiline `returnKeyType='send'` + `onSubmitEditing` block is removed (submission is exclusively the pre-existing blur/send-icon path). Android gets an explicit border-box height from `onContentSizeChange` (`ceil(contentSize.height) + inlineCommentInputPaddingY * 2`, constant shared with the style); iOS keeps native auto-growth. `ensureCommentInputVisible()` extracted and re-run on content growth so the row stays above the keyboard (`lastKeyboardTopRef` caches the keyboard top; falls back to container-bottom scrolling). Row controls bottom-align (`alignItems: 'flex-end'`); height state resets on cancel/blur-submit.
- `src/components/Photo/__tests__/inline-comment-multiline.test.js` (new) — 5 tests: multiline wiring, Android border-box height, iOS no-explicit-height, blur submits multiline text, whitespace-only never submits.
- `src/components/Photo/__tests__/comment-input-toggle.test.js` — `Platform: { OS: 'ios' }` added to the react-native mock (component now imports `Platform`).
- `docs/specs/inline-comment-input/spec.md`, `docs/specs/comments/spec.md` — Enter-submits scenarios replaced with Enter-inserts-newline; new "Multi-line composition" requirement; stale "taps outside" scenario reconciled with the real blur-submits behaviour (review fix).

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| INV-1 (modal untouched) | no diff to `src/screens/ModalInputText/index.js` | `git diff d7d59351 --stat` | PASS — file absent from diff; still `multiline` |
| INV-2 (submit semantics) | `src/components/Photo/index.js:957-993` (blur path, unchanged guards) | `npx jest --watchman=false src/components/Photo` | PASS — blur-submits + whitespace-guard tests green; toggle suite 3/3; fab-wiring green |
| INV-3 (140 limit + counter) | `maxLength={maxStringLength}` + slice in `onChangeText` (untouched lines) | diff inspection | PASS — no change to limit/slice/counter code |
| INV-4 (FAB wiring) | `onCommentInputToggle` effect untouched | `comment-input-toggle.test.js`, `fab-wiring.test.js` | PASS — 4/4 green |
| REQ-01 (multiline, no Enter wiring) | `src/components/Photo/index.js:944-947` | test "renders the inline input as multiline with no Enter-submits wiring" | PASS — RED at baseline (`multiline` undefined), GREEN after |
| REQ-02 (Enter = newline, no submit) | `multiline` prop; `onSubmitEditing` removed | same test (props assertions) + platform key handling | PASS (unit) / device key behaviour NOT VERIFIED |
| REQ-03 (send-icon/blur submits) | blur path L957-993 unchanged apart from `setCommentInputHeight(0)` | test "still submits non-empty multiline text through the blur path" | PASS — `submitComment` called once with `'first line\nsecond line'` |
| REQ-04 (growth + keyboard visibility) | `onContentSizeChange` L948-960, `ensureCommentInputVisible` L906-920 | Android/iOS height tests; reviewer traced masonry re-measure chain (`expo-masonry-layout` onLayout → batchHeightUpdate) | PASS (unit + structural) / live keyboard behaviour NOT VERIFIED |
| REQ-05 (whitespace guard) | blur guard L958 (unchanged) | test "does not submit whitespace-only text on blur" | PASS |
| REQ-06 (specs updated) | both spec files | reviewer grep: no leftover Enter-submits references in `src/` or `docs/` | PASS |
| Repo suite | — | `npx jest --watchman=false` (fresh, post-final-edit) | 275/276 pass; 1 pre-existing unrelated failure: `src/screens/PhotosList/upload/__tests__/queueWriteLock.test.js` — verified identical at baseline via `git stash` |
| Lint | changed files | `HOME="$TMPDIR" npx ts-standard <changed files>` | new test file exit 0; `Photo/index.js` shows only the 7 pre-existing no-unused-vars (same count at baseline copy) |
| Theme audit | no token/colour changes | — | not required (per repo rule) |
| Device smoke | — | manual steps below | NOT VERIFIED — no iOS simulator/dev-client build in session |

Manual device smoke (settles REQ-02/REQ-04 runtime): expand a photo in the feed → Add Comment → type `line1`, press Enter, type `line2` → newline inserted, nothing submits, row grows and stays above the keyboard → tap ➤ → comment posts once, input collapses; reopen, type text, tap X → discarded; whitespace-only + ➤ → no submit. Check both iOS and Android growth.

## Review

- Level: `medium` (two-pass, independent reviewer). Reviewer target: not named by the level → default host subagent on the session model (no fallback needed).
- Verdict: change verified across boundaries — masonry cell re-measure chain, `submitComment` contract (newlines survive as `description`), INV-1..4 and must-not-change items hold; complexity within limits; no leftover Enter-submits references.
- Finding 1 (Low, spec): retained "User taps outside the inline input" scenario contradicted the real blur-submits behaviour (pre-existing at baseline, deepened by the diff's new requirement text). **Fixed**: scenario rewritten to match reality (non-empty blur submits + collapses; empty blur keeps the row open).
- Considered-and-not-reported (reviewer, verified safe): `lastKeyboardTopRef` staleness on rotation (bounded by best-effort guard + 60px buffer; baseline code was strictly less robust); `nextHeight > 0` guard effectively dead (harmless); Android height not shrinking after clearing to one line (row `minHeight: 36` governs, cosmetic); omitted extra bottom pad in the plan note (row `paddingVertical: 4` provides clearance).
- Coverage gaps: device runtime (NOT VERIFIED, see above); `queueWriteLock.test.js` not rerun per reviewer instructions (author confirmed pre-existing via stash).