---
id: 4
type: story
title: "Reports keep the corpus honest"
parent: epic-multi-wave-capture
covers: [REQ-26, REQ-27, REQ-28, REQ-29, REQ-30, REQ-31, REQ-32]
invariants: [INV-7]
context: [../WiSaw.cdk/lambda-fns/controllers/photos/create.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/reportWavePhoto.ts, ../WiSaw.cdk/lambda-fns/controllers/abuseReports/create.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/dismissWaveReport.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/banUserFromWave.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/listWaveAbuseReports.ts, src/components/Photo/reducer.js, src/components/PhotoActionButtons/index.js, src/hooks/usePhotoActions.js, src/screens/WaveModeration/index.js, src/components/PhotosListFooter/index.js, _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/arch-epic-multi-wave-capture.md, _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/contract.yaml, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/DESIGN.md, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-photo-actions.html, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-moderation.html]
after: [1, 2]
refined: false
hitl: true
risk: medium
---

# Reports keep the corpus honest

## Description

Every user can see how much abuse a photo has drawn and add one report: a required reason on a wave, none on the global feed. Accumulate more than three reports against a user's photos in ten days and that user can no longer post new photos anywhere — until the reports age out; the ban is computed from the rolling window and never stored. Owners keep moderation human: dismiss, remove from wave, ban from wave. Reports on photos in frozen waves are recorded for administrators and are invisible and ban-neutral everywhere. This story also delivers the epic: the final backend ships with every new rule dormant, and the production old-client smoke passes.

- **Report intake.** One report per user per photo — deduped, first preserved; wave-scoped requires a non-empty reason; the global feed needs none.
- **Public count.** The pending-report count per photo, visible to every user at all times — a seal never hides it.
- **Posting ban.** More than three pending reports against a user's photos in ten days blocks new photo posts for declared clients; it lifts as reports age out; old clients keep the legacy all-time ban.
- **Moderation.** Owner-only dismiss, remove, and ban for declared clients; dismissed reports stay listed with a Dismissed marker and never count; reports on frozen-wave photos are informational — recorded with reason, shown to no user, counted in neither count nor ban, admin-visible at database level.
- **Ban presentation.** Dimmed capture button with an info message on tap; commenting, removing, and picker browsing stay unaffected.

## Requirements

- **REQ-26 — Dedupe:** The system shall accept at most one report per user per photo.
- **REQ-26 — Repeat report:** WHEN a user reports a photo they already reported, the system shall create no new record and return the existing report — an idempotent upsert that preserves the first report.
- **REQ-27 — Reason by scope:** The system shall require a non-empty reason for a wave-scoped report from a declared client, and shall accept a global-feed report without a reason.
- **REQ-28 — Public count:** The system shall show the abuse-report count per photo to every user at all times; the count shall include pending reports only and shall never be hidden by a seal.
- **REQ-29 — Posting ban:** IF a declared client has more than three pending reports against their photos within the past ten days, across all contexts, THEN the system shall reject their new photo posts.
- **REQ-30 — Ban aging:** The system shall lift a posting ban when counted reports in the ten-day window fall to three or fewer; the system shall compute the ban from the rolling window and never store ban state.
- **REQ-31 — Dismissal:** The system shall let the wave owner dismiss abuse reports; dismissed reports shall not count toward the posting ban; the system shall never remove reports.
- **REQ-31 — Dismissed marker (UX rule):** The app shall keep dismissed reports listed with a Dismissed marker.
- **REQ-32 — Information-only:** IF a report targets a photo that belongs to any frozen wave, THEN the system shall record it with its reason, show it to no user, count it in neither the public count nor the posting ban, and make it available to administrators for analysis.
- **REQ-32 — Informational permanence:** Once recorded informational, the system shall keep the report informational.
- **REQ-32 — Moderation visibility:** The moderation report list shall exclude informational reports for all clients.
- **REQ-31 — Owner-only gate (AD-11):** For declared clients, the system shall gate report dismissal and wave ban to the wave owner.
- **REQ-31 — Moderation surface (UX rule):** The app's moderation surface shall offer Dismiss, Remove from wave, and Ban from wave, owner-only.
- **REQ-29 — Ban presentation (UX rule):** The app shall show the posting-ban state as a dimmed capture button with an info message on tap; commenting, removing, and picker browsing shall remain available.
- **REQ-36 — Old clients preserved:** A client that does not declare the new version shall keep the legacy all-time ban (all statuses) and today's facilitator-gated moderation.

