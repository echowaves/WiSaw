---
name: "WiSaw — Multi-Wave Capture (epic delta)"
description: "Net-new tokens and component specs for the multi-wave capture epic, as a delta over WiSaw's shipped LIGHT_THEME / DARK_THEME tables (src/theme/sharedStyles.js)."
status: final
updated: "2027-01-01"
sources:
  - "EXPERIENCE.md"
  - "../epic-multi-wave-capture.md"
---

# WiSaw — Multi-Wave Capture · DESIGN.md (epic delta)

> No parent `ux-system` DESIGN.md exists, so this run carries the epic's visual deltas. WiSaw ships a settled design language: token access via `getTheme(isDark)` over `LIGHT_THEME`/`DARK_THEME`, brand `MAIN_COLOR` `#EA5E3D`, bottom-sheet modals, and the `WaveCard` + `WavePhotoStrip` list pattern. **This document specifies only the epic's net-new tokens and components; everything inherited is referenced by theme-key name, never restated.** Every new token lands in **both** theme tables — `npm run audit:theme` gates contrast and one-sided tokens.

## Brand & Style

Inherited, unchanged: a calm, water-and-waves social app; warm brand orange on neutral surfaces; status colors carry meaning and clear AA contrast on every surface in both modes. The epic adds **no brand-level changes** — it extends the existing status vocabulary (frozen already reads `STATUS_INFO` blue) and the bottom-sheet idiom.

## Colors

### Inherited (referenced by theme key — do not redeclare)

`MAIN_COLOR` `#EA5E3D` (brand/primary), `CARD_BACKGROUND`, `BACKGROUND`, `TEXT_PRIMARY`, `TEXT_SECONDARY`, `TEXT_DISABLED`, `BORDER_LIGHT`, `CARD_BORDER`, `INTERACTIVE_PRIMARY`, `INTERACTIVE_SECONDARY`, `SURFACE`, `STATUS_INFO` + `STATUS_INFO_BACKGROUND` (frozen), `STATUS_EDIT` (green), `STATUS_ERROR` + `STATUS_ERROR_BACKGROUND/BORDER` (destructive), `STATUS_CAUTION`, `STATUS_SUCCESS` + `STATUS_SUCCESS_BACKGROUND/BORDER`, `TEXT_ON_PRIMARY`.

### Net-new tokens (add to BOTH `LIGHT_THEME` and `DARK_THEME`)

| Token | Light | Dark | Purpose |
|---|---|---|---|
| `STATUS_EDIT_BACKGROUND` | `rgba(21, 128, 61, 0.12)` | `rgba(48, 209, 88, 0.2)` | Tint behind the **Pinned** lifecycle chip — mirrors the existing `STATUS_*_BACKGROUND` pattern for the green `STATUS_EDIT` foreground, which previously had no background token. |

That is the only net-new token. The **Unpinned** chip and **AUTO** class marker reuse `TEXT_SECONDARY` / `BORDER_LIGHT` / `BACKGROUND_DISABLED`; the **frozen** chip reuses `STATUS_INFO` / `STATUS_INFO_BACKGROUND`; the count badge reuses `SURFACE` + `INTERACTIVE_PRIMARY`.

### Status palette mapping (one derived status display — REQ-35)

| Element | Foreground | Background | Icon | Reads as |
|---|---|---|---|---|
| Class marker **AUTO** | `TEXT_SECONDARY` | transparent + 1px `BORDER_LIGHT` | — (text-only) | "system-owned wave" — quiet, structural |
| Lifecycle **Frozen** | `STATUS_INFO` | `STATUS_INFO_BACKGROUND` | snowflake | closed / immutable (matches the shipped frozen banner + snowflake) |
| Lifecycle **Pinned** | `STATUS_EDIT` | `STATUS_EDIT_BACKGROUND` | pin | active capture target |
| Lifecycle **Unpinned** | `TEXT_SECONDARY` | transparent + 1px `BORDER_LIGHT` | circle-outline | idle — the quietest chip, since most waves are unpinned |

Precedence when deriving the single lifecycle chip: **Frozen > Pinned > Unpinned**. A wave shows the class marker (only if auto) plus exactly one lifecycle chip — never two lifecycle chips.

## Components

Token references are theme keys resolved via `getTheme(isDark)`. Sizes are the shipped scale (chips 10–11px semibold, 2px/6px padding, 6px radius; tap targets ≥ 44pt/48dp).

### Status display (`WaveCard` extension)

- **Anatomy:** class marker chip (auto waves only) + one lifecycle chip, placed in the card's name/meta row beside the existing role badge.
- **States:** inherits the chip palette above. The shipped frozen snowflake icon is currently hardcoded `#3B82F6` — **replace with `STATUS_INFO`** so frozen reads identically in both themes and passes `audit:theme`.
- **Behavior:** derived from `wave` state (class + lifecycle); read-only.

### Picker trigger + target count badge (capture bar)

- **Trigger:** a waves-icon button beside the capture button in `PhotosListFooter`, sized like the shipped nav/video buttons (50–60px, `INTERACTIVE_BACKGROUND` fill, `INTERACTIVE_PRIMARY` icon). Opens the picker sheet. Present on every capture-capable screen (REQ-05).
- **Count badge:** a small circular badge (≈22px) overlaid on the capture button's top-right — `SURFACE` fill, `INTERACTIVE_PRIMARY` text and 1px border. Shows total pinned targets (pinned auto + pinned eligible waves); hidden when the count would read as noise (auto wave alone). Updates instantly on toggle (REQ-09).
- **Disabled:** when the viewed wave is frozen the whole capture bar (trigger + badge + capture) is hidden (REQ-18); when the user is posting-banned the capture button dims and the trigger stays available (ban blocks posting, not picker browsing) — tap capture shows the ban message.

