---
name: "WiSaw — Multi-Wave Capture"
status: final
sources:
  - "../epic-multi-wave-capture.md"
  - "DESIGN.md"
  - "../forge-multi-wave-capture/forge-multi-wave-capture.md"
updated: "2027-01-01"
---

# WiSaw — Multi-Wave Capture · Experience Spine

> Epic UX behavior spine. Anchored to [epic-multi-wave-capture.md](../epic-multi-wave-capture.md) (REQ-01..37, INV-1..8); visual tokens and component specs live in [DESIGN.md](DESIGN.md). Brownfield: WiSaw ships a settled design language (`LIGHT_THEME`/`DARK_THEME`, `WaveCard`/`WavePhotoStrip`, bottom-sheet modals, `PhotosListFooter` capture bar) — this spine designs the epic's new and changed surfaces inside it. **Spine wins on conflict.**

## Foundation

One photo, many waves. A capture lands in the user's pinned auto wave plus every wave they pinned in the slide-up picker beside the capture button — zero target selection at the moment of the shot. Waves organize a publicly visible corpus; freeze governs immutability; abuse rules keep it accountable.

Terminology is settled and governs every string: waves are **pinned/unpinned** (not active/inactive), and record-level photo immutability reads **frozen** to users (not "sealed" — the epic's seal requirement IDs INV-4, REQ-16/24/25 stay for traceability only). Lifecycle states, exactly one per wave: **frozen / pinned / unpinned**.

Inherited read-only: Expo Router drawer + tabs navigation, Jotai state, GraphQL service layer (`reducer.js` modules), `getTheme(isDark)` token access, the slide-up bottom-sheet idiom (`WaveSelectorModal`), the `WaveCard` + `WavePhotoStrip` list pattern, and `PhotosListFooter` as the shared capture bar. Dark mode is a first-class surface — every token below exists in both theme tables.

→ **Composition references** (styled interactive mockups, real `LIGHT_THEME`/`DARK_THEME` tokens, light/dark + state switchers): [capture bar + picker](mockups/key-capture-picker.html) illustrates the picker components and Flow 1; [photo actions](mockups/key-photo-actions.html) illustrates the frozen marker, delete-vs-remove, and report flow (Flow 3, 5); [waves list](mockups/key-waves-list.html) illustrates the shared status display (REQ-35); [wave detail frozen](mockups/key-wave-detail-frozen.html) illustrates the frozen banner + unfreeze rescue (Flow 4); [moderation](mockups/key-moderation.html) illustrates owner moderation (Flow 6). **Spine wins on conflict.**

## Information Architecture

| Surface | Reached from | Purpose | Covers |
|---|---|---|---|
| Capture bar — global feed | Home tab | Capture + video + nav; picker trigger; target count badge | REQ-05, REQ-09 |
| Capture bar — wave detail | Wave card tap | Same bar, gated off entirely when the viewed wave is frozen | REQ-05, REQ-18 |
| Picker sheet | Capture-bar trigger | Pin/unpin capture targets; see count, eligibility, reasons | REQ-05..08 |
| Wave card (shared list pattern) | Waves list; picker rows | Wave identity + one derived status display | REQ-33, REQ-35 |
| Waves list (management) | Waves tab | Every wave regardless of status, sorted by last activity | REQ-33, REQ-34 |
| Photo detail / quick actions | Photo tap (feed, wave, deep link) | Frozen marker + reason; delete vs remove; report; public count | REQ-23, REQ-26..28, REQ-32 |
| Wave detail screen | Wave card tap | Photo feed + frozen banner + owner Unfreeze/Re-freeze; structure otherwise unchanged (Decision 2027-01-01) | REQ-18, REQ-19 |
| Moderation | Wave detail header menu | Owner: dismiss / remove from wave / ban from wave | REQ-22, REQ-31 |

**Non-UI requirements** — backend tickets own the mechanics; the UX traces are designed here: REQ-02..04 (capture-time auto assignment, legacy batch, membership rejection), REQ-10..17 (auto-wave lifecycle, clone, fixed ownership), REQ-21 (geo rejection), REQ-29/30 (ban computation + aging), REQ-33 (activity definition), REQ-36/37 (parallel semantics, additive schema). User-facing traces: lifecycle chips, Unfreeze/Re-freeze actions, clone entry, ban messaging.

## Voice and Tone

Plain, concrete, never alarmist. Name the wave; name the reason. The picker is a working tool, not a settings maze.

| Do | Don't |
|---|---|
| "Frozen — belongs to Spring Blobs" | "Sealed" · "Content is immutable" |
| "This shot goes to 3 waves" | "3 targets queued" |
| "Delete for everyone — this can't be undone." | "Delete?" |
| "Remove from this wave? It stays in your other waves and the feed." | "Remove?" |
| "You're outside this wave's area." | "Geo-ineligible" |
| "Unfreeze wave" / "Freeze wave again" | "Thaw" · "Restore" |
| "You've already reported this photo." | Silent no-op on re-report |

## Component Patterns

Behavioral rules; visual specs live in [DESIGN.md](DESIGN.md) `Components`.

| Component | Use | Behavioral rules |
|---|---|---|
| Status display | Every wave card | Class marker (AUTO or none) + **exactly one** lifecycle chip. Precedence: Frozen > Pinned > Unpinned (REQ-35). A wave never shows two lifecycle chips. |
| Picker trigger | Capture bar | Waves-icon button beside the capture button; opens the picker sheet; available on every capture-capable screen (REQ-05). |
| Target count badge | Capture button | Total pinned targets (pinned auto + pinned eligible waves) shown before the shot (REQ-09); updates the instant a pin toggles; hidden at 0 extra targets — the auto wave alone reads as "just capture". |
| Picker sheet | Trigger tap | Slide-up bottom sheet; lists unfrozen waves the user belongs to only (INV-1); the pinned auto wave sits at top, non-toggleable (REQ-06); rows sorted by last activity (REQ-33); unpinned auto waves never appear (REQ-07). |
| Picker row | Picker sheet | Compact wave card: thumb strip + name + status chip + toggle. Toggle flips pin state instantly (optimistic) and persists per wave across captures (REQ-08). Geo-ineligible rows render non-toggleable with the concrete reason under the name (REQ-07). |
| Frozen marker | Photo detail | "Frozen" + the reason (the frozen wave the photo belongs to). Shown wherever the photo is immutable — including inside unfrozen waves (cross-wave membership; clone of a frozen source). Seals never hide display (REQ-28 pattern). |
| Delete action | Photo detail | Record-level delete, distinct label + confirm; blocked with reason on any frozen photo (REQ-23, REQ-25 — no in-app path exists at all). |
| Remove action | Photo detail | Membership-level, distinct label + confirm; available on unfrozen waves even when the photo is frozen elsewhere (REQ-23, REQ-24 curation survives). |
| Report control | Photo detail | Wave-scoped context: reason required, non-empty (REQ-27). Global-feed context: no reason required (REQ-27). One report per user per photo; already-reported state is visible, re-report is refused (REQ-26). |
| Public report count | Photo detail | The abuse-report count, visible to every user at all times; frozen/photo seals never hide it (REQ-28). Info-only reports (frozen-wave photos) are never counted in it (REQ-32). |
| Ban state | Capture bar | User with a live posting ban: capture blocked with an explanatory message; commenting, removing, and moving existing photos stay unaffected (REQ-29). Message states the block lifts as reports age out (REQ-30). |
| Unfreeze / Re-freeze | Wave detail (owner) | Owner-only, non-auto waves only (REQ-19); header menu + frozen-banner echo. Unfreeze reopens the wave (capture bar returns, members may remove photos and make changes) until the owner re-freezes. Auto waves never offer it (REQ-14, REQ-17). |
| Clone entry | Auto-wave card menu | "Clone wave" — the sole user action on an auto wave (REQ-14, REQ-15); available even when the source is frozen; clone starts as a normal shareable wave with the source's geo bounds. |
| Moderation row | Moderation screen | Owner-only (facilitator ceases, REQ-22). Actions: Dismiss report / Remove photo from wave / Ban user from wave. Dismissed reports stay listed with a dismissed marker — records are never removed (INV-7, REQ-31); dismissed reports stop counting toward the ban. Info-only reports never appear here (REQ-32). |

### Delete vs remove (REQ-23) — the two operations, never conflated

- **Delete photo** — record-level; gone for everyone. Confirm title: "Delete for everyone?" Body: "This removes the photo itself. This can't be undone." Destructive-styled confirm ("Delete"). On a frozen photo the action is absent-or-blocked with the frozen reason — there is no in-app path (REQ-25).
- **Remove from wave** — membership-level; the photo stays in the global feed and in every other wave. Confirm title: "Remove from *Spring Blobs*?" Body: "The photo stays in your other waves and the feed — it just leaves this wave." Neutral-styled confirm ("Remove"). Works on unfrozen waves even when the photo is frozen elsewhere (REQ-24).

## State Patterns

| State | Surface | Treatment |
|---|---|---|
| Cold load | Picker sheet | Skeleton rows; persisted pins pre-checked from local state before the network answers (REQ-08). |
| Empty | Picker sheet | "No waves yet — waves you're in show up here to pin." No toggles; the pinned auto wave still shows at top if one exists. |
| Empty | Waves list | Existing empty state; management lists every wave once any exist (REQ-34). |
| Validation | Report, wave-scoped | Empty reason blocks submit; inline hint: "Add a short reason so moderators know what to look for." (REQ-27) |
| Rejection | Report, duplicate | "You've already reported this photo." — one report per user per photo (REQ-26). |
| Blocked | Capture on a frozen wave | Capture bar hidden on that screen for everyone, owner included (REQ-18); owner sees Unfreeze instead. |
| Blocked | Delete a frozen photo | "Frozen — belongs to *Spring Blobs*. It can't be deleted." (REQ-25) |
| Denied | Posting ban | Capture blocked: "You can't post new photos right now — too many reports on your photos in the last 10 days. It lifts as they age out." (REQ-29, REQ-30) |
| Ineligible | Picker row, geo | Non-toggleable; reason under the name: "You're outside this wave's area." (REQ-07) |
| Offline | Picker, capture | Pins persist locally and survive relaunch; captures queue and upload when connectivity returns (existing upload queue behavior). |
| Stale | Picker | A pinned wave that froze leaves the list; its pin persists and returns with it if the owner unfreezes it (frozen-pin edge, decided in-run). |
| Loading | Waves list | Existing spinner/refresh pattern; status chips render from the first payload. |

**Keyframes — picker pin toggle:** K0 sheet open, badge = N → K1 user toggles a row → K2 row chip flips Pinned/Unpinned and badge = N±1 immediately (optimistic; server rejection rolls the row back with a toast).

**Keyframes — unfreeze rescue:** K0 frozen wave (banner up, capture bar hidden) → K1 owner taps Unfreeze → K2 banner clears, capture bar returns, members may remove photos and edit until the owner freezes again.

## Interaction Primitives

- Tap to act; long-press opens the existing wave/photo context menu.
- Picker toggles flip instantly (optimistic) and persist per wave across captures and relaunches (REQ-08).
- The picker sheet dismisses by backdrop tap, swipe-down, or close button — the shipped `WaveSelectorModal` idiom.
- Destructive-styled confirms: Delete photo, Ban user from wave, Freeze wave again. Neutral confirms: Remove from wave, Unfreeze.
- The count badge never opens anything by itself — it is a readout; the trigger opens the sheet.

## Accessibility Floor

Behavioral; contrast lives in [DESIGN.md](DESIGN.md) and inherits the app's AA-on-every-surface status palette.

- VoiceOver/TalkBack: status chips announce class + state ("Auto wave, pinned"); picker toggles announce wave name + pin state + eligibility reason; the count badge announces "3 waves will receive this photo".
- Tap targets ≥ 44pt (iOS) / 48dp (Android) — picker rows, toggles, banner actions.
- Dynamic type: chips and rows stay legible at the largest setting; reasons wrap to a second line, never truncate the toggle.
- Focus/reading order in the picker: pinned auto wave first, then last activity descending.
- Reduce Motion: sheet and chip transitions resolve instantly.

## Inspiration & Anti-patterns

- **Lifted from the shipped app:** the bottom-sheet idiom, the WaveCard + photo-strip pattern, the frozen-banner treatment — the epic extends them, it does not replace them.
- **Rejected — target selection at capture time:** a wave grid inside the camera would slow the shot and multiply mis-taps; pinning happens before the shot, the shot itself stays one tap (REQ-01, REQ-02).
- **Rejected — "sealed" as user language:** a coined term users must learn; "frozen" already carries the meaning for waves and extends cleanly to photos (user ruling 2027-01-01).
- **Rejected — discover-through-error on frozen photos:** blocking delete only when tapped teaches nothing; the frozen marker + reason shows the state up front.
- **Rejected — separate labels for the two bans:** the owner's manual "ban from wave" and the system's automatic posting ban are different levers; copy must never blur them (REQ-29 vs REQ-31 surface).

## Key Flows

### Flow 1 — Post one photo to many waves (Mira, at the park)

1. Mira is on the global feed; the capture bar shows the picker trigger and a count badge reading "2".
2. She taps the trigger; the picker sheet slides up.
3. Her pinned auto wave sits at top — non-toggleable, chip reads Pinned. Below: the unfrozen waves she belongs to, sorted by last activity.
4. She pins "Spring Blobs" and "Trail Heads". "Downtown" renders greyed with "You're outside this wave's area." — she can't pin it from here.
5. The badge updates with every toggle; it reads "4" (auto + 3 pinned) when she closes the sheet.
6. She captures.
7. **Climax:** the photo lands in her pinned auto wave plus every pinned wave — the picker did its work before the shot, and the shot stayed one tap (REQ-01, REQ-05..09).

Failure branch: a pinned wave freezes before upload → frozen waves receive nothing; the photo still lands in the rest, and the frozen wave leaves her picker (pin persists for a possible unfreeze).

### Flow 2 — The auto wave follows her (Mira, weeks later)

1. Mira travels outside her pinned auto wave's bounds.
2. **Climax:** the old auto wave silently unpins — it vanishes from the picker without a confirmation, because the system owns auto waves entirely (REQ-11, REQ-14) — and the new season's auto wave for her location pins itself (REQ-02, REQ-11).
3. If she returns before the old wave freezes, it re-pins as her auto wave again (REQ-13). One month unpinned, it freezes permanently (REQ-12) and is gone from the picker for good.

### Flow 3 — A frozen photo she still wants to file (Mira, organizing)

1. Mira opens a photo that belongs to a frozen wave; right now it's displayed inside an unfrozen wave.
2. The photo detail shows "Frozen — belongs to Spring Blobs" next to the public report count.
3. Delete is gone/blocked with the same reason — there is no in-app path (REQ-25).
4. **Climax:** she removes it from this wave anyway (it stays everywhere else) and adds it to two other unfrozen waves — the record is immutable, the filing is not (REQ-23, REQ-24).

### Flow 4 — Owner rescues a frozen wave (Dev, owner of "Archive 2026")

1. The wave froze; on its detail screen the capture bar is hidden for everyone and the frozen banner reads "This wave is frozen — no new photos, edits, or deletions allowed".
2. Dev, the owner, sees Unfreeze in the header menu and on the banner.
3. He taps **Unfreeze wave**.
4. **Climax:** the banner clears, the capture bar returns, and members can remove photos and make changes until he taps **Freeze wave again** (REQ-19). An auto wave would offer him nothing — unfreeze exists only for non-auto waves he owns (REQ-14, REQ-17).

### Flow 5 — Reports keep the corpus honest (anyone)

1. Someone reports a photo. Inside a wave, the report sheet requires a short reason; from the global feed, no reason is asked (REQ-27).
2. The photo's public report count is visible to everyone, always — seals never hide it (REQ-28).
3. **Climax:** when a user's photos draw more than three reports inside a rolling ten days, that user is blocked from posting new photos everywhere — commenting, removing, and moving stay unaffected — and the block lifts automatically as reports age out (REQ-29, REQ-30).
4. Reports on frozen-wave photos are recorded with their reason for administrators but stay hidden from users, uncounted, and ban-neutral (REQ-32).

### Flow 6 — Owner moderates (Dev)

1. Dev opens Moderation from his wave's header menu.
2. Rows list the wave's reports with reporter, date, and reason. Dismissed reports stay listed, marked dismissed — the record persists (INV-7). Info-only reports never appear (REQ-32).
3. **Climax:** he Dismisses a weak report (it stops counting toward the poster's ban, REQ-31), Removes an objectionable photo from the wave, or Bans a user from the wave — his manual lever, distinct from the system's automatic posting ban.