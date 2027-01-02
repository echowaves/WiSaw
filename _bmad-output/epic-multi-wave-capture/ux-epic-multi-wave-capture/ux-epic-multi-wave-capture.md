---
title: "Multi-Wave Capture — Epic UX Design"
template: ux-epic
label: "Epic UX Design"
version: 1.1.0
category: ux-product
description: "Epic UX design for multi-wave capture: the slide-up picker, auto-wave lifecycle surfaces, seal visibility, delete-vs-remove, and abuse-report surfaces over the shipped WiSaw UI."
agents: [bmad-agent-ux-designer]
companions:
  - EXPERIENCE.md
  - DESIGN.md
facilitation_order: [context-and-inherited-system, screens-and-ia, flows-and-journeys, states-and-edge-cases, component-and-visual-deltas, microcopy-and-accessibility, mockups-and-visual-references, system-impact-and-deferred, open-questions]
status: final
created: "2027-01-01"
updated: "2027-01-01"
view: offer
mode: freeform
sources:
  - "../epic-multi-wave-capture.md"
  - "../forge-multi-wave-capture/forge-multi-wave-capture.md"
  - "../.memlog.md"
---

# Multi-Wave Capture — Epic UX Design

Epic UX run for the [multi-wave capture epic](../epic-multi-wave-capture.md) (REQ-01..37, INV-1..8). This document is the run summary and router; the contracts live in the companions:

- **[EXPERIENCE.md](EXPERIENCE.md)** — behavior spine: surfaces, voice, component patterns, state patterns, interaction primitives, accessibility floor, and the six key flows, mapped to epic REQ IDs.
- **[DESIGN.md](DESIGN.md)** — visual delta: net-new tokens (one: `STATUS_EDIT_BACKGROUND`), the status palette mapping, and per-component visual specs over the shipped `LIGHT_THEME`/`DARK_THEME` tables.

Anchored to the [forge record](../forge-multi-wave-capture/forge-multi-wave-capture.md) and the [epic memlog](../.memlog.md). Terminology: **pinned/unpinned** (not active/inactive) and **frozen** (not "sealed") in all user-facing copy. **Spine wins on conflict.**

## Table of Contents

