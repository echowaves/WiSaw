---
type: epic
title: "The same photo posts to many waves — picker, auto waves, seal, and abuse rules ship behind a compatible backend"
okrs: []
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8"]
sources:
  - "_bmad-output/epic-multi-wave-capture/forge-multi-wave-capture/forge-multi-wave-capture.md"
companions:
  - "_bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/arch-epic-multi-wave-capture.md"
  - "_bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/contract.yaml"
  - "_bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/ux-epic-multi-wave-capture.md"
  - "_bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/DESIGN.md"
  - "_bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md"
after: []
refined: true
risk: high
---

# The same photo posts to many waves

## Description

When this epic ships, a user captures a photo once and it lands in their current auto wave plus every wave they pinned in the slide-up picker beside the capture button. Waves become the organizing layer over the publicly visible photo corpus, governed by absolute freeze, a record-level photo seal, deduped abuse reports with a dynamic posting ban — and every rule change ships behind a backend that keeps store-published app clients working until the new apps roll out. Derived from the hardened forge record in `sources:` (the single decision authority for this epic; it carries the code-level evidence).

## Outcome

WiSaw users post one capture to many waves with zero target selection for the auto wave, trust frozen and archived photos as permanent records, and stay accountable through visible, deduped abuse reports — while users on old app versions lose no major function during rollout.

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| — | None in input; `Done when` checks are the interim measures (see Open question) | — | — | — | — | — | — |

## Invariants

- **INV-1 — Membership gate:** The system shall add a photo to a wave only when the acting user is a member of that wave.
- **INV-2 — One auto wave per photo:** Every photo shall belong to exactly one auto wave — the auto wave of its capture location and season — plus zero or more non-auto waves.
- **INV-3 — One pinned auto wave:** A user shall have exactly one pinned auto wave at a time.
- **INV-4 — Seal:** IF a photo belongs to any frozen wave, THEN the system shall treat the photo as immutable for all users — no deletion, no comment posting, no comment deletion — regardless of which wave the photo shows in.
- **INV-5 — Public corpus:** The system shall never restrict photo visibility by wave membership; every photo shall be publicly visible in the global feed.
- **INV-6 — Backwards compatibility:** A backend release shall not break store-published client versions on: posting photos, deleting photos, adding and removing comments, photo auto-grouping, and establishing friend connections.
- **INV-7 — Reports persist:** The system shall never remove abuse reports; dismissal preserves the record.
- **INV-8 — Role ceiling:** A wave shall have at most two roles, owner and participant; an auto wave shall have only its owner.

## Requirements

### Capture, picker, and membership

- **REQ-01 — Multi-wave posting:** WHEN a user captures a photo with one or more non-auto waves pinned, the system shall attach the photo to the user's pinned auto wave and to every pinned wave.
- **REQ-02 — Capture-time auto assignment:** WHEN a user captures a photo, the system shall attach it to the user's pinned auto wave without user selection, creating the auto wave when none exists for the capture location and season.
- **REQ-03 — Legacy batch survives:** The system shall keep supporting the manual auto-group batch for ungrouped legacy photos, assigning each to its matching auto wave.
- **REQ-04 — Membership rejection:** IF a user is not a member of a target wave, THEN the system shall reject adding the photo to that wave.
- **REQ-05 — Picker presence:** The app shall present a slide-up wave picker beside the capture button on every screen where photo capture is possible.
- **REQ-06 — Picker contents:** The picker shall list only unfrozen waves, sorted by last activity, with the user's pinned auto wave at top and non-toggleable.
- **REQ-07 — Picker eligibility:** The picker shall show geo-ineligible waves as non-toggleable with a concrete reason, and shall hide unpinned auto waves.
- **REQ-08 — Persistent pinning:** The app shall persist each wave's pinned state across captures; unpinning a wave shall stop photos uploading to it.
- **REQ-09 — Selection visibility:** The app shall show the count of pinned target waves before the capture is taken.

### Auto-wave lifecycle

