---
title: 'Fix feed state after comment add/delete: SearchFab visibility and thumb latest comment'
type: bugfix
ticket: ''
created: '2026-12-15'
status: built
baseline_revision: 'd33692f6caf4fc6f6aae4b871ac9a7b0a296b525'
route: oneshot
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - docs/specs/fab-visibility-control/spec.md
  - docs/specs/thumb-comment-section/spec.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Success signal: after adding or deleting a comment on a feed photo, the SearchFab is visible and tappable again, and the collapsed thumb's comment line shows the most recent comment (or no comment section when none remain).

**Problem:** Two defects in the feed's comment flow.
1. SearchFab never returns after comment editing: `Photo` (`src/components/Photo/index.js`, ~line 622) notifies the screen via `useEffect(() => onCommentInputToggle(showCommentInput), [showCommentInput, onCommentInputToggle])` with **no unmount cleanup**. When an expanded photo unmounts while its comment input is open (card collapsed, masonry cell recycled, photo deleted mid-edit), `PhotosList.isCommentEditing` stays `true` forever and SearchFab stays faded out with `pointerEvents='none'` (spec: docs/specs/fab-visibility-control).
2. Thumb shows the wrong comment after add/delete: the backend returns comments **oldest-first** (`ORDER BY "createdAt"` ASC in `../WiSaw.cdk/lambda-fns/controllers/photos/_getComments.ts`; the backend's own `lastComment` column is newest, per `_updateLastComment.ts`), but `useFeedLoader`'s photo-refresh handler (`src/hooks/useFeedLoader.js`, ~line 133) sets `lastComment: updated.comments?.[0]?.comment` — the **oldest** comment. `ExpandableThumb` renders `item.lastComment` (spec: docs/specs/thumb-comment-section).

**Approach:** (1) Add effect cleanup in `Photo` that reports `false` when the notifier goes away, so the screen can never keep a stale editing flag. (2) In the refresh handler, take the newest comment (last element of the ascending array) and re-freeze the updated photo with `createFrozenPhoto` (the raw `{...p}` spread currently drops the seal/read-only flag). (3) Regression tests: extend `src/hooks/__tests__/useFeedLoader.test.js` for the refresh handler; add a focused `Photo` component test for the notify/unmount contract (mock-heavy; if mounting proves too brittle, record manual verification in Implementation Notes instead).

</frozen-after-approval>

## Implementation Notes

Oneshot: two small fixes in the same comment-refresh flow, reported together by the user; each is a few lines plus a regression test.

- User directed the work to land on `main` directly, overriding the usual `feat/<slug>` branch + PR policy (AGENTS.md). Recorded here as an approved deviation.
- Cleanup also fires on effect re-runs (`showCommentInput` true↔false): cleanup(false) then effect(newVal) are batched in the same commit, so the parent's final state is always `newVal` — no flicker, no stuck state.
- Files changed: `src/components/Photo/index.js` (unmount cleanup in the notify effect), `src/hooks/useFeedLoader.js` (newest-comment mapping + `createFrozenPhoto` re-freeze; the raw `{...p}` spread previously dropped the seal/read-only flag). Tests: `src/hooks/__tests__/useFeedLoader.test.js` (+4), new `src/components/Photo/__tests__/comment-input-toggle.test.js` (+2).
- Decision: replaced the refresh handler's dynamic `import()` with a lazy `require` at call time. Native `import()` throws under jest's CJS sandbox ("A dynamic import callback was invoked without --experimental-vm-modules") and `jest.mock` cannot intercept it, so the handler was untestable as written. No real circular dependency exists (`Photo/reducer.js` transitively imports nothing that reaches `useFeedLoader`), and `Photo/index.js` already imports the module statically, so Metro runtime behavior is unchanged. Precedent for call-time `require`: `src/utils/showErrorToast.js:133`.
- Both fixes verified red→green: reverting only the ordering line fails the newest-comment test; removing only the cleanup fails the unmount test.
- Pre-existing, unrelated: `src/screens/PhotosList/upload/__tests__/queueWriteLock.test.js` ("keeps the write lock usable after a throwing mutation") fails on baseline `d33692f6` too — not caused by this change, out of scope.
- Lint: only the 7 pre-existing `no-unused-vars` findings in `Photo/index.js` remain (lines untouched by this change). `npm run audit:theme` exits 0.

## Plan Change Log

## Review Triage Log

Quick lens (1 pass, 4 findings; counts: high 0 / medium 2 / low 1 / false 1):

1. **Stale comments describing the removed dynamic `import()`** (test file, jest.mock + emitAndFlush comments) — verdict: low, real; the diff replaced `import()` with a call-time `require`, so both comments described a deleted mechanism. Patched: comments now describe the require-based chain.
2. **Leaked test mounts share the module-global refresh bus** — verdict: medium, real; `renderLoader` never unmounts, `photoRefreshBus` listeners accumulate, and all four refresh tests used photo id `1`, so stale listeners fired against the shared `getPhotoDetails` mock. Patched: each refresh test now uses a unique photo id (11–14) — a leaked listener only acts when it finds the emitted id in its own stale `photosList`, so leaked listeners are inert and mock call counts stay accurate; the Photo test file also unmounts its renderer after test 1.
3. **Close/dismiss notification path untested** — verdict: medium, real; the spec's "Photo notifies screen of comment input close" scenario (cancel button / post-submit collapse) and the re-run batching claim had no assertion. Patched: new test presses the cancel button (the only `hitSlop` TouchableOpacity in the tree) after opening the input and asserts the parent's last notification is `false`.
4. **Uncommitted work on `main` against branch policy** — verdict: false; the override is genuine — the user's explicit instruction in this session was "do the fix on main" (conversation history, not just the plan file). The deviation is recorded in Implementation Notes; commit proceeds on `main` per that instruction, no push.

## Verification

**Commands:**
- `npx jest --watchman=false src/hooks/__tests__/useFeedLoader.test.js src/components/Photo/__tests__` -- expected: all pass, including new refresh-ordering and comment-input-toggle cases
- `HOME="$TMPDIR" npx ts-standard src/components/Photo/index.js src/hooks/useFeedLoader.js src/hooks/__tests__/useFeedLoader.test.js` -- expected: no new findings beyond the ~600-finding repo baseline
- `npm run audit:theme` -- expected: unchanged (no theme-token changes; run only if touched files shift)