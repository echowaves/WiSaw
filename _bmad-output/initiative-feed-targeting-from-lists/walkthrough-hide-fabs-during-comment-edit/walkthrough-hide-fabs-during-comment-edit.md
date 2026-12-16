# Walkthrough: d3b3b1ec — hide both feed FABs while the comment input is open (main)

Target: commit `d3b3b1ec` on `main` in WiSaw — `fix(feed): hide FeedModeToggleFAB alongside SearchFab while comment input is open` (6 files, +201/−14; product code is 19 lines across two files, plus 95 lines of component test, a spec update, and the plan record).

Review complete — user called wrap-up after Block 3 was presented; remaining blocks closed with it. Commits under review: `d3b3b1ec` (the change) + `daae8e85` (formal-review patches), both on `main`, not pushed.

## Block 1 — Intent [x] done

From the plan's frozen Intent section ([plan-hide-fabs-during-comment-edit.md](../plan-hide-fabs-during-comment-edit.md), written from the user's chat request during the build session, with one decision renegotiated mid-build):

> Success signal: on the feed, when the comment input opens for editing, both FABs (search + feed-mode toggle) are hidden and unresponsive; when the comment is added or the field is left, both fade back in.
>
> **Problem:** When the comment input opens, only `SearchFab` hides (fades out, `pointerEvents='none'`); `FeedModeToggleFAB` stays visible — and slides up over the keyboard — so the two FABs behave inconsistently during comment editing.
>
> **Approach:** Give `FeedModeToggleFAB` the same `isCommentEditing` hide treatment as `SearchFab` and pass the existing `isCommentEditing` state from `PhotosList` to it, so both FABs share one visibility flag driven by the comment-input lifecycle.
>
> Decision (user, 2026-12-15): the FABs stay hidden for the whole time the comment input is open — including a blur with empty text, where the input row remains open — and return only when it closes (comment added, cancelled with X, or blur-submitted).

Source: plan file intent + the user's chat instructions; no ticket covers this target. The user also directed "stay on main" — a recorded deviation from the branch policy.

Device smoke (2026-12-15, user): every checklist item matches — both FABs hide together on open, stay hidden through an empty-text blur, return together on send and on cancel, the fade and keyboard slide behave, and the hidden FABs are not focusable.

## Block 2 — Broad strokes [x] done

