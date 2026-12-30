# Inline Comment Input Specification

## Purpose
Provides inline comment composition within expanded masonry grid cards in embedded mode, replacing the modal navigation pattern for embedded photo contexts.
## Requirements
### Requirement: Inline comment composition in embedded mode
When the Photo component is rendered in embedded mode (`embedded === true`) within the masonry grid, the "Add Comment" action SHALL display an inline text input within the expanded card instead of navigating to the `/modal-input` route. The inline input SHALL appear in the same position as the "Add Comment" button, replacing it. The input row SHALL include a cancel button and a send button.

#### Scenario: User taps Add Comment in embedded mode
- **WHEN** the user taps "Add Comment" on an expanded photo in the masonry grid
- **THEN** the "Add Comment" button SHALL be replaced by a `TextInput` with a cancel button and a send button
- **THEN** the `TextInput` SHALL auto-focus and the keyboard SHALL open

#### Scenario: User submits inline comment via send button
- **WHEN** the user types a comment and taps the send button
- **THEN** the comment SHALL be submitted via `reducer.submitComment()` which waits for the backend mutation response
- **THEN** the real backend comment object SHALL be appended to the local `photoDetails.comments` state immediately upon mutation success
- **THEN** no optimistic/fake comment object SHALL be injected into state
- **THEN** a `photoRefreshBus` event SHALL be emitted with the photo's ID
- **THEN** the inline input SHALL collapse back to the "Add Comment" button

#### Scenario: User submits empty inline comment
- **WHEN** the user taps the send button without entering text
- **THEN** the comment SHALL NOT be submitted
- **THEN** the inline input SHALL remain active

#### Scenario: User cancels inline comment via cancel button
- **WHEN** the user taps the cancel button (X icon) in the input row
- **THEN** the inline input SHALL collapse back to the "Add Comment" button
- **THEN** any unsent text SHALL be discarded

#### Scenario: Close button position
- **WHEN** the inline comment input is displayed
- **THEN** the close button (X) appears before the text input field
- **AND** the send button appears after the text input field

#### Scenario: User taps outside the inline input
- **WHEN** the user taps outside the inline input causing the TextInput to lose focus
- **THEN** the keyboard SHALL dismiss
- **AND** IF the text is non-empty THEN the comment SHALL be submitted and the row SHALL collapse back to the "Add Comment" button (same path as "Blur dismisses keyboard and submits comment")
- **AND** IF the text is empty THEN the row SHALL remain open with the input still active

#### Scenario: Send button tap does not race with blur
- **WHEN** the user taps the send button and the TextInput loses focus
- **THEN** the send handler SHALL complete before any dismiss logic runs
- **THEN** the comment SHALL be submitted successfully

#### Scenario: Non-embedded mode uses modal
- **WHEN** the user taps "Add Comment" on a Photo rendered with `embedded === false`
- **THEN** the system SHALL navigate to the `/modal-input` route as before