- **REQ-10 — Auto-wave class:** The system shall treat auto waves as a distinct wave class with a system-controlled lifecycle: pinned, unpinned, frozen.
- **REQ-11 — Unpinning:** WHEN the user moves outside a pinned auto wave's geo bounds, or a new season's auto wave becomes pinned, THEN the system shall unpin the previous auto wave.
- **REQ-12 — Freeze timing:** The system shall freeze an unpinned auto wave one month after unpinning.
- **REQ-13 — Re-pinning:** WHEN the user returns inside an unpinned auto wave's bounds before it freezes, THEN the system shall re-pin it as the user's pinned auto wave.
- **REQ-14 — No user actions:** The system shall reject every user-initiated action on an auto wave, owner included; cloning is the sole exception.
- **REQ-15 — Clone:** WHEN the owner clones an auto wave, the system shall create a new non-auto wave referencing the same photos, snapshot at clone time; cloning shall be possible even when the source is frozen; the clone shall start with the source's geo bounds (owner may toggle them off per REQ-20) and shall follow standard wave rules, shareable.
- **REQ-16 — Clone seal consequence:** WHEN a clone's source auto wave freezes, the system shall apply the photo seal to the clone's referenced photos while keeping the clone curatable — photos may still be added to and removed from unfrozen waves.
- **REQ-17 — Fixed ownership:** The system shall never transfer ownership of an auto wave.

### Freeze, geo, roles, deletion

- **REQ-18 — Absolute freeze:** The system shall treat a frozen wave as immutable for all actions by all users, owner included.
- **REQ-19 — Owner unfreeze rescue:** WHEN the owner of a non-auto frozen wave unfreezes it, THEN the system shall allow any member of that wave to remove photos from the wave and make wave changes until the owner re-freezes; a photo removed this way shall remain sealed while it belongs to any other frozen wave. The system shall never allow unfreezing an auto wave.
- **REQ-20 — Geo toggle:** The system shall allow only a wave's owner to enable or disable the wave's geo bounds.
- **REQ-21 — Geo rejection:** The system shall reject a photo whose capture location lies outside the bounds of a geo-bound wave.
- **REQ-22 — Role model:** The system shall support exactly two wave roles, owner and participant; facilitator powers shall cease to exist.
- **REQ-23 — Delete vs remove:** The system shall provide deleting a photo (record-level) and removing a photo from a wave (membership-level) as distinct operations, and the app shall present them with distinct labels and confirms.
- **REQ-24 — Curation survives:** The system shall allow sealed photos to be added to, and removed from, non-frozen waves.
- **REQ-25 — No in-app sealed deletion:** The system shall provide no in-application path to delete a photo that belongs to any frozen wave; such deletion occurs only through direct database manipulation by a system administrator outside the system.

### Abuse and ban

- **REQ-26 — Dedupe:** The system shall accept at most one report per user per photo.
- **REQ-27 — Reason by scope:** The system shall require a non-empty reason for a wave-scoped report, and shall accept a global-feed report without a reason.
- **REQ-28 — Public count:** The system shall show the abuse-report count per photo to every user at all times.
- **REQ-29 — Posting ban:** IF a user has more than three reports against their photos within the past ten days, across all contexts, THEN the system shall prevent the user from posting new photos.
- **REQ-30 — Ban aging:** The system shall lift a posting ban when counted reports in the ten-day window fall to three or fewer; the ban shall be computed from the rolling window and never stored as state.
- **REQ-31 — Dismissal:** The system shall let the wave owner dismiss abuse reports; dismissed reports shall not count toward the posting ban; reports shall never be removed (INV-7).
- **REQ-32 — Information-only channel:** IF a report targets a photo that belongs to any frozen wave, THEN the system shall record it with its reason, show it to no user, count it in neither the public count nor the posting ban, and make it available to administrators for analysis.

### Lists and compatibility