What the change is, top level: one screen-level flag (`isCommentEditing`) already hid SearchFab; this change teaches `FeedModeToggleFAB` the identical hide treatment and wires the same flag to it, so both FABs move as one. Five entry points, in the order a reviewer new to the codebase should open them (ordering refined by a second-opinion pass, which put the flag's source of truth first and added the spec):

1. **Source of truth** — [src/screens/PhotosList/index.js:183](../../../src/screens/PhotosList/index.js): the screen owns `isCommentEditing`, receives `onCommentInputToggle` from the masonry (:511), and passes the flag to both FABs (:517, :529) — main-feed branch only, the only one rendering a comment input. Without this, the FAB props are mysterious.
2. **The change itself** — [src/components/FeedModeToggleFAB/index.js:35](../../../src/components/FeedModeToggleFAB/index.js): the `isCommentEditing` prop drives a spring opacity fade plus touch and accessibility-tree gating on the wrapper.
3. **The mirrored pattern** — [src/components/SearchFab/index.js:62](../../../src/components/SearchFab/index.js): the shipped treatment the new FAB copies line-for-line; reading both side by side verifies the contracts are truly identical, a11y lines included.
4. **The "why"** — [docs/specs/fab-visibility-control/spec.md](../../../docs/specs/fab-visibility-control/spec.md): records the ratified decisions — empty-text blur keeps the FABs hidden, the a11y clause, and the single-flag known limitation.
5. **The regression guard** — [src/screens/PhotosList/__tests__/fab-wiring.test.js](../../../src/screens/PhotosList/__tests__/fab-wiring.test.js): renders the screen and pins the flag on both FABs — if the wiring breaks, this is what fails; the two component `visibility.test.js` files cover the mirrored hide/show/a11y contract.

## Block 3 — Slice: the hide mechanism [x] done

Mechanism: the component takes `isCommentEditing` (default `false`). A Reanimated worklet springs the wrapper's opacity between 1 and 0 — the same constants SearchFab uses (damping 15, stiffness 120) — and the wrapper's `pointerEvents` flips between `'box-none'` and `'none'` so a hidden FAB cannot be tapped. The follow-up patch round (`daae8e85`) added the accessibility gating: `accessibilityElementsHidden` + `importantForAccessibility='no-hide-descendants'` while hidden, so "hidden and unresponsive" also holds for VoiceOver/TalkBack — applied identically to both FABs. The whole treatment mirrors SearchFab line-for-line; that mirroring is the "consistently" the user asked for. Keyboard-slide behavior is untouched: the FAB still rides above the keyboard, just invisible, untouchable, and a11y-invisible while editing.

Places: the prop ([src/components/FeedModeToggleFAB/index.js:22](../../../src/components/FeedModeToggleFAB/index.js)); the fade ([src/components/FeedModeToggleFAB/index.js:37-41](../../../src/components/FeedModeToggleFAB/index.js)); the wrapper gating — touch + a11y ([src/components/FeedModeToggleFAB/index.js:56-60](../../../src/components/FeedModeToggleFAB/index.js)); the mirrored source ([src/components/SearchFab/index.js:63-67](../../../src/components/SearchFab/index.js), [:107-111](../../../src/components/SearchFab/index.js)).

## Block 4 — Slice: flag wiring and the comment-input lifecycle [x] done

Mechanism: the flag is the screen-level `isCommentEditing` `useState` in PhotosList — unchanged by this commit, which only adds one prop pass-through. `Photo` reports comment-input open/close through an effect keyed on `[showCommentInput, onCommentInputToggle]` with unmount cleanup — the contract fixed in `233e3d96`, untouched here. Open = tapping "Add Comment" (the input auto-focuses); close = cancel X, send-key submit, or blur-with-text submit. A blur with empty text early-returns and keeps the input row open, so the flag stays true and both FABs stay hidden — the user's Option A decision. Known limitation (deferred, recorded): the flag is one boolean — with two photos' inputs open at once (open A, blur it empty, open B), closing B clears the flag and both FABs return while A's row is still open.

Places: flag holder and pass-throughs ([src/screens/PhotosList/index.js:183](../../../src/screens/PhotosList/index.js), [:511](../../../src/screens/PhotosList/index.js), [:517](../../../src/screens/PhotosList/index.js), [:529](../../../src/screens/PhotosList/index.js)); the notify effect ([src/components/Photo/index.js:623-636](../../../src/components/Photo/index.js)); open/close paths ([src/components/Photo/index.js:1007](../../../src/components/Photo/index.js), [:911-913](../../../src/components/Photo/index.js), [:928-956](../../../src/components/Photo/index.js), [:957-982](../../../src/components/Photo/index.js)).

## Block 5 — Slice: tests [x] done

Coverage: three new tests — default visible and responsive (opacity 1, `pointerEvents='box-none'`); hidden while editing (opacity 0, `'none'`); back via an update when editing ends (opacity 1, `'box-none'`). The mocks resolve Reanimated worklets synchronously (`useAnimatedStyle: (fn) => fn()`, `withSpring` as identity), so assertions check the resolved style and pointer values, not animation internals. Verified red→green: with the component change stashed, all three fail. The existing Photo notify/unmount contract tests (3) stay green — 6/6 at commit; `ts-standard` clean on the changed files.

Places: [src/components/FeedModeToggleFAB/__tests__/visibility.test.js](../../../src/components/FeedModeToggleFAB/__tests__/visibility.test.js); the unchanged contract tests ([src/components/Photo/__tests__/comment-input-toggle.test.js](../../../src/components/Photo/__tests__/comment-input-toggle.test.js)).

## Block 6 — Periphery [x] done

- Spec now covers both FABs and documents the single-flag limitation: [docs/specs/fab-visibility-control/spec.md](../../../docs/specs/fab-visibility-control/spec.md).
- Plan record with quick-lens triage: [plan-hide-fabs-during-comment-edit.md](../plan-hide-fabs-during-comment-edit.md) — status `built`; 2 low findings (spec wording patched; fade-in touch window rejected as inherited from SearchFab's shipped pattern).
- Deferred entry for the single-flag multi-open limitation: [deferred-work.md](../deferred-work.md).
- Commit lands on `main` per explicit user direction (policy deviation recorded in the plan); not pushed.
