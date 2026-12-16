## Purpose

Define how the feed's floating action buttons — `SearchFab` and `FeedModeToggleFAB` — dynamically hide when comment input is active, preventing keyboard overlap and keeping the two FABs consistent.

## Requirements

### Requirement: FABs hide when comment input opens

The SearchFab and FeedModeToggleFAB components SHALL each hide (fade out with opacity transition) when the `isCommentEditing` prop is `true`. While hidden, each component SHALL become unresponsive to touch events and SHALL be removed from the accessibility tree (iOS `accessibilityElementsHidden`; Android `importantForAccessibility='no-hide-descendants'`). The FABs SHALL remain hidden while the screen-level comment-editing flag is true — including a blur with empty text, where the input row remains open — and SHALL return when the flag clears (comment submitted, cancelled, or blur-submitted). Note: the flag is a single screen-level boolean; if two comment inputs are open at once (a second photo's input opened after the first blurred empty), closing either one clears the flag and both FABs return while the other input stays open — a known limitation of the single-flag design.

#### Scenario: FABs hide when comment input opens

- **WHEN** `isCommentEditing` prop changes from `false` to `true`
- **THEN** both FABs' opacity animates to `0` and their `pointerEvents` are set so they no longer respond to touch (`'none'`)

#### Scenario: FABs show when comment input closes

- **WHEN** `isCommentEditing` prop changes from `true` to `false`
- **THEN** both FABs' opacity animates to `1` and their `pointerEvents` are restored (`'box-none'` on both wrappers)

#### Scenario: FABs remain visible when not editing

- **WHEN** a component mounts with `isCommentEditing` prop as `false` (default)
- **THEN** that FAB is fully visible and responsive

### Requirement: Parent screen manages comment editing state

The parent screen (PhotosList) SHALL manage an `isCommentEditing` boolean state and pass it to both SearchFab and FeedModeToggleFAB as a prop. The screen SHALL provide an `onCommentInputToggle` callback to child Photo components. This wiring applies to the branch that renders the comment input (the main feed); the empty-state and loading branches render both FABs without the prop, since no comment input exists there and the flag is always `false`.

#### Scenario: Screen initializes with editing state false

- **WHEN** screen mounts
- **THEN** `isCommentEditing` state is initialized to `false`

#### Scenario: Photo notifies screen of comment input open

- **WHEN** user taps to open comment input on a Photo component
- **THEN** Photo calls `onCommentInputToggle(true)` which updates screen state

#### Scenario: Photo notifies screen of comment input close

- **WHEN** user submits or dismisses comment input on a Photo component
- **THEN** Photo calls `onCommentInputToggle(false)` which updates screen state

#### Scenario: Photo unmounts while comment input is open

- **WHEN** a Photo with an open comment input unmounts (card collapsed, masonry cell recycled, photo deleted)
- **THEN** Photo calls `onCommentInputToggle(false)` via effect cleanup so the screen cannot keep a stale editing flag
