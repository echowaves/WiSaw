# Walkthrough: d3b3b1ec — hide both feed FABs while the comment input is open (main)

Target: commit `d3b3b1ec` on `main` in WiSaw — `fix(feed): hide FeedModeToggleFAB alongside SearchFab while comment input is open` (6 files, +201/−14; product code is 19 lines across two files, plus 95 lines of component test, a spec update, and the plan record).

Review in progress — Block 1 (Intent) is current; no block accepted yet. Nothing changed during review so far.

## Block 1 — Intent [ ] current

From the plan's frozen Intent section ([plan-hide-fabs-during-comment-edit.md](../plan-hide-fabs-during-comment-edit.md), written from the user's chat request during the build session, with one decision renegotiated mid-build):

> Success signal: on the feed, when the comment input opens for editing, both FABs (search + feed-mode toggle) are hidden and unresponsive; when the comment is added or the field is left, both fade back in.
>
> **Problem:** When the comment input opens, only `SearchFab` hides (fades out, `pointerEvents='none'`); `FeedModeToggleFAB` stays visible — and slides up over the keyboard — so the two FABs behave inconsistently during comment editing.
>
> **Approach:** Give `FeedModeToggleFAB` the same `isCommentEditing` hide treatment as `SearchFab` and pass the existing `isCommentEditing` state from `PhotosList` to it, so both FABs share one visibility flag driven by the comment-input lifecycle.
>
> Decision (user, 2026-12-15): the FABs stay hidden for the whole time the comment input is open — including a blur with empty text, where the input row remains open — and return only when it closes (comment added, cancelled with X, or blur-submitted).

Source: plan file intent + the user's chat instructions; no ticket covers this target. The user also directed "stay on main" — a recorded deviation from the branch policy.

## Block 2 — Broad strokes [ ] not visited

Four entry points, in the order a reader should open them:

1. **The new hide mechanism** — [src/components/FeedModeToggleFAB/index.js:35](../../../src/components/FeedModeToggleFAB/index.js): the toggle FAB gains an `isCommentEditing` prop that springs its wrapper to opacity 0 and disables touches.
2. **The wiring** — [src/screens/PhotosList/index.js:517](../../../src/screens/PhotosList/index.js): the screen passes its existing `isCommentEditing` flag to the toggle FAB (main-feed branch only).
3. **The mirrored pattern** — [src/components/SearchFab/index.js:62](../../../src/components/SearchFab/index.js): the already-shipped hide treatment this commit copies line-for-line; both FABs now share the one flag.
4. **The contract tests** — [src/components/FeedModeToggleFAB/__tests__/visibility.test.js](../../../src/components/FeedModeToggleFAB/__tests__/visibility.test.js): three cases — visible by default, hidden while editing, back when editing ends.

## Block 3 — Slice: the hide mechanism [ ] not visited

Mechanism: the component takes `isCommentEditing` (default `false`). A Reanimated worklet springs the wrapper's opacity between 1 and 0 — the same constants SearchFab uses (damping 15, stiffness 120) — and the wrapper's `pointerEvents` flips between `'box-none'` and `'none'` so a hidden FAB cannot be tapped. It mirrors SearchFab's treatment line-for-line; that mirroring is the "consistently" the user asked for. The keyboard-slide behavior is untouched: the FAB still rides above the keyboard, just invisible and untouchable while editing.

Places: the prop ([src/components/FeedModeToggleFAB/index.js:18-23](../../../src/components/FeedModeToggleFAB/index.js)); the fade and touch gating ([src/components/FeedModeToggleFAB/index.js:35-41](../../../src/components/FeedModeToggleFAB/index.js), [:50-56](../../../src/components/FeedModeToggleFAB/index.js)); the mirrored source ([src/components/SearchFab/index.js:62-67](../../../src/components/SearchFab/index.js), [:107](../../../src/components/SearchFab/index.js)).

## Block 4 — Slice: flag wiring and the comment-input lifecycle [ ] not visited

Mechanism: the flag is the screen-level `isCommentEditing` `useState` in PhotosList — unchanged by this commit, which only adds one prop pass-through. `Photo` reports comment-input open/close through an effect keyed on `[showCommentInput, onCommentInputToggle]` with unmount cleanup — the contract fixed in `233e3d96`, untouched here. Open = tapping "Add Comment" (the input auto-focuses); close = cancel X, send-key submit, or blur-with-text submit. A blur with empty text early-returns and keeps the input row open, so the flag stays true and both FABs stay hidden — the user's Option A decision. Known limitation (deferred, recorded): the flag is one boolean — with two photos' inputs open at once (open A, blur it empty, open B), closing B clears the flag and both FABs return while A's row is still open.

Places: flag holder and pass-throughs ([src/screens/PhotosList/index.js:183](../../../src/screens/PhotosList/index.js), [:511](../../../src/screens/PhotosList/index.js), [:517](../../../src/screens/PhotosList/index.js), [:529](../../../src/screens/PhotosList/index.js)); the notify effect ([src/components/Photo/index.js:623-636](../../../src/components/Photo/index.js)); open/close paths ([src/components/Photo/index.js:1007](../../../src/components/Photo/index.js), [:911-913](../../../src/components/Photo/index.js), [:928-956](../../../src/components/Photo/index.js), [:957-982](../../../src/components/Photo/index.js)).

## Block 5 — Slice: tests [ ] not visited

Coverage: three new tests — default visible and responsive (opacity 1, `pointerEvents='box-none'`); hidden while editing (opacity 0, `'none'`); back via an update when editing ends (opacity 1, `'box-none'`). The mocks resolve Reanimated worklets synchronously (`useAnimatedStyle: (fn) => fn()`, `withSpring` as identity), so assertions check the resolved style and pointer values, not animation internals. Verified red→green: with the component change stashed, all three fail. The existing Photo notify/unmount contract tests (3) stay green — 6/6 at commit; `ts-standard` clean on the changed files.

Places: [src/components/FeedModeToggleFAB/__tests__/visibility.test.js](../../../src/components/FeedModeToggleFAB/__tests__/visibility.test.js); the unchanged contract tests ([src/components/Photo/__tests__/comment-input-toggle.test.js](../../../src/components/Photo/__tests__/comment-input-toggle.test.js)).

## Block 6 — Periphery [ ] not visited

- Spec now covers both FABs and documents the single-flag limitation: [docs/specs/fab-visibility-control/spec.md](../../../docs/specs/fab-visibility-control/spec.md).
- Plan record with quick-lens triage: [plan-hide-fabs-during-comment-edit.md](../plan-hide-fabs-during-comment-edit.md) — status `built`; 2 low findings (spec wording patched; fade-in touch window rejected as inherited from SearchFab's shipped pattern).
- Deferred entry for the single-flag multi-open limitation: [deferred-work.md](../deferred-work.md).
- Commit lands on `main` per explicit user direction (policy deviation recorded in the plan); not pushed.
