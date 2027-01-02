---
id: 1
type: story
title: "One capture posts to many waves"
parent: epic-multi-wave-capture
covers: [REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-09, REQ-10, REQ-11, REQ-12, REQ-13, REQ-21, REQ-33, REQ-36, REQ-37]
invariants: [INV-1, INV-2, INV-3, INV-6]
context: [src/components/PhotosListFooter/index.js, src/hooks/useCameraCapture.js, src/screens/PhotosList/upload/photoUploadService.js, src/screens/WaveDetail/index.js, src/screens/PhotoSelectionMode/index.js, src/utils/gatedMutationLink.js, src/utils/groupingStorage.js, ../WiSaw.cdk/graphql/schema.graphql, ../WiSaw.cdk/lambda-fns/index.ts, ../WiSaw.cdk/migrations/20261210120000-create-device-join-grants.js, ../WiSaw.cdk/lambda-fns/controllers/waves/addPhoto.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/listWaves.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/autoGroupPhotosIntoWaves.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/_updatePhotosCount.ts, _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/arch-epic-multi-wave-capture.md, _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/contract.yaml, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/DESIGN.md, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-capture-picker.html]
after: []
refined: false
hitl: true
risk: high
plan_checkpoint: true
---

# One capture posts to many waves

## Description

Waves are WiSaw's topic groupings of photos; today one capture belongs to exactly one wave. This story makes one capture post to many: the user pins waves in a slide-up picker beside the capture button, and every capture lands in the user's pinned auto wave — the personal wave the system follows — plus every pinned wave. Store-published app versions lose nothing: the whole new rule set ships dormant behind a client-version declaration.

- **Picker and targeting.** A slide-up picker beside the capture button on every capture-capable screen; pin state persists across captures; a badge shows the target count before the shot; on a wave detail screen, capture is enabled only when the viewed wave is unfrozen and pinned.
- **Attach.** Three new backend operations: multi-wave attach (all-or-nothing, idempotent), capture-time auto-wave assignment (resolve/create/pin/unpin/re-pin), and the picker feed query.
- **Auto-wave lifecycle at capture.** Moving or a season switch unpins the old auto wave; returning before the one-month freeze re-pins it; a frozen auto wave rejects capture. The legacy auto-group batch survives for ungrouped legacy photos.
- **Compatibility spine.** Nine additive migrations plus a `clientProtocol` declaration injected at the existing gated-mutation site; every new rule is dormant for undeclared clients.

## Requirements

- **REQ-01 — Multi-wave posting:** WHEN a user captures a photo with one or more non-auto waves pinned, the app shall attach the photo to the user's pinned auto wave and to every pinned wave.
- **REQ-01 — All-or-nothing attach:** The backend shall attach a photo to every requested wave in a single transaction — all targets attach or none do.
- **REQ-01 — Idempotent attach:** WHEN a queued attach step is retried, the system shall not duplicate any wave membership.
- **REQ-02 — Capture-time auto assignment:** WHEN a user captures a photo, the system shall attach it to the user's pinned auto wave without user selection.
- **REQ-02 — Auto-wave creation:** IF no unfrozen auto wave matches the capture location and season, THEN the system shall create one owned by the capturing user.
- **REQ-03 — Legacy batch survives:** The system shall keep assigning each ungrouped legacy photo to its matching auto wave through the manual auto-group batch.
- **REQ-03 — Frozen auto skipped:** IF the matching auto wave is frozen, THEN the auto-group batch shall not attach the photo to it.
- **REQ-04 — Membership rejection:** IF the acting user is not a member of a target wave, THEN the system shall reject the attach — no partial membership results.
- **REQ-05 — Picker presence:** The app shall present a slide-up wave picker beside the capture button on every screen where photo capture is possible.
- **REQ-05 — Wave-detail capture gate (AD-7):** On a wave detail screen, the app shall enable capture only when the viewed wave is unfrozen and pinned.
- **REQ-06 — Picker contents:** The picker shall list only unfrozen waves, sorted by last activity, with the user's pinned auto wave at top and non-toggleable.
- **REQ-07 — Picker eligibility:** The picker shall show geo-ineligible waves as non-toggleable with a concrete reason, and shall hide unpinned auto waves.
- **REQ-08 — Persistent pinning:** The app shall persist each wave's pinned state across captures; WHEN a user unpins a wave, the app shall stop uploading photos to it.
- **REQ-08 — Legacy queue shape:** The app shall read an upload-queue item written by an earlier build with a single wave target as a one-element target list.
- **REQ-09 — Selection visibility:** The app shall show the count of pinned target waves before the capture is taken.
- **REQ-10 — Auto-wave class:** The system shall treat auto waves as a distinct wave class with a system-controlled lifecycle: pinned, unpinned, frozen.
- **REQ-11 — Unpinning:** WHEN the user moves outside a pinned auto wave's geo bounds, or a new season's auto wave becomes pinned, the system shall unpin the previous auto wave.
- **REQ-12 — Freeze timing:** The system shall freeze an unpinned auto wave one month after unpinning.
- **REQ-12 — Frozen capture rejection:** WHEN a declared client captures into a frozen auto wave, the system shall reject the attach.
- **REQ-13 — Re-pinning:** WHEN the user returns inside an unpinned auto wave's bounds before it freezes, the system shall re-pin it as the user's pinned auto wave.
- **REQ-21 — Geo rejection:** IF a photo's capture location lies outside the bounds of a geo-bound target wave, THEN the system shall reject the attach.
- **REQ-33 — Activity on post:** WHEN a photo is posted to a wave, the system shall bump that wave's last-activity timestamp; wave lists shall sort by last activity.
- **REQ-36 — Parallel semantics:** The system shall deliver new wave semantics only through interfaces existing clients never call or declare; a client that does not declare the new version shall keep existing behavior.
- **REQ-36 — Declared-client adds use multi-wave interface:** WHEN a declared client adds an existing photo to a wave, the app shall use the multi-wave add interface, never the single-wave move interface.
- **REQ-37 — Additive schema:** The system shall introduce new data only as additive fields, tables, and indexes; no destructive migration shall ship in Phase 1.