- **REQ-33 — Activity definition:** The system shall treat a photo posted, a photo removed from a wave, a comment added, and a comment removed as wave activity, and shall sort wave lists by last activity.
- **REQ-34 — Management visibility:** The waves management screen shall show all waves regardless of status — auto and non-auto, frozen and unfrozen.
- **REQ-35 — Shared list pattern:** Wave lists shall render waves as cards with a horizontal scrollable photo strip and one shared derived status display — a class marker plus exactly one lifecycle state.
- **REQ-36 — Parallel semantics:** The system shall deliver new wave semantics through interfaces that existing clients never call or declare, and shall preserve existing behavior for clients that do not declare the new version.
- **REQ-37 — Additive schema:** The system shall introduce new data as additive fields and tables, and shall defer destructive migrations — role remapping, exemption removal, legacy freeze semantics — until after the new clients roll out.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| 1 — One capture posts to many waves | Capture → picker → multi-wave attach, plus the compatibility spine (Phase 1 additive migrations + the `clientProtocol` declaration) | REQ-01..13, REQ-21, REQ-33, REQ-36, REQ-37 | INV-1, INV-2, INV-3, INV-6 | — (no OKRs in input; `Done when` checks stand as interim) |
| 2 — Frozen photos are forever | Record-level seal, unfreeze rescue, delete vs remove, curation survival | REQ-14, REQ-18..20, REQ-23..25, REQ-33 | INV-4, INV-5 | — |
| 3 — Auto waves guard themselves — and clone out | User-action guards, clone, derived status display, management list, two-role model | REQ-10, REQ-14..18, REQ-22, REQ-34, REQ-35 | INV-8 | — |
| 4 — Reports keep the corpus honest | Report intake, public count, rolling posting ban, owner moderation, production delivery | REQ-26..32 | INV-7 | — |

## Done when

- A capture with two or more pinned waves lands the photo in the pinned auto wave and every pinned wave; unpinning a wave stops it receiving; the picker shows the pinned count before the shot (REQ-01, REQ-05..09; INV-1..3).
- A photo in any frozen wave cannot be deleted or commented on (posted or removed) by any user in any view, yet can still be added to and removed from unfrozen waves, and no in-app path deletes it (REQ-18, REQ-23..25; INV-4).
- An auto wave unpins on move or season switch, freezes one month later, revives on return before freezing, rejects all user actions including the owner's, never changes hands, and clones into a normal shareable wave whose photos seal with the source (REQ-10..17).
- More than three reports against a user's photos in ten days blocks their new photo posts across all contexts; the ban lifts as reports age out; one report per user per photo; reports on frozen-wave photos are recorded, hidden, and ban-neutral (REQ-26..32; INV-7).
- A store-published client can post, delete, and comment on photos, run auto-group, and establish friends against the new backend with unchanged behavior; new rules bind only clients declaring the new version; schema changes are additive (REQ-36..37; INV-6).
- Wave lists sort by last activity with photo strips and consistent status chips; management shows every wave; the waves detail screen is conceptually unchanged (REQ-33..35; Decision 2027-01-01).

## Boundaries

- Non-goal: private/public wave types and owner sharing of waves with friends — the adjacent forge, to be forged separately (split confirmed 2027-01-01).
- Non-goal: introduction chains (connecting users via a shared wave through a mutual connection) — adjacent forge.
- Non-goal: in-system admin tooling — the admin operates outside the system at the database level (REQ-25).
- Non-goal: any conceptual redesign of the waves detail screen — it stays as implemented; the picker is additive to its capture footer (Decision 2027-01-01).
- Non-goal: changes to friend P2P connection mechanics — untouched by this epic (INV-6).
- Touch point: backend repo `../WiSaw.cdk` — every backend item lands there on a matching `feat/<slug>` branch with its plan in `../WiSaw.cdk/_bmad-output/`; app items on this repo's `feat/<slug>` branch.

## References

- [forge — _bmad-output/epic-multi-wave-capture/forge-multi-wave-capture/forge-multi-wave-capture.md, Locked / Rejected / Weak points sections]
- [arch — _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/arch-epic-multi-wave-capture.md, Story seam contracts / Data schema and migrations / AD-1..AD-16 sections]
- [contract — _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/contract.yaml, canonical machine-readable GraphQL surface]
- [ux — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/ux-epic-multi-wave-capture.md, run summary and router]
- [ux — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/DESIGN.md, visual delta and component specs]
- [ux — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md, behavior spine and six key flows]
- [guide — AGENTS.md, session facts: branches, repos, dependency pinning]

## Notes

