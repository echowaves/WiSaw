---
title: 'Inline comment input: Enter inserts a newline instead of submitting'
type: 'feature'
ticket: ''
created: '2026-12-30'
status: 'built'
baseline_revision: 'd7d593519d36a4e621edfeba9f1d3e41d2838e96'
route: 'oneshot'
route_source: 'auto'
risk: 'low'
review: 'medium'
review_source: 'pinned'
lenses_ran: []
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The inline comment input in the expanded feed card (`src/components/Photo/index.js`, `renderAddCommentsRow`) is a single-line `TextInput` with `returnKeyType='send'` + `onSubmitEditing`: pressing Enter submits the comment, so a multi-line comment cannot be composed. The older modal composer (`src/screens/ModalInputText/index.js`) has been multiline since 2021 (commit `3ee6c6f4`) — the user asked to bring that Enter-means-newline behaviour back for the inline input.

**Approach:** Make the inline `TextInput` multiline. Enter then inserts a newline on both platforms; submission stays on the existing send-icon/blur path. Remove the now-dead `onSubmitEditing` submit block. Update the two behaviour specs that currently mandate Enter-submits.

User decision (2026-12-30): Enter = newline, submit via send icon.

**Invariants:**

1. INV-1: The non-embedded modal composer (`ModalInputText`, `/modal-input` route) is unchanged — it is already multiline.
2. INV-2: Submission semantics are unchanged: send icon tap and blur-with-non-empty-text submit via `reducer.submitComment`; cancel (X) discards; whitespace-only text never submits; frozen-wave lock unchanged.
3. INV-3: The 140-character limit and the remaining-characters counter are unchanged; newlines count toward the limit like any character.
4. INV-4: FAB visibility wiring (`isCommentEditing` / `onCommentInputToggle`) is unchanged.

**Out of scope:** backend, comment display rendering, keyboard-follow polish beyond keeping the growing input visible, the modal composer.

**Must not change:** `reducer.submitComment`, `photoRefreshBus` emission, `getPhotoDetails` refresh flow, cancel/blur guard logic, `maxLength`/slice behaviour.

</frozen-after-approval>

## Requirements (EARS)

- REQ-01: WHEN the inline comment input is rendered in embedded mode THEN its `TextInput` SHALL be `multiline` and SHALL NOT carry `returnKeyType='send'` or an `onSubmitEditing` handler.
- REQ-02: WHEN the user presses the Enter/Return key in the inline input THEN the input SHALL insert a newline and SHALL NOT submit the comment.
- REQ-03: WHEN the user taps the send icon with non-empty text THEN the comment SHALL submit through the existing blur path, with the same refresh and collapse behaviour as today.
- REQ-04: WHILE the user types multiple lines, the input area and its masonry cell SHALL grow so all typed lines stay visible, and the input SHALL stay above the keyboard (re-use the existing `onRequestEnsureVisible` measurement when the content grows).
- REQ-05: IF the typed text is empty or whitespace-only THEN neither the send icon nor blur SHALL submit (existing guards, now the only submission gates besides the send icon).
- REQ-06: WHEN this change lands THEN `docs/specs/inline-comment-input/spec.md` and `docs/specs/comments/spec.md` SHALL describe Enter-as-newline instead of Enter-submits.

| Input | Expected result |
|---|---|
| `abc<Enter>def` | value `abc\ndef`, no submission |
| `<Enter><Enter>` (whitespace-only) | send icon tap / blur do not submit (trim guard) |
| 140 chars incl. newlines | counter hits 0, no further input (`maxLength` + slice) |
| send icon tap, non-empty | submits once (blur path), collapses, refreshes |

## Implementation Notes

