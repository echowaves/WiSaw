---
title: 'Hide both feed FABs while the comment input is open'
type: feature
ticket: ''
created: '2026-12-15'
status: built
baseline_revision: '3886387cc21bb407d7af8cf59c87e6de57942142'
route: oneshot
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - docs/specs/fab-visibility-control/spec.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Success signal: on the feed, when the comment input opens for editing, both FABs (search + feed-mode toggle) are hidden and unresponsive; when the comment is added or the field is left, both fade back in.

**Problem:** When the comment input opens, only `SearchFab` hides (fades out, `pointerEvents='none'`); `FeedModeToggleFAB` stays visible — and slides up over the keyboard — so the two FABs behave inconsistently during comment editing.

**Approach:** Give `FeedModeToggleFAB` the same `isCommentEditing` hide treatment as `SearchFab` and pass the existing `isCommentEditing` state from `PhotosList` to it, so both FABs share one visibility flag driven by the comment-input lifecycle. Decision (2026-12-15, user): the FABs stay hidden for the whole time the comment input is open — including a blur with empty text, where the input row stays open — and return only when it closes (comment added, cancelled with X, or blur-submitted).

</frozen-after-approval>

## Implementation Notes

Oneshot: ~15 lines in `FeedModeToggleFAB` plus one prop in `PhotosList` plus one new test file; visual-only, single screen, low risk. User directed "stay on main" (2026-12-15) — recorded as an approved deviation from the `feat/<slug>` branch + PR policy (AGENTS.md), same as `plan-fix-comment-refresh-ui`. Commit on `main`, no push.

Investigation digest (baseline 3886387c):

- `src/screens/PhotosList/index.js:183` — `isCommentEditing` state; `:511` passes `onCommentInputToggle={setIsCommentEditing}` into `PhotosListMasonry` (→ `Photo`); `:528` passes the flag to `SearchFab`. Main feed branch only: the empty/loading branches (`:701-715`, `:752-767`) render no comment input, so leave them untouched.
- `src/components/SearchFab/index.js:62-67,107` — the hide pattern to mirror: spring opacity 0/1 driven by `isCommentEditing`, wrapper `pointerEvents` `'none'` / `'box-none'`.
- `src/components/FeedModeToggleFAB/index.js` — no comment-editing awareness; wrapper render `:39-45`, keyboard slide `:25-31`. Add an `isCommentEditing = false` prop with the same animated visibility + `pointerEvents`. Keep the keyboard slide as-is (harmless while faded).
- `src/components/Photo/index.js` — comment-input lifecycle: open `:1007` (autoFocus); notify effect with unmount cleanup `:623-636` (contract already tested — do not change); close paths: cancel-X `:911-913`, send-key submit `:928-956`, blur-with-text auto-submit `:957-982`; blur-empty early return `:958` keeps the input open — the Open Question 1 case. Under option A, no `Photo` change is needed.
- Tests: `src/components/Photo/__tests__/comment-input-toggle.test.js` covers the notify/unmount contract and must stay green. `FeedModeToggleFAB` has no tests; a focused component test needs `react-native-reanimated` mocked (`useAnimatedStyle: (fn) => fn()`, `withSpring: (v) => v`, `interpolate: (v) => v`, default export → host component) plus `react-native-keyboard-controller`, `jotai`, `expo-haptics`, ionicons mocks — all trivial.
- Spec: `docs/specs/fab-visibility-control/spec.md` covers SearchFab only — update it to cover both FABs so the reference matches the new behavior.
- Do not touch: `PhotosListEmptyState` (unused dead code), the Photo notify contract, the FAB keyboard-slide behavior, the other two PhotosList render branches.

Implementation (2026-12-15):