## Invariants & Boundaries

- Binding invariants: `INV-1` — membership gate; `INV-2` — one auto wave per photo; `INV-3` — one pinned auto wave; `INV-6` — backwards compatibility.
- Must not change: friend P2P connection mechanics; the existing single-wave move semantics for undeclared clients; the legacy auto-group batch's anchor/season matching rules; the waves detail screen's structure (the picker is additive to its capture footer).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| [REQ-01] | Declared build; two manual waves pinned; capture | Photo row attached to the pinned auto wave and both pinned waves; queue item completes | Automated test at the upload-service seam + live app check |
| [REQ-01 atomic] | One pinned target where the user is not a member | No membership created on any target; item stays queued for retry | Negative automated test |
| [REQ-01 idempotent] | Attach step re-run after a failure | No duplicate membership rows | Automated test (conflict-tolerant insert) |
| [REQ-02] | First-ever capture; no matching auto wave exists | Auto wave created (owner = capturing user, closed) and photo attached | Automated backend test |
| [REQ-03] | Legacy batch run over ungrouped legacy photos | Each photo attaches to its matching auto wave; a frozen matching auto wave is skipped | Automated backend test |
| [REQ-04 / REQ-21] | Attach to a non-member wave / a geo-out-of-bounds wave | Rejection with a reason; no partial attach | Negative automated test |
| [REQ-05..07, REQ-09] | Open picker on the feed and on a wave detail screen | Unfrozen only, last-activity order, pinned auto top non-toggleable, geo-ineligible rows with reason, unpinned autos hidden; badge shows count; wave-detail capture disabled unless unfrozen and pinned | Live app UI check against mockup states |
| [REQ-08] | Unpin a wave; capture again; restart the app | No membership on that wave; pin state survives the restart | Live app check |
| [REQ-08 legacy queue] | Queue item written with a single wave target by the old shape | Read as one-element target list; attaches correctly | Automated test at the queue-reader seam |
| [REQ-10..13] | Capture in another city; capture in a new season; return before freeze; capture after freeze | Old auto wave unpinned; new auto wave created/pinned; re-pin clears the unpin timestamp; frozen auto wave rejects | Automated backend lifecycle test |
| [REQ-33] | Post a photo to a wave | Last-activity timestamp bumps; wave list re-sorts by it | Automated backend test |
| [REQ-36 / REQ-37 / INV-6] | Store-version build, no declaration, against Phase 1 backend | Posting, deleting, commenting, auto-group, friends unchanged; schema diff additive-only | Manual smoke on a store build (human-deployed staging) + migration review |
| Phase 1 rehearsal | Up/down all 9 migrations in staging; step-5 archive reconstruction | Down migrations run; reconstructed rows match the live table | Human-run staging rehearsal (the check beyond criteria — risk high) |

Verify: On a human-deployed staging backend, a store-version build posts, deletes, comments, auto-groups, and establishes friends with unchanged behavior; on a declared dev build, capture with two pinned waves and observe the photo in the pinned auto wave and both pinned waves after the queue drains.

## References

- parent — _bmad-output/epic-multi-wave-capture/epic-multi-wave-capture.md, Requirements / Invariants / Done when
- architecture — _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/arch-epic-multi-wave-capture.md (AD-1, AD-2, AD-5, AD-6, AD-7, AD-8, AD-9; Phase 1 migrations 1-9; Verification gates)
- architecture — _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/contract.yaml (rules, schemaAdditions, newMutations addPhotoToWaves/assignPhotoToAutoWave, newQueries listPickerWaves, migrationSequence, rollout)
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/DESIGN.md#components
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md#component-patterns
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md#key-flows
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md#state-patterns
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-capture-picker.html

## Notes

- Decision: 2027-01-01 — this story owns all nine Phase 1 migrations and the `clientProtocol` injection (expand slice; no standalone migration story — split approved).
- Decision: 2027-01-01 — auto-wave lifecycle mechanics (REQ-11..13) ride capture-time assignment in this story; their display lands in story 3.
- HITL steps: a person deploys the Phase 1 backend to staging; a person runs the old-client smoke on a store-version build.
- Risk high — the check beyond criteria: the staging migration rehearsal, including step-5's archive reconstruction, before any production deploy.
- Assumption (from the epic): out-of-bounds detection reuses the anchor-string match with distance thresholds; pin transitions evaluate lazily at capture-time assignment and the picker query — no background job.