- `src/components/Photo/index.js` (~L919): add `multiline`; delete `returnKeyType='send'` and the whole `onSubmitEditing` block (L927–956) — on multiline inputs the Enter key never fires `onSubmitEditing` on iOS or Android, so it is dead code; the blur path (L957–982) already owns submission. Do not set `blurOnSubmit` (multiline default is `false`).
- Growth: iOS multiline `TextInput` auto-grows; Android does not — drive an explicit height from `onContentSizeChange` so both platforms match, and re-run the `commentInputRef.measureInWindow` + `onRequestEnsureVisible({ y, height, keyboardTop })` logic there (extract the inline helper from the `keyboardDidShow` handler at L1009–1022 so both call sites share it). `onRequestEnsureVisible` in `PhotosListMasonry` (L144) is best-effort and only scrolls when the element bottom exceeds the viewport bottom — safe to call repeatedly.
- Row layout: `inlineCommentInputRow` (`alignItems: 'center'`, `minHeight: 36`, pill `borderRadius: 25`) — bottom-align the controls (`alignItems: 'flex-end'` + a small bottom pad) so close/counter/send stay reachable as the pill grows; single-line look stays ~identical (minHeight governs).
- The masonry library auto-measures cell heights (commit `23494197`), so a growing card should re-measure via layout; confirm on device.
- Tests: new `src/components/Photo/__tests__/inline-comment-multiline.test.js` reusing the `comment-input-toggle.test.js` harness — assert `multiline` is set, no `onSubmitEditing`/`returnKeyType` props, and blur with non-empty text still calls `submitComment`. No existing test covers the Enter path (verified by grep).
- Spec docs: replace the "User submits inline comment via keyboard return key" scenarios in both specs with newline scenarios; add the multiline/growth requirement to `inline-comment-input/spec.md`.

## Verification

- RED first: write the new test against current code — the `multiline` and no-`onSubmitEditing` assertions must fail before the edit (proves the test is not vacuous).
- `npx jest --watchman=false src/components/Photo` — new test green; `comment-input-toggle.test.js` and `fab-wiring.test.js` stay green.
- `HOME="$TMPDIR" npx ts-standard src/components/Photo/index.js src/components/Photo/__tests__/inline-comment-multiline.test.js` — no new findings vs baseline (~600 pre-existing repo-wide).
- No theme-token or text-colour change → `npm run audit:theme` not required.
- Device smoke (user or simulator): type `line1<Enter>line2` in an expanded feed card — newline appears, nothing submits; tap send — comment posts once, input collapses; X — discards; whitespace-only + send — no submit.

## Plan Change Log

- 2026-12-30: Built on `feat/comment-multiline-enter` (from `main` @ d7d59351). Deviations/decisions:
  - **Border-box height fix (implementation discovery):** RN `height` includes padding, but Android's `contentSize.height` excludes the input's own `paddingVertical: 4` — a naive `height = contentSize.height` would clip ~8px of text. Added shared constant `inlineCommentInputPaddingY` used by both the style and the height calculation. iOS keeps native auto-growth (no explicit height).
  - **Ruling:** row controls bottom-aligned (`alignItems: 'flex-end'`) so close/counter/send stay reachable as the pill grows — standard composer pattern; costs a few px of vertical shift in the single-line look.
  - Extracted `ensureCommentInputVisible()` helper shared by the `keyboardDidShow` listener and the new `onContentSizeChange` (REQ-04); keyboard top cached in `lastKeyboardTopRef`, falls back to container-bottom scrolling when absent.
  - Removed the dead `onSubmitEditing`/`returnKeyType='send'` block (Enter never fires it on multiline inputs); submission is exclusively the blur path now.
  - Reset `commentInputHeight` to 0 on cancel and blur-submit so a reopened input starts fresh.
  - Updated both behaviour specs that mandated Enter-submits (`docs/specs/inline-comment-input/spec.md`, `docs/specs/comments/spec.md`).
  - Environment: Node.js was missing in the build environment; installed user-level Node v22.24.0 (`~/.local/node-v22`, symlinked into `~/.local/bin`) to run jest/lint. No repo impact.
  - Pre-existing unrelated failure: `src/screens/PhotosList/upload/__tests__/queueWriteLock.test.js` ("keeps the write lock usable after a throwing mutation") fails identically at baseline (verified via stash). Not touched.
  - Live device smoke: NOT VERIFIED in session (no iOS simulator/dev-client build available); manual steps recorded in the result file.
  - Post-review fix (medium two-pass review, 1 Low finding): rewrote the stale "User taps outside the inline input" scenario in `docs/specs/inline-comment-input/spec.md` — it promised blur preserves text, while the code (both baseline and now) submits on blur with non-empty text. Scenario now matches reality (non-empty blur submits + collapses; empty blur keeps the row open).