### Picker sheet (new, bottom sheet)

- **Anatomy:** slide-up sheet on the shipped `WaveSelectorModal` idiom — `CARD_BACKGROUND`, top corners 20px, `maxHeight` ~70%, backdrop `rgba(0,0,0,0.5)`, dismiss by backdrop/swipe-down/close. Header: title "Waves for this shot" + the target count + close button. Body: scrollable rows.
- **Rows (compact `WaveCard`):** horizontal thumb strip (`WavePhotoStrip`, reduced ~48px) + wave name + status chip + toggle. Geo-ineligible rows: toggle disabled, concrete reason (`TEXT_SECONDARY`, ~12px) under the name — "You're outside this wave's area." (REQ-07).
- **Pinned auto wave:** first row, `INTERACTIVE_SECONDARY` tint, no toggle, chip reads Pinned, suffix "Always included" (`TEXT_SECONDARY`). Non-toggleable (REQ-06).
- **Ordering:** pinned auto wave, then unfrozen member waves by last activity (REQ-06, REQ-33). Unpinned auto waves and frozen waves never appear (REQ-06, REQ-07).
- **Toggle:** accessible switch; on = `INTERACTIVE_PRIMARY`, off = `BORDER_LIGHT`/`BACKGROUND_DISABLED`; flips optimistically and persists per wave (REQ-08).
- **Empty:** "No waves yet — waves you're in show up here to pin." + the pinned auto row if one exists.

### Frozen marker (photo detail)

- **Anatomy:** a chip/line on the photo detail — `STATUS_INFO` + `STATUS_INFO_BACKGROUND`, snowflake icon, text "Frozen" + reason "belongs to *<wave>*" (`TEXT_SECONDARY`).
- **Placement:** shown wherever the photo is immutable, including inside unfrozen waves (cross-wave membership; clone of a frozen source) — never discover-through-error.
- **Never hidden** by seals; sits beside the public report count.

### Delete vs remove actions (photo detail — REQ-23)

- **Delete photo:** `STATUS_ERROR` treatment; destructive confirm ("Delete for everyone?" / "This can't be undone." / confirm "Delete"). On a frozen photo the action is absent or blocked with the frozen reason (REQ-25).
- **Remove from wave:** neutral `INTERACTIVE_PRIMARY`/`TEXT_LINK` treatment; neutral confirm ("Remove from *<wave>*?" / "It stays in your other waves and the feed." / confirm "Remove"). Available on unfrozen waves even when the photo is frozen elsewhere (REQ-24).
- The two controls are visually distinct (destructive red vs neutral) and never share a label or confirm.

### Report control + public count (photo detail — REQ-26..28, REQ-32)

- **Report trigger:** the shipped report action; opens a report sheet. Wave-scoped: a reason field is required (non-empty) with an inline validation hint. Global feed: no reason required (optional field allowed).
- **Already-reported state:** the trigger shows a disabled/"Reported" state; re-report is refused with "You've already reported this photo." (REQ-26).
- **Public count:** a muted flag icon + count (`TEXT_SECONDARY`) — informational, never alarmist, visible to every user at all times; seals never hide it (REQ-28). Info-only reports (frozen-wave photos) are never counted (REQ-32).

### Ban state (capture bar — REQ-29/30)

- Capture button dims (`opacity` 0.4, as the shipped disabled camera); tapping capture shows an info toast/sheet: "You can't post new photos right now — too many reports on your photos in the last 10 days. It lifts as they age out." Commenting, removing, and moving stay unaffected.

### Unfreeze / Re-freeze + Clone (wave detail / auto-wave menu)

- **Unfreeze / Freeze wave again:** owner-only, non-auto waves; header-menu items + a frozen-banner echo button for the owner. Destructive-styled confirm on "Freeze wave again"; neutral on "Unfreeze wave" (REQ-19). Never offered on auto waves (REQ-14, REQ-17).
- **Clone wave:** an auto-wave card-menu item (`INTERACTIVE_PRIMARY`), the sole user action on an auto wave; available even when the source is frozen; result is a normal shareable wave (REQ-14, REQ-15).

### Moderation row (owner — REQ-22, REQ-31)

- Owner-only list; each row: reporter, date, reason, and an action menu — Dismiss report / Remove photo from wave / Ban user from wave. Dismissed reports stay listed with a `STATUS_SUCCESS` "Dismissed" marker (records persist, INV-7). Info-only reports never appear (REQ-32). Destructive styling on Remove/Ban; neutral on Dismiss.

## Do's and Don'ts

- **Do** keep exactly one lifecycle chip per wave, derived by Frozen > Pinned > Unpinned (REQ-35).
- **Do** pair every frozen state with its reason wave — "Frozen — belongs to *Spring Blobs*" — so a frozen photo inside an unfrozen wave never reads as a contradiction.
- **Do** keep "frozen" as the only user-facing word for photo immutability; "seal" stays in requirement IDs only.
- **Do** keep delete (destructive, record-level) and remove (neutral, membership-level) visually and verbally distinct, each with its own confirm (REQ-23).
- **Don't** use "sealed", "thaw", "targets queued", or any coined term in user copy.
- **Don't** hide the public report count or the frozen marker behind seals (REQ-28).
- **Don't** blur the owner's manual "ban from wave" with the system's automatic posting ban.
- **Don't** offer unfreeze/clone-restricting actions on auto waves beyond clone (REQ-14, REQ-17).
- **Don't** add a token to one theme table only — `audit:theme` gates it.