- [Context and inherited system](#context-and-inherited-system)
- [Screens and IA](#screens-and-ia)
- [Flows and journeys](#flows-and-journeys)
- [States and edge cases](#states-and-edge-cases)
- [Component and visual deltas](#component-and-visual-deltas)
- [Microcopy and accessibility](#microcopy-and-accessibility)
- [Mockups and visual references](#mockups-and-visual-references)
- [System impact and deferred](#system-impact-and-deferred)
- [Open questions](#open-questions)

## Context and inherited system

**Sources read.** [Epic ticket](../epic-multi-wave-capture.md) (37 REQ, 8 INV, refined, high risk), [forge record](../forge-multi-wave-capture/forge-multi-wave-capture.md) (Locked / Rejected / Weak points), [epic memlog](../.memlog.md) (terminology rename 2027-01-01: active/inactive → **pinned/unpinned**; the epic governs — the forge predates the rename). No parent `ux-system` DESIGN.md/EXPERIENCE.md exists, so this run carries a **DESIGN.md delta** for net-new tokens/components over the shipped theme tables (`LIGHT_THEME`/`DARK_THEME` in `src/theme/sharedStyles.js`). No arch-epic artifact is in the epic folder yet (Winston's `arch-epic` runs in a parallel chat per the memlog decision); its constraints fold in when it lands.

**Governing decisions settled by the epic + user ruling (2027-01-01):**

- Terminology: waves are **pinned/unpinned** (renamed from active/inactive; functionality unchanged). Lifecycle states for the shared status display: **frozen / pinned / unpinned** plus a class marker (auto vs non-auto).
- Picker: slide-up wave picker beside the capture button on every capture-capable screen; unfrozen waves only; sorted by last activity; the pinned auto wave sits at top, non-toggleable; geo-ineligible waves shown non-toggleable with a concrete reason; unpinned auto waves hidden; pin state persists across captures; pinned-target count visible before the shot (REQ-05..09).
- Delete vs remove are distinct operations with distinct labels and confirms (REQ-23).
- Shared list pattern: wave cards with a horizontal scrollable photo strip and one derived status display — class marker plus exactly one lifecycle state (REQ-35).
- Abuse reports: one report per user per photo; wave-scoped reports require a non-empty reason, global-feed reports need none; public report count always visible (REQ-26..28).
- **Hard constraint (user ruling, Decision 2027-01-01): the waves detail screen does not change conceptually — the picker is additive to its capture footer only. Do not redesign that screen.** *(Refined by the kickoff answers below — structure still unchanged; the screen gains one owner control and a stricter capture gate.)*

**Kickoff answers (this run, 2027-01-01 — user):**

- **Photo-immutability term = "frozen", not "sealed" (user).** Consistent with "frozen wave"; one word, one meaning. The epic's architectural term stays "seal" (INV-4, REQ-16/24/25) for traceability, but every user-facing string says **frozen**. Refinement (proposed): the freeze is record-level, so a photo can be frozen while displayed inside an *unfrozen* wave (cross-wave membership, or a clone whose source auto wave froze) — the state is therefore always paired with its reason (e.g. `Frozen — belongs to Spring Blobs`), so a frozen photo outside its frozen wave never reads as a contradiction. User's rule holds: every photo in a frozen wave is frozen.
- **Capture is blocked on a frozen wave; owner unfreezes from the detail screen (user).** WaveDetail's capture-footer gate moves from `!isFrozen || isOwner` to `!isFrozen` — nobody (owner included) captures on a frozen wave's screen, picker included (REQ-18 kills the owner exemption). The owner gets an **Unfreeze** action on the detail screen (REQ-19 rescue) plus a matching **Re-freeze**; after unfreezing the wave behaves normally again — capture footer returns, it is a valid target, members can remove photos. Today freeze is set only via a freeze date in Wave Settings, so Unfreeze/Re-freeze are new detail-screen actions. This refines the additive-only ruling: structure unchanged, but the screen gains one owner control and a stricter capture gate.
- **Owner keeps "Ban user from wave" (user).** Moderation stays owner-only (facilitator dies, REQ-22) with **Dismiss · Remove from wave · Ban from wave**. Held distinct from the epic's automatic posting ban (REQ-29/30 — 4+ reports in a rolling 10-day window blocks *new posts* everywhere); two levers, labeled so they never blur.

**Confirmed at kickoff (2027-01-01, user — "confirmed"):**

1. **Picker shape + count semantics** — slide-up sheet from a waves trigger beside the capture button; pinned-count badge on the capture button; compact WaveCard rows (thumb strip + name + status chip + toggle); badge counts total targets (pinned auto + pinned eligible waves). Settled.
2. **Mockup fidelity** — straight to styled interactive mockups on the app's real theme tokens (no lo-fi pass). Settled.
3. **Unfreeze/Re-freeze placement** — wave-detail header menu (alongside Edit/Settings), echoed on the frozen banner for the owner. Settled.
4. **Frozen marker inside unfrozen waves** — show "Frozen + reason" wherever the photo is immutable, rather than discover-through-error on blocked actions. Settled.
5. **Frozen-pin edge (decided in-design)** — a previously-pinned wave that later freezes leaves the picker (REQ-06 unfrozen-only), but its persisted pin survives (REQ-08 pins persist across captures; freeze is a wave state, not a pin reset). While frozen it is hidden and receives nothing; if the owner unfreezes it (REQ-19), it returns to the picker still pinned. The target count excludes it while frozen/ineligible (it would receive nothing). Settled — carries to the picker-states story.

**What the shipped code already settles (grounding):**

- Capture surfaces: `PhotosListFooter` (shared footer — nav button, video button, capture button) renders on both capture-capable screens: the global feed (`PhotosList`) and the wave detail screen (`WaveDetail`). The picker trigger lives beside the capture button here; WaveDetail's footer visibility rule (`!isFrozen || isOwner`) tightens to `!isFrozen` per the kickoff answer.
- Capture flow: `useCameraCapture` → `queueFileForUpload({ cameraImgUrl, type, location, waveUuid })` — the upload queue carries a single `waveUuid` today; multi-wave targeting extends this payload (backend mechanics are the epic's, not this design's).
- List pattern: `WaveCard` (photo strip + name + frozen snowflake + photo count + role badge + ellipsis menu) over `WavePhotoStrip` (horizontal 80×80 thumbs, paginated) — the epic's shared list pattern extends this card with a class marker + one lifecycle chip.
- Picker precedent: `WaveSelectorModal` — bottom sheet (slide-up, ≤70% height, search, wave rows with photo counts, create-new, "None (remove from wave)"). The capture picker is a new surface but inherits this sheet idiom.
- Existing report flow: `reportWavePhoto` (wave-scoped, `waveUuid` required) from `usePhotoActions` via `PhotoActionButtons` (report/delete/bookmark/share/wave row); client-side dedupe only; frozen-wave reporting currently blocked with a toast — REQ-32 reverses this (reports on frozen-wave photos become recorded, info-only).
- Existing moderation: `WaveModeration` screen (report list; dismiss / remove-photo / ban-user actions; facilitator identity gate) — facilitator dies with REQ-22, dismissal moves to the owner (REQ-31).
- Existing wave actions: WavesHub card context menu (Share / Edit / Merge / Delete wave, owner-gated) and WaveDetail header menu (Report Content / Share / Edit / Settings / Members / Moderation).
- Theme tokens: `STATUS_INFO` (frozen today), `STATUS_SUCCESS`, `STATUS_EDIT`, `STATUS_WARNING`, `STATUS_ERROR`, `STATUS_CAUTION`, `STATUS_PENDING_*`, chip fills, all in both theme tables (`audit:theme` gates any new token). Note: `WaveCard`'s snowflake is currently hardcoded `#3B82F6` — the new status chips must be token-based in both themes.

**Non-UI epic requirements** (no screen surface — owned by the backend tickets): REQ-02..04 (auto assignment, legacy batch, membership rejection), REQ-10..17 (auto-wave lifecycle mechanics, clone mechanics, fixed ownership), REQ-19 unfreeze rescue mechanics, REQ-21 geo rejection, REQ-29/30 ban computation and aging, REQ-33 activity/sort definition, REQ-36/37 compatibility and additive schema. Their UX surfaces (lifecycle chips, unfreeze/re-freeze actions, ban messaging) are designed here; the mechanics are the backend stories'.

## Screens and IA

Full surface inventory with entry routes and REQ coverage: [EXPERIENCE.md#information-architecture](EXPERIENCE.md#information-architecture). Eight surfaces — capture bar (global feed + wave detail), picker sheet, shared wave card, waves list (management), photo detail/quick actions, wave detail screen, moderation — plus the non-UI requirement mapping.

## Flows and journeys

Six named-protagonist journeys: [EXPERIENCE.md#key-flows](EXPERIENCE.md#key-flows). (1) Post one photo to many waves; (2) the auto wave follows the user; (3) a frozen photo she still wants to file; (4) owner rescues a frozen wave; (5) reports keep the corpus honest; (6) owner moderates. Each cites its REQ IDs and climax beat; recovery branches recorded inline.

## States and edge cases

State matrix (cold load, empty, validation, rejection, blocked, denied, ineligible, offline, stale) + two keyframe storyboards (picker pin toggle; unfreeze rescue): [EXPERIENCE.md#state-patterns](EXPERIENCE.md#state-patterns).

## Component and visual deltas

Behavioral rules: [EXPERIENCE.md#component-patterns](EXPERIENCE.md#component-patterns). Visual specs + the status palette mapping + the one net-new token (`STATUS_EDIT_BACKGROUND`): [DESIGN.md#colors](DESIGN.md#colors) and [DESIGN.md#components](DESIGN.md#components). Includes the delete-vs-remove contract (REQ-23) and the frozen-marker-with-reason rule.

## Microcopy and accessibility

Voice Do/Don't table + accessibility floor (screen-reader announcements, ≥44pt targets, dynamic type, reduce motion): [EXPERIENCE.md#voice-and-tone](EXPERIENCE.md#voice-and-tone) and [EXPERIENCE.md#accessibility-floor](EXPERIENCE.md#accessibility-floor). "Frozen" replaces "sealed" in every string; "seal" stays in requirement IDs only.

## Mockups and visual references

Five styled interactive mockups on real theme tokens (light + dark toggle, live state switchers), per the confirmed "straight to styled" decision. All in `.working/`, promoting to `mockups/` at Finalize after user review:

- **Capture bar + wave picker** — `key-capture-picker.html`. The hero surface: picker trigger + count badge (hidden at auto-alone), slide-up sheet, pinned-auto row (non-toggleable, lock), toggleable rows with status chips, geo-ineligible row with reason. States: populated / empty / loading / error. → EXPERIENCE.md#component-patterns (picker), #key-flows (Flow 1), DESIGN.md#components.
- **Photo detail — frozen / delete-vs-remove / report** — `key-photo-actions.html`. Frozen marker + reason, public report count, distinct delete vs remove confirms, wave-scoped report with required reason, already-reported state. States: normal / frozen / reported. → EXPERIENCE.md#component-patterns, #key-flows (Flow 3, 5), DESIGN.md#components.
- **Waves management list** — `key-waves-list.html`. The shared status display on the shipped `WaveCard`: AUTO class marker + exactly one lifecycle chip, sorted by last activity, showing every wave regardless of status (incl. unpinned/frozen auto waves the picker hides). States: populated / empty. → EXPERIENCE.md#component-patterns (status display), #information-architecture, DESIGN.md#colors.
- **Wave detail — frozen banner + unfreeze rescue** — `key-wave-detail-frozen.html`. Frozen banner (STATUS_INFO), capture bar hidden on frozen for everyone, owner Unfreeze (banner + header menu) / Re-freeze, participant vs owner menus. States: frozen-owner / frozen-participant / unfrozen. → EXPERIENCE.md#state-patterns (keyframes), #key-flows (Flow 4), DESIGN.md#components.
- **Owner moderation** — `key-moderation.html`. Dismiss / Remove photo from wave / Ban user from wave; dismissed reports stay listed with a Dismissed marker (INV-7); info-only reports never appear (REQ-32); manual ban held distinct from the automatic posting ban. States: reports / empty. → EXPERIENCE.md#component-patterns, #key-flows (Flow 6), DESIGN.md#components.

Quality pass applied to the capture-picker before build-out: empty state is now a true cold start (no auto wave), the count badge hides at ≤1 target, and the auto row's redundancy (auto chip + "auto wave" + "Always") collapsed to a lock + "Always included". Self-verified across all five: JS parses, exact copy matches the spine, app touch targets ≥44px (picker tap target is the full row). Qualitative flow/hierarchy/feel awaits user review; promotion + inline linking happen at Finalize.

## System impact and deferred

No parent `ux-system` exists for this epic, so all deltas land in this run's [DESIGN.md](DESIGN.md). Net-new global pattern worth folding upstream when a ux-system is created: the **status display** (class marker + one lifecycle chip, Frozen > Pinned > Unpinned) and the **frozen-with-reason** rule are reusable beyond this epic. Net-new token: `STATUS_EDIT_BACKGROUND` (both theme tables, `audit:theme`-gated). Also worth folding: the shipped `WaveCard` snowflake is hardcoded `#3B82F6` and should become `STATUS_INFO` so frozen reads identically in both themes. Deferred: arch-epic constraint reconciliation when Winston's run lands; the auto-wave **clone** entry (REQ-15) is specified in DESIGN.md/EXPERIENCE.md but not yet given its own mockup (it is a single card-menu item).

## Open questions

None open. All five kickoff questions resolved and confirmed (see [Context and inherited system](#context-and-inherited-system)).

Surfaced at Close (2027-01-01) and accepted with the user's approval to close: **(1)** the target count badge hides at auto-alone — it serves the epic's "no invisible bulk activation" intent, and the sheet subtitle always spells out the breakdown; **(2)** clone (REQ-15) and the global-feed report variant (REQ-27) are specified in the spines but not mocked — both are single menu items / small variants, deferred as polish; **(3)** the waves-detail screen keeps its shipped structure, gaining only the capture-bar freeze gate and the owner Unfreeze/Re-freeze control (per the 2027-01-01 ruling).