## Invariants & Boundaries

- Binding invariants: `INV-7` — reports persist (dismissal preserves the record; dedupe archives duplicates rather than deleting them).
- Must not change: old clients' legacy all-time ban and facilitator moderation gate; the global-feed report entry point; the automatic posting ban must not blur with the owner's manual wave ban — two levers, distinct labels.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| [REQ-26] | Same user reports the same photo twice (declared) | No second record is created — the existing report is returned; the app shows the already-reported state | Automated test + live check |
| [REQ-27] | Wave-scoped report with empty reason; global-feed report with no reason | Wave-scoped refused with inline validation hint; global-feed accepted | Automated test + live check |
| [REQ-28] | Report a photo, then seal it | Count visible to every user at all times, pending only, never hidden by the seal | Live check |
| [REQ-29 / REQ-30] | Four pending reports against one user's photos within ten days, across contexts (declared) | New photo posts rejected everywhere; with three, allowed; aging a report out re-enables posting with no stored ban state | Automated test at the createPhoto seam — both branches: declaration absent → legacy all-time ban; present → rolling window |
| [REQ-31] | Owner dismisses a report; non-owner attempts dismissal (declared) | Dismissal keeps the report listed with a Dismissed marker and stops counting it; non-owner rejected | Automated test + live check (mockup key-moderation) |
| [REQ-32] | Report a photo that belongs to a frozen wave | Recorded with reason, status informational; hidden from the moderation list and all user surfaces; counted in neither count nor ban; visible at database level for admins | Automated test + admin database check |
| [REQ-32 visibility] | List wave abuse reports (any client) | Informational reports never appear; pending and dismissed listing unchanged | Automated test |
| [AD-11 owner-only] | Non-owner attempts wave ban (declared) | Rejected; owner-only surface: Dismiss / Remove from wave / Ban from wave | Negative automated test + live check |
| [REQ-29 presentation] | Banned user opens the capture bar | Capture button dimmed; tap shows the info message; commenting, removing, picker browsing unaffected | Live UI check per DESIGN.md ban state |
| [REQ-36 old clients] | Store-version build against the deployed backend | Legacy all-time ban and facilitator moderation gate behave as today | Manual smoke (human-deployed staging, then production) |
| Production delivery | Final backend deployed; all new rules dormant without declaration | Old-client smoke passes against production | Human deploy + human-run smoke |

Verify: On a human-deployed staging (then production) backend with a declared dev build: file four reports against one user's photos and observe their capture button dimmed with the ban message; dismiss one report and observe posting re-enabled; on a store-version build, the legacy all-time ban still applies.

## References

- parent — _bmad-output/epic-multi-wave-capture/epic-multi-wave-capture.md, Requirements / Invariants / Done when
- architecture — _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/arch-epic-multi-wave-capture.md (AD-10, AD-11; Report -> seal -> ban flow)
- architecture — _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/contract.yaml (abuseModel, changedMutations createPhoto/reportWavePhoto/createAbuseReport/dismissWaveReport/banUserFromWave, changedQueries listWaveAbuseReports)
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/DESIGN.md#components
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md#component-patterns
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md#key-flows
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-photo-actions.html
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-moderation.html

## Notes

- Decision: 2027-01-01 — production delivery folds into this story (split approved): a person deploys the final backend and runs the production old-client smoke.
- Note: a second report on the same photo errors for old clients too — the database-level dedupe cannot exempt them (accepted degradation, contract.yaml; the first report is preserved, INV-7 safe).
- HITL steps: a person deploys the final backend; a person runs the production old-client smoke.
- Risk medium — the ban is computed, never stored: wrong window arithmetic either wrongly bans or lets spammers through.