- Decision: 2027-01-01 — standalone epic altitude; the forge record moves inside this epic folder and is cited as the source; the waves detail screen does not change conceptually (user); adjacent work (private/public, introductions) is out of scope (user).
- Decision: 2027-01-01 — terminology correction (user): active/inactive renamed pinned/unpinned throughout; uploads target pinned waves only; functionality unchanged. The forge source predates this rename and still says active/inactive; this epic governs.
- Decision: 2027-01-01 — unprompted specialist offers accepted (user): Winston (`bmad-agent-architect`, `arch-epic`) and Sally (`bmad-agent-ux-designer`, `ux-epic`), each in a fresh chat, before stories are drafted.
- Decision: 2027-01-01 — post-rollout backend cleanup (contract phase: facilitator remap/removal, freeze-exemption removal, legacy freeze semantics, retirement of the version-gate old-path branches) is deferred scope tracked as a backlog item, not an epic story — it cannot be verified until store rollout completes (user question, Sofia pick).
- Decision: 2027-01-01 — both specialist companions adopted (final, no draft runs): Winston arch-epic + contract.yaml (contract decisions user-confirmed in his session: bundle-scoped `clientProtocol` marker; creator-only delete for declared clients; "frozen is frozen for everything" incl. joins/invites/member-removal/owner-edits; clone of any owned wave; `listWaves` re-sort for all clients; pending-only public count; permanent informational status; dedupe archives duplicates; grouping level defaults CITY) and Sally ux-epic + DESIGN.md + EXPERIENCE.md + 5 mockups (zero open UX questions; user-facing term is "frozen", "seal" stays in requirement IDs).
- Decision: 2027-01-01 — AD-7 refines the UX companion (user-confirmed in Winston's session): the WaveDetail capture gate is `!isFrozen && isPinned` — capture on a wave detail screen requires the viewed wave unfrozen AND pinned (frozen releases via owner unfreeze, REQ-19; unpinned releases via pinning in the picker). The arch document governs; the UX companion updates at its next touch.
- Decision: 2027-01-01 — slicing draft (Sofia, pending user approval): 4 chunky journey stories in one ordered lane — 1 capture+compat spine → 2 seal/rescue → {3 guards+clone+lists ∥ 4 abuse+ban}; no horizontal layers. Entry 1 owns all 9 Phase 1 additive migrations + the `clientProtocol` injection (expand slice; atomic Phase 1 judged safe by the arch companion — a standalone migration story was rejected per the no-standalone-migration rule); lifecycle mechanics (unpin/re-pin/freeze clock) ride `assignPhotoToAutoWave` in entry 1; the `update.ts` lane (auto-wave reject + frozen rescue window + geo toggle) is owned by entry 2; production delivery folds into entry 4; all four are `hitl` (a person performs staging/production deploys per repo policy); REQ-24 owned by entry 2 (proves the full curation loop), REQ-33 dual-owned by 1+2 (column/sort/post bump vs comment/remove bump); Set-check fixes applied (REQ-03/REQ-37 proof clauses, geo-toggle clause, ban-presentation clause, UX/arch artifacts mirrored into `context`). Post-rollout Phase 2 cleanup stays deferred backlog.
- Dropped: 2027-01-01 — "your waves" strip on the waves detail screen: user ruling replaced the working reading (screen unchanged).
- Assumption: auto-wave "outside the geo bounds" reuses the existing anchor-string match with distance thresholds (DISTRICT 15 / CITY 50 / REGION 300 / COUNTRY 2000 km) — one definition needed for unpinning; mechanics settle at build time.
- Assumption: an unpinning timestamp is stored per auto wave (computed lazily at capture or by a background job) — freeze timing depends on it; mechanics settle at build time.
- Assumption: auto waves carry a first-class schema marker — today they are identifiable only by convention (`groupingLevel` + anchors + `open=false` + `createdBy`).
- Assumption: client version rides as a declaration the backend reads on gated mutations (injected where device proofs are injected today); absent declaration = old client = existing rules.
- Assumption: the existing photo-deletion path needs verification and a fix for multi-membership — its count update touches only one wave, and no creator/permission check is visible beyond the frozen gate.
- Open question: success measures — the input carries no OKRs; `Done when` checks stand as interim measures until the user sets targets. Owner: user.