- Files changed: `src/components/FeedModeToggleFAB/index.js` (new `isCommentEditing = false` prop; spring opacity fade + `pointerEvents` wrapper gating, mirroring SearchFab's pattern including `'box-none'` restore), `src/screens/PhotosList/index.js` (one prop on the main-feed `FeedModeToggleFAB`), `docs/specs/fab-visibility-control/spec.md` (rewritten to cover both FABs; records the stay-hidden-while-open decision and the unmount-cleanup scenario), new `src/components/FeedModeToggleFAB/__tests__/visibility.test.js` (+3).
- Test mocks reanimated worklets synchronously (`useAnimatedStyle: (fn) => fn()`, `withSpring: (v) => v`), so assertions check the resolved opacity/pointerEvents contract without animation internals.
- Red→green verified: with the component change stashed, all 3 new tests fail; restored, 6/6 pass (3 new + 3 existing Photo toggle tests).
- Lint: `ts-standard` clean on both changed source files and the test; the 5 `PhotosList/index.js` findings are pre-existing on untouched lines (4, 200–203, 426).
- `npm run audit:theme` not run: no theme tokens touched.
- Review follow-ups (formal review, 2026-12-15): (F4) the digest's "Open Question 1" / "option A" refer to the resolved open question — the user chose the minimal option (FABs stay hidden while the input is open, including empty blur); the Open Questions section was deleted after the decision was folded into Intent. (F6) the digest's "open `:1007` (autoFocus)" is loose: `:1007` is the open trigger (`setShowCommentInput(true)`); the `autoFocus` prop is at `:926`.

## Plan Change Log

## Review Triage Log

Quick lens (1 pass, 2 findings; counts: high 0 / medium 0 / low 2 / false 0):

1. **Single shared `isCommentEditing` boolean can bring both FABs back while another photo's comment input is still open; the new spec wording over-promised ("stay hidden for the whole time the comment input is open")** — verdict: low, real. Reachability verified: `Photo/index.js:1346` renders the add-comment row on every card, `:958` empty-blur early-return keeps the first input open, `PhotosList/index.js:183` is one screen-level flag. The behavior is pre-existing (SearchFab behaved identically before this change; the diff touches no Photo/plumbing code) → recorded in `deferred-work.md` (a refcount or "any input open" state would fix it). The over-promising sentence was introduced by this diff's spec rewrite → patched: reworded to flag-level semantics and documented the multi-open case as a known limitation of the single-flag design.
2. **`pointerEvents` is re-enabled instantly while the fade-in spring is still at opacity ~0 (~300 ms window where the FAB is invisible but tappable)** — verdict: low, rejected. Inherited verbatim from SearchFab's shipped pattern (`SearchFab/index.js:107` — same window there); a proper fix needs animation-completion wiring in both FABs (more than a simple correction), and changing only the new one would break the consistency this change establishes. Rarely hit in normal use (requires a tap on the FAB during the fade-in right after closing comment editing).

## Verification

**Commands:**

- `npx jest --watchman=false src/components/FeedModeToggleFAB src/components/Photo/__tests__` -- expected: all pass, including new FeedModeToggleFAB cases (wrapper opacity 0 + `pointerEvents='none'` when `isCommentEditing`, 1 + `'box-none'` otherwise)
- `HOME="$TMPDIR" npx ts-standard src/components/FeedModeToggleFAB/index.js src/screens/PhotosList/index.js src/components/FeedModeToggleFAB/__tests__/` -- expected: no new findings beyond the ~600-finding repo baseline
- `npm run audit:theme` -- not required: no theme-token changes

## Code Review

### 2026-12-15

**Code review complete.** 2 `decision-needed`, 4 `patch`, 0 `defer`, 7 rejected. Formal four-lens review (blind-hunter, edge-case-hunter, verification-gap, intent-alignment) of commit `d3b3b1ec`, run as the walkthrough's *formal review* move; diff source: plan baseline `3886387c`. 16 raw findings normalized, verified, and grouped into 6; triage file: `/private/var/folders/gq/zxnwqjwd75d_2rhgbzzc_0n00000gn/T/opencode/code-review-d3b3b1ec-triage.md`.

- [x] [Review][Patch] Hidden FABs stay focusable/activatable for screen readers [src/components/FeedModeToggleFAB/index.js:56, src/components/SearchFab/index.js:107] — resolved from decision 2026-12-15 (user: patch both FABs now): gate `accessibilityElementsHidden` + `importantForAccessibility` on the hidden state in both FABs, so "hidden and unresponsive" also holds for VoiceOver/TalkBack.
- [x] [Review][Decision] No device verification recorded for a visual-only change [Verification section] — resolved 2026-12-15 (user: smoke-test now): user ran the device checklist, all checks match; outcome recorded in the walkthrough log.
- [x] [Review][Patch] No screen-level test observes the flag wiring [src/screens/PhotosList/index.js:517]
- [x] [Review][Patch] Spec SHALL lacks a branch carve-out [docs/specs/fab-visibility-control/spec.md:28]
- [x] [Review][Patch] Dangling decision references in the plan ["Open Question 1"/"option A" at :40]
- [x] [Review][Patch] Doc hygiene: trailing newlines + loose citation [plan EOF + :40, spec EOF]

#### Rejected

- Fade-in touch window (R1/R3, edge-case-hunter+intent-alignment) — low, rejected: ~300ms window on a moving target, one recoverable toggle; the proper fix (touch re-enable on animation completion) spans both FABs — more than a direct correction.
- Plan Change Log empty despite deviation (R9, blind-hunter) — false: the deviation is recorded in Implementation Notes per precedent (`plan-fix-comment-refresh-ui` did the same), user-directed rather than silent; the template scopes Plan Change Log to review-loop amendments.
- Reanimated mock unfaithful (R10, blind-hunter) — low, rejected: no current assertion depends on the fabricated values; a missing hook fails loudly for future users; a faithful-range mock adds complexity.
- Style lookup fragile (R11, blind-hunter) — false: reordering fails loudly on `undefined.opacity`; `keyboardStyle` has no `opacity` key, so the false-pass scenario is disproven.
- No keyboard+editing combination test (R12, blind-hunter) — false: the two animated styles are independent with no coupled behavior; real keyboard interaction needs a device, not a mock.
- Limitation as prose not scenario (R13, blind-hunter) — low, rejected: the note is clear in place and cross-recorded in deferred-work.md; reformatting adds a scenario without adding executable verification.
- Spec does not pin spring params (R14, blind-hunter) — low, rejected: the spec is behavior-level by convention (the original SearchFab spec never pinned params); naming constants invites spec/code drift.