#### Scenario: Keyboard scrolls input into view
- **WHEN** the inline input appears and the keyboard rises
- **THEN** the component SHALL register a one-shot `Keyboard.addListener('keyboardDidShow')` listener
- **THEN** inside the listener callback, the input SHALL be measured via `measureInWindow` and compared against `e.endCoordinates.screenY` (the keyboard's top edge)
- **THEN** if the input bottom exceeds the keyboard top, `onRequestEnsureVisible` SHALL be called with the `keyboardTop` value
- **THEN** the masonry list SHALL use `keyboardTop` as the viewport bottom boundary for scroll offset calculation
- **THEN** the listener SHALL be removed after firing once

### Requirement: Multi-line composition

The inline comment input SHALL be a multiline `TextInput`: the return key SHALL insert a newline instead of submitting, and submission SHALL happen only via the send button (the blur path). The input row SHALL grow with the typed lines — on Android the `TextInput` height SHALL be driven by `onContentSizeChange`, because Android does not auto-grow multiline inputs — and the row SHALL stay visible above the keyboard by re-running the ensure-visible measurement when the content grows.

#### Scenario: User presses the return key while composing

- **WHEN** the user types a comment and presses the return/Enter key on the keyboard
- **THEN** the input SHALL insert a newline at the caret
- **AND** the comment SHALL NOT be submitted

#### Scenario: Growing input stays above the keyboard

- **WHEN** typed lines make the input row taller than the space above the keyboard
- **THEN** the component SHALL re-run the `measureInWindow` + `onRequestEnsureVisible` measurement on content-size change
- **AND** the masonry list SHALL scroll the row into view when its bottom exceeds the viewport bottom

### Requirement: Inline input height recalculation
When the inline comment input appears or disappears, the expanded masonry cell SHALL recalculate its height to accommodate the content change.

#### Scenario: Input appears and cell grows
- **WHEN** the inline comment input is shown
- **THEN** `scheduleHeightRecalc()` SHALL fire and the masonry cell SHALL grow to fit the input

#### Scenario: Input hides and cell shrinks
- **WHEN** the inline comment input is hidden (after submit or dismiss)
- **THEN** `scheduleHeightRecalc()` SHALL fire and the masonry cell SHALL shrink to remove the input space

### Requirement: Frozen wave comment lock
The inline comment input SHALL respect wave freeze state, matching the existing modal behavior.

#### Scenario: Wave is frozen for non-owner
- **WHEN** the user taps "Add Comment" on a photo in a frozen wave and the user is not the wave owner
- **THEN** a toast SHALL display "Comments are locked for frozen waves"
- **THEN** the inline input SHALL NOT appear

### Requirement: Send button disabled state

The send button SHALL be disabled when the text input is empty. When the text input is focused (keyboard visible) and the user taps the send button, the comment SHALL be submitted on the first tap without requiring a second tap.

#### Scenario: Send button disabled when input is empty

- **WHEN** the text input is empty
- **THEN** the send button is disabled (opacity 0.4)
- **AND** the close button remains enabled

#### Scenario: Send button submits on first tap with keyboard visible

- **WHEN** the user types a comment and the keyboard is visible
- **AND** the user taps the send button
- **THEN** the comment SHALL be submitted on the first tap
- **AND** the keyboard SHALL dismiss
- **AND** the inline input SHALL collapse back to the "Add Comment" button
- **AND** no second tap SHALL be required

#### Scenario: Blur dismisses keyboard and submits comment

- **WHEN** the user has typed a comment and the text input is focused
- **AND** the text input loses focus (e.g., by tapping the send button)
- **THEN** the keyboard SHALL dismiss
- **THEN** the comment SHALL be submitted if the text is non-empty
- **AND** the inline input SHALL collapse back to the "Add Comment" button

#### Scenario: Cancel button prevents submission

- **WHEN** the user taps the cancel button
- **THEN** the inline input SHALL collapse without submitting any comment
- **AND** the text input text SHALL be cleared

### Requirement: Character counter display

The inline comment input row SHALL display a character counter showing the number of remaining characters available before reaching the 140-character limit. The counter SHALL be visible whenever the inline input is active.

#### Scenario: Counter shows full character budget when input is empty

- **WHEN** the inline comment input is shown and no text has been entered
- **THEN** the counter SHALL display "140"

#### Scenario: Counter decrements as user types

- **WHEN** the user types text in the inline comment input
- **THEN** the counter SHALL display the remaining characters (140 minus the number of characters typed)
- **AND** the counter SHALL update on every keystroke

#### Scenario: Counter stops at zero

- **WHEN** the user has typed 140 characters
- **THEN** the counter SHALL display "0"
- **AND** no additional characters SHALL be accepted

#### Scenario: Counter is positioned between input and send button

- **WHEN** the inline comment input row is displayed
- **THEN** the counter SHALL appear between the text input field and the send button
- **AND** the close button SHALL remain on the far left

#### Scenario: Character limit is enforced via TextInput maxLength

- **WHEN** the TextInput in the inline comment input receives user input
- **THEN** it SHALL use `maxLength={140}` to prevent input beyond the limit

#### Scenario: Input text is truncated on change

- **WHEN** the `onChangeText` handler is invoked
- **THEN** the input value SHALL be sliced to a maximum of 140 characters before being stored in state

#### Scenario: Both inputs share the same limit value

- **WHEN** a user starts a comment in the inline input and another in the modal input
- **THEN** both SHALL allow exactly 140 characters of input
- **AND** both SHALL display the same counter format (remaining characters)

