---
template: arch-epic
title: "Multi-Wave Capture — Epic Technical Design"
status: final
created: "2027-01-01"
updated: "2027-01-01"
sources:
  - "../epic-multi-wave-capture.md"
  - "../forge-multi-wave-capture/forge-multi-wave-capture.md"
  - "../ux-epic-multi-wave-capture/ux-epic-multi-wave-capture.md"
---

# Multi-Wave Capture — Epic Technical Design

Technical design for the multi-wave capture epic against the live WiSaw codebase. This document is the epic's shared contract layer: story seams, schema and migrations, state flows, and the architecture decisions (`AD-n`) that two builders must agree on before slicing stories. Per-story file and task lists are deliberately excluded — `bmad-agent-dev` plans those against the code at build time.

Companion: [contract.yaml](contract.yaml) is the canonical machine-readable contract for the GraphQL surface this epic adds or changes.

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine)
- [Codebase grounding](#codebase-grounding)
- [Story seam contracts](#story-seam-contracts)
- [Data schema and migrations](#data-schema-and-migrations)
- [Component and state flows](#component-and-state-flows)
- [AI and probabilistic boundaries](#ai-and-probabilistic-boundaries)
- [Invariants and decisions](#invariants-and-decisions)
- [Stack](#stack)
- [Spine impact and deferred](#spine-impact-and-deferred)
- [Open questions](#open-questions)

## Context and inherited spine

**Altitude.** This is a standalone epic — there is no parent `arch-spine` and no parent PRD (Decision 2027-01-01: "standalone epic altitude"). The paradigm, operational boundary, and telemetry hook are therefore stated inline below. `AD-n` identifiers start at `AD-1` because no parent spine or sibling `arch-epic` document exists to continue from.

**Driving ticket and decision authority.** The [epic ticket](../epic-multi-wave-capture.md) (`epic-multi-wave-capture`, `refined: true`, `risk: high`) owns 37 requirements (`REQ-01`..`REQ-37`) and 8 invariants (`INV-1`..`INV-8`). Its `sources:` entry — the [forge record](../forge-multi-wave-capture/forge-multi-wave-capture.md) (`status: hardened`) — is the single decision authority for this epic and carries the code-level evidence. Where this document and the forge record differ, the difference is flagged as a decision that overrides the driving ticket so the ticket can be updated.

**Terminology.** Waves use **pinned/unpinned** (the user renamed active/inactive on 2027-01-01; the epic governs). The forge record predates the rename and still says active/inactive; uploads target pinned waves only, functionality unchanged. This document uses pinned/unpinned throughout.

**Paradigm (inline, standalone).** A two-repo system:
- **WiSaw** (this repo) — Expo SDK 58 / React Native / Expo Router / Jotai / Apollo GraphQL client. Screens in `src/screens/<Name>/index.js`; GraphQL queries are inline `gql` literals in `src/screens/*/reducer.js`; theme tokens in `src/theme/sharedStyles.js`.
- **WiSaw.cdk** (`../WiSaw.cdk`) — AWS backend: Lambda controllers under `lambda-fns/controllers/`, GraphQL schema at `graphql/schema.graphql`, Postgres via `psql.ts`, Sequelize migrations under `migrations/`. AppSync dispatches every resolver through a single Lambda entrypoint (`lambda-fns/index.ts`).

**Operational boundary.** Backend changes land in `../WiSaw.cdk` on a `feat/<slug>` branch with its plan in `../WiSaw.cdk/_bmad-output/`; app changes land in this repo on a `feat/<slug>` branch. This epic spans both repos; every backend item is a `WiSaw.cdk` deliverable.

**Telemetry hook.** The Lambda dispatcher wraps every resolver in `traceWrap('handler', …, { fieldName })` (`lambda-fns/index.ts`). New mutations and the version-gate branch inherit this hook — no new telemetry infrastructure is introduced. The existing per-mutation attestation gate (`assertMutationAttested`, reading `event.arguments.deviceUUID` before the resolver runs) is the structural model the version declaration follows.

**Inherited sibling.** The UX companion [ux-epic-multi-wave-capture](../ux-epic-multi-wave-capture/ux-epic-multi-wave-capture.md) (final) fixes the screen surfaces this design feeds: the picker trigger beside the capture button in `PhotosListFooter` on both capture-capable screens, the shared `WaveCard`/`WavePhotoStrip` list pattern, and the delete-vs-remove and abuse-report surfaces. Its open UX questions are cross-referenced in [Open questions](#open-questions) where they change a backend contract.

## Codebase grounding

Every seam below was read in the live repos on 2027-01-01. These are the facts the design builds on; nothing here is asserted from memory.

### Backend — WiSaw.cdk

**Schema (`graphql/schema.graphql`, 696 lines).** `Wave` carries `waveUuid, name, description, createdBy, freezeMode (AUTO|FROZEN|UNFROZEN), location, radius, groupingLevel, anchorLocality/District/Region/Country, photos, photosCount, open, splashDate, freezeDate, isFrozen, myRole, joinUrl, createdAt, updatedAt`. There is **no auto-wave marker, no `deactivatedAt`, no `lastActivityAt`**. `Photo` carries `commentsCount, watchersCount, active, lastComment, locality/district/region/country` — **no `reportsCount`**. `AbuseReport` exposes `id, photoId, uuid, createdAt, updatedAt` — **no `description`**; the DB table additionally holds `waveUuid` (null = global feed), `status` (default `pending`), `reviewedBy`, `reviewedAt`. `Comment` is photo-level (`photoId`), soft-deleted via `active=false`.

**Wave tables (`migrations/`).** `Waves(waveUuid PK, name, description, createdBy, createdAt, updatedAt, location, radius, groupingLevel, anchor*, open, splashDate, freezeDate, freezeMode, photosCount)`. `WavePhotos` has composite PK `(waveUuid, photoId)` — **multi-membership is already structurally possible**; one-wave-per-photo is enforced only at the application layer. `WaveUsers` has composite PK `(waveUuid, uuid)` and `role STRING(12) DEFAULT 'contributor'`; the role ladder in `_assertWaveRole.ts` is `contributor:1, facilitator:2, owner:3`. `AbuseReports(id int PK, uuid, photoId, waveUuid, status, reviewedBy, reviewedAt)` — **no unique constraint on `(uuid, photoId)`**.

**Mutation controllers (`lambda-fns/controllers/`).**
- `photos/create.ts` — `createPhoto(photoId, uuid, lat, lon, video)`: reverse-geocodes to locality fields, then an **all-time** abuse check — `COUNT(*)` of `AbuseReports` joined to the user's photos; `> 3` throws `'You are banned'` (idempotent if the photo row already exists). It does **not** assign the photo to any wave.
- `photos/delete.ts` — `deletePhoto(photoId, uuid)`: inline frozen-wave check **with an owner exemption** (`frozenCheck.rows[0].role !== 'owner'` → throw), soft-deletes (`active=false`), then updates `photosCount` for **one** wave only (`LIMIT 1`). **No creator/permission check beyond the frozen gate** — any user can soft-delete any unsealed photo (the forge's flagged gap; fixed for declared clients by [AD-14](#ad-14--deletephoto-multi-membership-fix-and-creator-check), user confirmed 2027-01-01).
- `waves/addPhoto.ts` — `addPhotoToWave(waveUuid, photoId, uuid)`: **MOVE semantics** — membership gate (`_getWaveRole` null → reject), owner freeze exemption on the target, source-frozen check (moving out of a frozen source requires source-owner), wave-level ban check (`_assertNotBanned`), geo bounds (`_assertGeoBounds`), then `SELECT … LIMIT 1` + `DELETE` from the old wave + `INSERT` into the new one.
- `waves/removePhoto.ts` — `removePhotoFromWave`: owner can always remove (even from frozen); facilitator only when unfrozen; contributor only removes their own photo from an unfrozen wave.
- `waves/_isPhotoInFrozenWaveForUser.ts` — owner/facilitator exemption (returns false for a wave owner/facilitator of a frozen wave holding the photo); used by `comments/create.ts`. `waves/_isPhotoInFrozenWave.ts` — absolute (no exemption); used by `comments/delete.ts`.
- `waves/reportWavePhoto.ts` — membership gate, `INSERT … status='pending'`, **no dedupe**. `abuseReports/create.ts` — global-feed report (`photoId, uuid`), no wave context, no dedupe, no reason.
- `waves/dismissWaveReport.ts` — **facilitator+ gate**, wave-scoped reports only, wave must not be date-frozen, sets `status='dismissed'` + `reviewedBy/reviewedAt`. `waves/listWaveAbuseReports.ts` — facilitator+ gate, lists all wave reports (no status filter).
- `waves/banUserFromWave.ts` — facilitator+ gate, unfrozen wave, target must be a non-owner member; deletes the target's `WavePhotos` + membership, inserts `WaveBans`. This is a **wave-level** ban, distinct from the global report-based ban in `createPhoto`.
- `waves/_updatePhotosCount.ts` — sets `photosCount`, `updatedAt = MAX(Photos.createdAt)`, and **slides `freezeDate = last_photo_date + 1 month`** for every wave. This slide is today's legacy auto-wave freeze mechanism.
- `waves/autoGroupPhotosIntoWaves.ts` — manual per-user batch (advisory lock): find-or-create by anchor-string match + distance fallback (`_autoGroupGeo.ts`, `DISTANCE_THRESHOLDS_KM` = DISTRICT 15 / CITY 50 / REGION 300 / COUNTRY 2000), season via `_seasonKey.ts` (`getSeasonKey`), new waves `open=false`, `freezeMode='AUTO'`, `splashDate=photoDate`, `freezeDate=photoDate+1mo`, owner role. "Ungrouped" = photos with no `WavePhotos` row. `MAX_PHOTOS_PER_WAVE=1000`, `BATCH_LIMIT=1000`.
- `waves/listWaves.ts` — `ORDER BY "Waves"."updatedAt" DESC, waveUuid ASC`; returns each wave with up to 5 photos (strip) and computed `isFrozen`. No status filtering: the management screen shows every wave regardless of pin/freeze state (`REQ-34`), and Phase 1 adds no filter — only the sort key changes (AD-9).
- `waves/update.ts` — owner-only; can set `name/description/lat/lon/radius/open/splashDate/freezeDate/freezeMode/groupingLevel/anchors`.
- `waves/mergeWaves.ts` — owner of target **and** of every source; moves `WavePhotos` rows, merges `WaveUsers`, deletes sources. **No auto-wave exclusion.**
- Freeze helpers: `_isWaveFrozen.ts` (`FROZEN` mode, or `AUTO` mode outside the `splashDate..freezeDate` window); `_assertNotDateFrozen.ts` checks **only the date window** — it does **not** block `freezeMode='FROZEN'` waves, so `dismissWaveReport`/`banUserFromWave` today can act on a manually frozen wave (a latent inconsistency the new paths fix).

**Dispatcher (`lambda-fns/index.ts`).** One AppSync entrypoint maps `event.info.fieldName` → `{ resolver, getArgs }`. The attestation gate reads `event.arguments?.deviceUUID` for gated mutations **before** the resolver runs; `getArgs` then flows a fixed argument subset to each controller. Resolvers do **not** see `event.arguments` directly — a new declaration must be added to `getArgs` for the mutations that branch on it.

### App — WiSaw

**Version-gate injection point (`src/utils/gatedMutationLink.js`).** A central `ApolloLink` rewrites every gated mutation document to inject `$deviceUUID: String` + `deviceUUID: $deviceUUID` (AppSync binds only variables the operation declares — rewriting `operation.variables` alone is invisible to the server). `GATED_MUTATION_NAMES` is the 30-name gated set (36 mutations minus 6 exempt) and is documented as the **only** app-side place to update when the gate list changes. This is the single site the client-version declaration rides.

**Capture → upload pipeline.** `useCameraCapture.takePhoto({ cameraType, waveUuid })` → `enqueueCapture` → `queueFileForUpload({ cameraImgUrl, type, location, waveUuid })` stores **one** `waveUuid` on the queue item → `processCompleteUpload` (`src/screens/PhotosList/upload/photoUploadService.js`) does three-state photo detection (`getPhotoById`: ACTIVE/INACTIVE/MISSING) → `createPhoto` → S3 upload → a single `addPhotoToWave` when `waveUuid` was set. Capture entry points: `PhotosList` (global feed, no `waveUuid`) and `WaveDetail` (passes its `waveUuid`); both render `PhotosListFooter` with the capture button.

**Pin-precedent storage (`src/utils/groupingStorage.js`).** AsyncStorage grouping settings (`@grouping:groupingLevel`, default `CITY`, enabled, last-trigger coords) — the established pattern for client-persisted grouping/pin state.

**List + picker components.** `WaveCard` (photo strip + name + frozen snowflake + count + role badge) over `WavePhotoStrip` (paginated 80×80 thumbs, lazy `fetchWavePhotos`) is the shared list pattern (`REQ-35`): every wave list renders cards with a horizontal photo strip and one shared derived status — a class marker plus exactly one lifecycle state. The backend supplies everything the derived status needs (`isAutoWave`/`isPinnedAuto` for class; freeze state, `lastActivityAt`, `photosCount` for lifecycle); the rendering contract itself lives in the UX companion. `WaveSelectorModal` is the existing bottom-sheet wave picker (move/remove/create) — the capture picker is a new surface but inherits this idiom. Report flow: `reportWavePhoto` (wave-scoped) from `usePhotoActions`/`PhotoActionButtons`; `createAbuseReport` (global) from `Photo/reducer.js`. PhotoSelectionMode adds photos via `addPhotoToWave` per photo (MOVE semantics — the new app must switch these to an add-semantics mutation).

**App version.** `package.json` `version: 7.7.2`, `versionCode: 763`, surfaced through `app.config.js` `extra`. Not used as the declaration value — AD-1 locks a bundle-scoped protocol marker instead (user confirmed 2027-01-01).

## Story seam contracts

This epic's stories meet at the GraphQL surface below. [contract.yaml](contract.yaml) is the canonical machine-readable contract; the tables here are the human summary. Three kinds of change:

1. **Additive schema** (REQ-37): new fields/columns/tables and new **optional** mutation arguments. AppSync binds only variables the operation declares, so old clients' documents are untouched.
2. **Parallel mutations** (REQ-36): new names only the new app calls; existing mutations keep today's semantics for old clients — except where a DB-level constraint (report dedupe, migration step 6) or an all-client correctness fix (`deletePhoto` count, AD-14) reaches every client; both are disclosed in the tables below.
3. **Version-gated behavior** (REQ-36, `INV-6`): existing mutations branch on the client declaration — absent = old client = existing rules; present = new rules.

Rejections follow the existing controller throw pattern (plain error strings — this epic defines no error-code contract); `addPhotoToWaves` runs in a single transaction (all targets attach or none). `REQ`/`INV` definitions live in the [epic ticket](../epic-multi-wave-capture.md).

### New operations (new-app only)

| Operation | Kind | Purpose | Requirements |
| --- | --- | --- | --- |
| `addPhotoToWaves(photoId, uuid, waveUuids)` | mutation | Add one photo to many waves (add semantics, no move); per-target membership + frozen + geo gates; idempotent | REQ-01, REQ-04, REQ-18, REQ-21, REQ-24 |
| `assignPhotoToAutoWave(photoId, uuid, groupingLevel)` | mutation | Capture-time auto assignment: resolve/create/pin the user's auto wave for the photo's location+season, then attach | REQ-02, REQ-10..13, INV-2, INV-3 |
| `cloneWave(waveUuid, uuid)` | mutation | Clone an (auto) wave into a new non-auto wave sharing the same photo rows, snapshotted at clone time | REQ-15, REQ-16, REQ-17 |
| `listPickerWaves(uuid, lat, lon)` | query | Picker feed: unfrozen waves, last-activity order, pinned-auto top, geo eligibility + reason | REQ-05..07, REQ-33 |

### Changed behavior (version-gated on the declaration)

| Operation | Old client (absent) | New client (present) |
| --- | --- | --- |
| `createPhoto` | all-time abuse count `> 3` ban | rolling 10-day pending-report ban (REQ-29/30) |
| `deletePhoto` | owner exemption on frozen; photosCount fix applies to ALL clients (AD-14 — not version-gated) | record-level seal (REQ-4/25); creator-only delete (user confirmed) |
| `createComment` / `deleteComment` | owner/facilitator exemption | absolute seal (REQ-4) |
| `removePhotoFromWave` | owner may remove from frozen | nobody removes from a frozen wave; unfreeze rescue instead (REQ-18/19) |
| `reportWavePhoto` / `createAbuseReport` | no app-level dedupe, no reason; the DB-level unique constraint still rejects a second report per user+photo (accepted degradation — first report preserved, INV-7) | dedupe per user+photo; reason required (wave-scoped); info-only on sealed photos (REQ-26/27/32) |
| `dismissWaveReport` | facilitator+ gate | owner-only gate (REQ-31) |
| `banUserFromWave` | facilitator+ gate | owner-only gate (UX companion, final: ban action kept — Dismiss · Remove · Ban) |
| `updateWave` / `deleteWave` / `mergeWaves` | any wave | reject user actions on auto waves (REQ-14/17/19) |
| `addPhotoToWave` | MOVE semantics (unchanged) | rejected — new clients must use `addPhotoToWaves` (protects multi-membership) |
| `joinOpenWave` / `joinWaveByInvite` / `createWaveInvite` / `revokeWaveInvite` / `assignFacilitator` / `removeFacilitator` / `removeUserFromWave` | standard rules | reject on auto waves (REQ-14/INV-8); join, invite, and member-removal also reject on V2-frozen waves (REQ-18, AD-16) |

### Additive schema fields

| Type | Field | Purpose |
| --- | --- | --- |
| `Wave` | `isAutoWave`, `deactivatedAt`, `lastActivityAt` | auto-wave class marker; unpin timestamp / freeze clock; activity sort (REQ-10/12/33) |
| `Photo` | `reportsCount` | public abuse-report count (REQ-28) |
| `AbuseReport` | `description` | report reason (REQ-27/32) |
| gated mutations | optional `clientProtocol` | the version declaration (REQ-36) |

## Data schema and migrations

All Phase 1 changes are **additive** (REQ-37): new nullable/defaulted columns, new indexes, new endpoints. Destructive migrations are deferred to post-rollout (REQ-37, epic Decision 2027-01-01).

### Phase 1 — ships with the backend, before any new app

Sequenced so each step is independently reversible except where noted.

| # | Migration | Detail | Rollback safety |
| --- | --- | --- | --- |
| 1 | `Waves` columns | add `isAutoWave BOOLEAN NOT NULL DEFAULT false`, `deactivatedAt TIMESTAMP NULL`, `lastActivityAt TIMESTAMP NULL` | drop columns; old code ignores them |
| 2 | `Waves` backfill | `lastActivityAt = updatedAt` for all rows | reversible (re-derive from `updatedAt`) |
| 3 | `Waves` pin index | partial unique `UNIQUE (createdBy) WHERE isAutoWave AND deactivatedAt IS NULL` (enforces INV-3) | drop index |
| 4 | `AbuseReports` columns | add `description TEXT NULL`; widen `status STRING(12) → STRING(16)` (to hold `informational`) | drop column / narrow |
| 5 | `AbuseReports` dedupe | collapse existing duplicates per `(uuid, photoId)`: keep the earliest in the live table, move the rest to `AbuseReports_archive` (**irreversible in place; reconstructable only from the archive** — see note) | archive retains every row; no report is destroyed (INV-7) |
| 6 | `AbuseReports` constraint | `UNIQUE (uuid, photoId)` (enforces REQ-26) | drop constraint |
| 7 | `Photos` column | add `reportsCount INT NOT NULL DEFAULT 0`; backfill = pending-report count per photo | drop column |
| 8 | GraphQL schema | additive fields (`Wave.isAutoWave/deactivatedAt/lastActivityAt`, `Photo.reportsCount`, `AbuseReport.description`), optional `clientProtocol` on branching mutations, optional `description` on the two report mutations, new mutations + `listPickerWaves` query | revert schema; old clients unaffected |
| 9 | Resolver dispatch | extend `getArgs` for branching mutations with `clientProtocol`; register new handlers | revert deploy |

**Note on step 5 (dedupe).** The unique constraint (step 6) cannot exist while duplicate `(uuid, photoId)` rows remain. Destroying duplicate rows would contradict `INV-7` ("the system shall never remove abuse reports"), so duplicates are **archived**, not deleted: every historical report row survives in `AbuseReports_archive` and remains available for admin analysis. Archived duplicates do not count toward the legacy all-time ban — the ban query reads only the live table — a deliberate, accepted effect of enforcing `REQ-26`.

**Phase 2 — post-rollout (deferred backlog, not epic stories).** Facilitator→participant role remap and code-reference removal; freeze-exemption removal; legacy auto-wave marker backfill + legacy freeze-semantics migration; retirement of the version-gate old-path branches. These cannot be verified until store rollout completes (epic Decision 2027-01-01) and are tracked as a backlog item, not as stories.

### Rollout sequencing

1. Backend deploys Phase 1. Every new rule stays dormant — an absent `clientProtocol` yields legacy behavior, so store-published clients are unaffected (`INV-6`).
2. The new app ships with the picker, the new mutations, and `clientProtocol` injection.
3. Store rollout completes; post-rollout cleanup (Phase 2) becomes verifiable.

### Verification gates

The dormant-then-activated rollout is an assertion until these run — all before the Phase 1 deploy:

1. **Version-gate branch tests.** For every mutation in `changedMutations`, a jest suite (`npx jest --watchman=false`) asserts both branches: `clientProtocol` absent → legacy rules; present → new rules.
2. **Old-client smoke (`INV-6`).** Manual smoke of the five protected operations — posting photos, deleting photos, adding and removing comments, photo auto-grouping, establishing friend connections — against a Phase 1 backend with no declaration, on a store-version build. One expected difference, not a regression: a second abuse report on the same photo errors for old clients too (the DB-level dedupe cannot exempt them — migration step 6; the first report is preserved).
3. **Migration rehearsal.** Up/down rehearsal of all 9 steps in staging before any production deploy. Step 5 has no down-migration — its reversal is reconstruction from `AbuseReports_archive`, which the rehearsal explicitly verifies (create the archive, run the dedupe, restore, compare row counts).

## Component and state flows

### Capture → upload (new app)

```mermaid
sequenceDiagram
    participant U as User
    participant P as Picker (slide-up)
    participant Q as Upload queue (AsyncStorage)
    participant C as createPhoto
    participant A as assignPhotoToAutoWave
    participant M as addPhotoToWaves
    U->>P: open, pin/unpin waves
    P->>Q: persist manual pins (AsyncStorage)
    U->>Q: capture (badge shows pinned count)
    Q->>Q: queue item carries waveUuids[] + location
    Q->>C: createPhoto (unchanged; ban check branches on clientProtocol)
    C-->>Q: photo row (geocoded)
    Q->>A: assign auto wave (resolve/create/pin; idempotent)
    Q->>M: add to pinned manual waves (add semantics; idempotent)
    Note over Q: any step fails -> item stays queued, retried;<br/>all attach steps are idempotent (ON CONFLICT DO NOTHING)
```

The picker badge shows the count of pinned target waves before the capture is taken (`REQ-09`), and pin state persists across captures and app updates (`REQ-08`, AD-7). On `WaveDetail` the same picker appears beside the capture button, and capture stays disabled until the viewed wave is unfrozen and pinned (AD-7, user decision 2027-01-01). Legacy queue items (single `waveUuid`, written by an old app build before an update) are read by the new app as a one-element `waveUuids` list — the queue persists across app updates, so the new reader must accept the old shape.

### Auto-wave lifecycle (state)

```mermaid
stateDiagram-v2
    [*] --> Pinned: capture creates/finds auto wave (INV-3)
    Pinned --> Unpinned: user moves out of geo bounds OR season switch (REQ-11); deactivatedAt = now
    Unpinned --> Pinned: user returns in bounds before freeze (REQ-13); deactivatedAt cleared
    Unpinned --> Frozen: deactivatedAt + 1 month (REQ-12)
    Frozen --> [*]: dead — no re-pin, no user actions; clone is the only escape (REQ-14/15)
```

- **Pinned** ⟺ `isAutoWave AND deactivatedAt IS NULL`. The partial unique index (Phase 1 step 3) holds exactly one pinned auto wave per user (`INV-3`).
- The freeze clock is `deactivatedAt + 1 month`. `freezeDate` is kept in sync (`unpin → freezeDate = deactivatedAt + 1 month`; `re-pin/create → freezeDate = far-future sentinel`) so legacy readers (`_isWaveFrozen`) see a consistent frozen state for old clients; `_updatePhotosCount` **skips** the `freezeDate` slide for `isAutoWave` rows so the deactivatedAt clock is not drifted.
- Pin transitions are evaluated **lazily** at capture-time assign and at `listPickerWaves` (the only points the system learns the user's location). No background job is introduced — the system cannot observe movement between these points (`INV`-neutral; mechanics settle at build time per the epic assumption).

### Version-gate decision (per gated mutation)

```mermaid
sequenceDiagram
    participant App as New app link
    participant D as Dispatcher (index.ts)
    participant G as Attestation gate
    participant R as Resolver
    App->>D: mutation (deviceUUID + clientProtocol injected)
    D->>G: assertMutationAttested(uuid, deviceUUID)
    G-->>D: pass
    D->>R: resolver(...getArgs incl. clientProtocol)
    alt clientProtocol present
        R->>R: new rules (seal, rolling ban, auto-wave guard)
    else clientProtocol absent
        R->>R: legacy rules (unchanged — INV-6)
    end
```

### Report → seal → ban

```mermaid
sequenceDiagram
    participant U as Reporter
    participant R as reportWavePhoto/createAbuseReport
    participant S as Seal check (V2)
    participant DB as AbuseReports
    participant CP as createPhoto (ban check)
    U->>R: submit report (+reason if wave-scoped)
    R->>R: dedupe (uuid, photoId)
    R->>S: is photo in any frozen wave?
    alt sealed
        R->>DB: status = 'informational' (hidden, uncounted, ban-neutral — REQ-32)
    else not sealed
        R->>DB: status = 'pending', description set
    end
    CP->>DB: COUNT pending reports vs user's photos, last 10 days
    CP->>CP: > 3 -> reject new photo (REQ-29); else allow
```

## AI and probabilistic boundaries

This epic introduces no LLM, RAG, agent loop, or other probabilistic/ML component. The only non-deterministic-looking dependency is reverse geocoding in `createPhoto` (`@aws-sdk/client-geo-places`), which is a deterministic external service call already in the shipped path, not a model inference this epic adds or modifies. No AI boundaries to design; no eval gates or metered-cost bounds apply.

## Invariants and decisions

Each `AD-n` is verified against the epic's binary invariants (`INV-1`..`INV-8`). The epic carries no numeric `OKR-N` bounds (the OKR table is empty; `Done when` checks stand as interim measures — Open question 5), so verification is against invariants only.

### AD-1 — Client rule-set declaration gates every new rule

- **Binds:** the behavior branch of every operation under `contract.yaml: changedMutations` (20 mutations — the original 13 plus the seven `AD-12`/`AD-16` additions: `joinOpenWave`, `joinWaveByInvite`, `createWaveInvite`, `revokeWaveInvite`, `assignFacilitator`, `removeFacilitator`, `removeUserFromWave`); the `gatedMutationLink` injection; the dispatcher `getArgs` for those mutations.
- **Prevents:** new rules reaching store-published clients (`INV-6`); new clients silently running legacy rules.
- **Rule:** The app injects an optional `clientProtocol` string into gated mutation documents through the existing `gatedMutationLink` rewrite (the same single site that injects `deviceUUID`). The backend reads `event.arguments.clientProtocol` through `getArgs`. WHEN the declaration is absent, the backend applies existing rules. WHEN the declaration is present, the backend applies the new rules for that mutation. The declaration rides **only** the 20 `changedMutations` above; the new mutations receive `deviceUUID` only, never `clientProtocol` — their schemas declare no such argument, and AppSync rejects undeclared arguments.
- **Why:** One declaration point keeps the compatibility surface auditable and matches the attestation gate's proven `event.arguments` read path.
- **Mechanism adopted; value format locked.** The forge record says the link "injects `appVersion`." This design uses a **bundle-scoped protocol marker** (a constant such as `"2"`, bumped when the backend rule set changes) rather than app semver, because EAS Update can replace the JS bundle independently of the binary version: the marker travels with the bundle that expects the new rules, while a binary semver could lag the bundle and mismatch. **User confirmed 2027-01-01** — this deviates from the forge's `appVersion` wording; the forge record should be updated at its next touch.

### AD-2 — Auto waves get a first-class marker and a pin-lifecycle clock

- **Binds:** `Waves.isAutoWave`, `Waves.deactivatedAt`, the partial unique index, `_updatePhotosCount`, every auto-wave lifecycle transition.
- **Prevents:** convention-only auto-wave identification (the forge weak point); more than one pinned auto wave per user (`INV-3`); a drifting freeze clock.
- **Rule:** A new column `Waves.isAutoWave` (boolean, default false) marks system-created auto waves. A new column `Waves.deactivatedAt` (nullable timestamp) is set when an auto wave is unpinned and cleared when it is re-pinned; `deactivatedAt IS NULL` means the auto wave is pinned. A partial unique index on `(createdBy) WHERE isAutoWave AND deactivatedAt IS NULL` enforces one pinned auto wave per user. An auto wave is frozen WHEN `deactivatedAt` is non-null AND now ≥ `deactivatedAt + 1 month`. The backend does **not** backfill `isAutoWave` for legacy waves — legacy auto waves stay unmarked and keep legacy freeze semantics (deferred to Phase 2, REQ-37).
- **Why:** The epic assumes a first-class marker and a stored unpin timestamp; this gives both without touching legacy data destructively.
- Verified against `INV-3` (one pinned auto wave) and `INV-8` (auto waves are owner-only — the marker plus owner-only membership enforcement in [AD-12](#ad-12--auto-wave-actions-are-rejected-for-declared-clients)).

### AD-3 — One unified freeze predicate serves new-client paths

- **Binds:** every new-client freeze/seal check; leaves the legacy `_isWaveFrozen` untouched for old clients.
- **Prevents:** two divergent freeze definitions; old-client behavior drift (`INV-6`).
- **Rule:** The backend adds `_isWaveFrozenV2(wave)`: a wave is frozen WHEN `freezeMode = 'FROZEN'`, OR `freezeMode = 'AUTO'` AND (the `splashDate..freezeDate` window has passed OR (`isAutoWave` AND `deactivatedAt` passed the one-month clock)). New-client paths call `_isWaveFrozenV2`; legacy paths keep `_isWaveFrozen`. A photo is **sealed** WHEN any of its wave memberships is frozen under V2 — checked across **all** memberships, with no role exemption.
- **Why:** V2 subsumes the legacy predicate for new clients and fixes the latent gap where `_assertNotDateFrozen` misses `freezeMode='FROZEN'` waves.
- Verified against `INV-4` (seal) and `INV-6` (legacy paths unchanged).

### AD-4 — Record-level seal binds declared clients; legacy exemptions survive for old clients

- **Binds:** `deletePhoto`, `createComment`, `deleteComment`, `removePhotoFromWave` on declared clients.
- **Prevents:** deletion or commenting on a sealed photo through any new-client view (`INV-4`); breaking old clients (`INV-6`).
- **Rule:** WHEN a declared client deletes a photo, posts a comment, deletes a comment, or removes a photo from a wave, the backend rejects the action IF the photo is sealed (AD-3). Sealed photos may still be added to, and removed from, **non-frozen** waves (REQ-24) — the seal governs record immutability and comments, not membership curation. An old client keeps today's behavior, including the owner delete/comment exemptions.
- **Why:** This is the forge's accepted transition trade-off: the absolute seal binds new-client traffic; old clients keep the status quo, never an expanded permission.
- Verified against `INV-4`, `INV-5` (visibility is never restricted by the seal), `INV-6`.

### AD-5 — Multi-wave attach uses new mutations; `addPhotoToWave` keeps MOVE for old clients

- **Binds:** `addPhotoToWaves`, `assignPhotoToAutoWave`, `addPhotoToWave`.
- **Prevents:** MOVE semantics silently destroying multi-wave membership on new clients; old-client breakage (`INV-6`).
- **Rule:** The backend adds `addPhotoToWaves(photoId, uuid, waveUuids)`: for each target wave it checks membership (rejects non-members, `INV-1`/REQ-04), rejects frozen targets (REQ-18), enforces geo bounds (REQ-21), checks the wave-level ban, and inserts the membership idempotently (`ON CONFLICT DO NOTHING`) — it never removes an existing membership. `addPhotoToWave` keeps its MOVE semantics for old clients and **rejects declared clients**, directing them to `addPhotoToWaves`.
- **Why:** The new app must never invoke MOVE on a multi-wave photo; the guard makes that impossible for declared clients while leaving old behavior intact.
- Verified against `INV-1`, `INV-6`. `INV-2` (every photo belongs to exactly one auto wave — the auto wave of its capture location and season — plus zero or more non-auto waves) binds declared-client traffic during transition: old-client MOVE can still move a photo out of its capture auto wave until Phase 2 retires legacy auto waves — the same transition trade-off AD-4 states for `INV-4`.

### AD-6 — Capture-time assignment is an idempotent, queue-retried attach

- **Binds:** `assignPhotoToAutoWave`, the upload queue payload, `processCompleteUpload`.
- **Prevents:** lost or duplicated auto-wave assignment across retries; ungrouped legacy photos losing their batch path (`REQ-03`).
- **Rule:** The capture flow calls `createPhoto` (unchanged), then `assignPhotoToAutoWave`, then `addPhotoToWaves` for the pinned manual waves. Every attach step is idempotent, so a queue retry re-runs the sequence without duplicating memberships. The queue item carries `waveUuids[]`; the new reader accepts a legacy single-`waveUuid` item as a one-element list. The manual `autoGroupPhotosIntoWaves` batch is unchanged for legacy photos (REQ-03); its find-or-create freeze filter is extended to skip V2-frozen auto waves at build time.
- **Why:** Idempotent steps let the existing queue-retry contract absorb partial failures without new machinery. The `groupingLevel` for a newly created auto wave comes from the user's auto-group setting, sent by the client (default `CITY`) — **user confirmed 2027-01-01**.
- Verified against `INV-1`, `INV-2`, `INV-6`.

### AD-7 — Pin state splits: manual pins are client-persisted, auto pins are server-owned

- **Binds:** picker pin toggles, the capture payload, auto-wave lifecycle transitions.
- **Prevents:** pin state loss across captures (`REQ-08`); client-server disagreement about the pinned auto wave (`INV-3`).
- **Rule:** Manual (non-auto) pin state persists client-side in AsyncStorage (the `groupingStorage.js` pattern) and is sent with the capture as `waveUuids`. Auto-wave pin state is server-owned (AD-2 columns) and system-managed. The picker merges both: manual pins from storage, the pinned auto wave from `listPickerWaves`. Unpinning a manual wave removes it from `waveUuids`, stopping uploads to it; unpinning an auto wave is a server transition. The viewed wave is **not** an implicit capture target: capture targets are exactly the pinned set (manual pins + the pinned auto wave), matching the UX companion's settled badge count ("pinned auto + pinned eligible waves"). **WaveDetail capture gate (user decision 2027-01-01):** `WaveDetail` shows the same picker as the main feed, and its capture button is **disabled unless the viewed wave is unfrozen AND pinned** — frozen releases via owner unfreeze (REQ-19), unpinned releases via pinning in the picker. When capture is enabled on `WaveDetail`, the viewed wave is in the pinned set, so it is always a target on that screen. This refines the UX companion's `!isFrozen` footer gate to `!isFrozen && isPinned`; the UX companion should be updated at its next touch.
- **Why:** Matches the shipped split — grouping state is already client-persisted, while the auto-wave lifecycle is system-controlled (REQ-10).
- Verified against `INV-1`, `INV-3`, `REQ-08`.

### AD-8 — The picker is a dedicated query, not an overloaded `listWaves`

- **Binds:** `listPickerWaves(uuid, lat, lon)`.
- **Prevents:** old-client `listWaves` behavior drift; picker logic leaking into a shared query.
- **Rule:** The backend adds `listPickerWaves(uuid, lat, lon)` returning only unfrozen waves, ordered by `lastActivityAt` descending, with the pinned auto wave first and non-toggleable, unpinned auto waves hidden, and each geo-ineligible wave flagged with a concrete reason (server-computed at `lat, lon`: radius check for geo-bounded waves, anchor+threshold for auto waves). Each entry carries `waveUuid, name, isAutoWave, isPinnedAuto, geoEligible, geoIneligibleReason, toggleable, photosCount, lastActivityAt`; `toggleable = geoEligible AND NOT isPinnedAuto`, computed server-side. Photo strips lazy-load through the existing `fetchWavePhotos`.
- **Why:** A dedicated query keeps picker rules (eligibility, ordering, filtering) out of the shared list and off the old-client path.
- Verified against `INV-5` (the picker never gates visibility — it gates *targets*), `REQ-05..07`, `REQ-33`.

### AD-9 — Wave activity is an explicit column; lists sort by it

- **Binds:** `Waves.lastActivityAt`; the photo add/remove and comment add/remove paths; `listWaves` ordering.
- **Prevents:** comment activity being invisible to wave ordering (`REQ-33`); ambiguous "activity."
- **Rule:** The backend adds `Waves.lastActivityAt` (backfilled from `updatedAt`) and bumps it WHEN a photo is added to a wave, WHEN a photo is removed from a wave, WHEN a comment is added to a photo, or WHEN a comment is removed from a photo. A comment bumps `lastActivityAt` on **every** wave that contains the photo's membership. The legacy batch (`autoGroupPhotosIntoWaves`) sets `lastActivityAt` on waves it creates and bumps it on waves it attaches photos to, so the legacy-photo path keeps `REQ-33` ordering. `listWaves` orders by `lastActivityAt DESC, waveUuid ASC` for all clients.
- **Why:** An explicit column makes activity observable and keeps `updatedAt` (legacy `MAX(photo.createdAt)`) untouched for compatibility.
- Verified against `REQ-33`. The sort change is permitted for old clients: ordering is not in the `INV-6` protected-operations list — **user confirmed 2027-01-01**.

### AD-10 — Abuse reports gain a reason, a dedupe key, an info-only status, and a public count

- **Binds:** `AbuseReports.description`, `status` values, the `(uuid, photoId)` unique constraint, `Photo.reportsCount`, the ban query in `createPhoto`.
- **Prevents:** duplicate reports (`REQ-26`); reason-less wave-scoped reports (`REQ-27`); sealed-photo reports inflating counts or bans (`REQ-32`); stored ban state (`REQ-30`).
- **Rule:** Wave-scoped reports from declared clients require a non-empty `description`; global-feed reports need none. At most one report per `(uuid, photoId)` is accepted: the unique constraint backs an idempotent upsert for new clients that returns the existing row. WHEN a reported photo is sealed (AD-3) at insert time, the report is recorded with `status='informational'` — shown to no user, counted in neither the public count nor the ban, and available to administrators. `Photo.reportsCount` counts pending reports, maintained by a recount helper on insert/dismiss: dismissals decrement; informational never counts. `createPhoto` computes the posting ban as `COUNT(pending reports against the user's photos within the last 10 days) > 3` — never stored; it lifts as reports age out. Old clients keep the legacy all-time count, which includes dismissed reports: the `REQ-31` exclusion of dismissed reports binds declared clients only, permitted by `REQ-36`/`INV-6`.
- **Why:** This implements REQ-26..32 without storing ban state and without removing any report (`INV-7`).
- Verified against `INV-4`, `INV-7`, `REQ-26..32`. Info-only status is evaluated at insert time (a report filed against a sealed photo stays informational even if the wave later unfreezes), the public count is pending-only, and dedupe archives rather than deletes — **all user confirmed 2027-01-01**.

### AD-11 — Dismissal and wave bans move to the owner for declared clients

- **Binds:** `dismissWaveReport`, `banUserFromWave`, `listWaveAbuseReports`.
- **Prevents:** facilitator powers persisting on new clients (`REQ-22`); users dismissing or acting on reports they cannot see (`REQ-32`).
- **Rule:** `dismissWaveReport` accepts owner-only for declared clients and keeps the facilitator+ gate for old clients (the forge keeps it during transition). Both gates upgrade their freeze check to the V2 predicate for declared clients (AD-3): dismissal and bans reject `freezeMode='FROZEN'` waves too, closing the legacy date-window-only gap; old clients keep the date-only gate. `banUserFromWave` follows the same owner-only shift for declared clients; the UX companion (final) keeps the ban action — moderation is Dismiss / Remove from wave / Ban from wave, owner-only, held distinct from the automatic posting ban. `listWaveAbuseReports` excludes `informational` reports for all clients. Dismissal never deletes a report (`INV-7`).
- **Why:** Facilitator dies with REQ-22; the owner is the moderation authority, matching the UX companion's owner-only moderation direction.
- Verified against `INV-7`, `REQ-31`, `REQ-32`.

### AD-12 — Auto-wave actions are rejected for declared clients

- **Binds:** `updateWave`, `deleteWave`, `mergeWaves`, `assignFacilitator`, `removeFacilitator`, `removeUserFromWave`, `banUserFromWave`, `createWaveInvite`, `revokeWaveInvite`, `joinOpenWave`, `joinWaveByInvite`, `removePhotoFromWave`, `addPhotoToWaves` targets — for `isAutoWave` waves.
- **Prevents:** user mutation of system-controlled auto waves (`REQ-14`); ownership transfer (`REQ-17`); non-owner membership on auto waves (`INV-8`).
- **Rule:** WHEN a declared client issues a user-initiated action against an `isAutoWave` wave, the backend rejects it. Cloning (`cloneWave`) is the sole exception. Capture-time assignment (`assignPhotoToAutoWave`) attaches photos to the pinned auto wave through the system path and is not a user wave-action. Old clients keep legacy behavior (they cannot distinguish auto waves). Auto waves hold only their owner (`INV-8`): invites, joins, and member management are rejected for auto waves. For `banUserFromWave` the auto-wave case is moot: auto waves hold only their owner and a ban requires a non-owner target, so the guard never has a target to fire on.
- **Why:** REQ-14 makes auto waves immutable to user actions except cloning; the marker (AD-2) makes the check possible for declared clients.
- Verified against `INV-8`, `REQ-14`, `REQ-17`, `REQ-19`.

### AD-13 — Cloning shares photo rows and snapshots membership

- **Binds:** `cloneWave`.
- **Prevents:** photo-record duplication (the forge rejects copying photo records); a frozen source blocking rescue.
- **Rule:** `cloneWave(waveUuid, uuid)` requires ownership of the source and works whether the source is frozen or not. It creates a new non-auto wave owned by the caller, referencing the **same** `Photo` rows (a `WavePhotos` membership snapshot at clone time — later source changes do not propagate), inheriting the source's geo bounds (`location/radius/groupingLevel/anchors`; the owner may toggle them off per REQ-20), `open=false`, and name `"<source> (clone)"`. When the source auto wave freezes, the cloned photos seal everywhere through their shared frozen membership (REQ-16) while the clone stays curatable — photos may still be added to and removed from the unfrozen clone (REQ-24). Cloning a non-auto owned wave is allowed (user confirmed 2027-01-01): the clone follows standard wave rules, and no invariant distinguishes cloning an auto source from a non-auto one.
- **Why:** Shared references keep one photo with one identity; the snapshot makes the clone a point-in-time copy. Cloning any owned wave (not just auto waves) — **user confirmed 2027-01-01**.
- Verified against `INV-4`, `REQ-15`, `REQ-16`, `REQ-17`.

### AD-14 — deletePhoto multi-membership fix and creator check

- **Binds:** `deletePhoto` count update (all clients); the creator check (declared clients only).
- **Prevents:** stale `photosCount` on every other membership after a delete; deletion of an unsealed photo by a non-creator on declared clients.
- **Rule:** The backend fixes `deletePhoto` to update `photosCount` for **all** of the photo's wave memberships, not one (`LIMIT 1` → all). This is a correctness fix applied to all clients — it does not break the delete operation (`INV-6`). Declared clients additionally require the actor to be the photo's creator; old clients keep current behavior. **User confirmed 2027-01-01** — the forge flags the missing creator check and the epic is silent, so this decision extends the epic.
- **Why:** Multi-membership makes the one-wave count update incorrect; the creator check closes the forge-flagged gap without touching old clients.
- Verified against `INV-4`, `INV-6`, `REQ-23`, `REQ-25`.

### AD-15 — The role model is two-role for new clients; facilitator remap is deferred

- **Binds:** role interpretation in new-client paths; the `WaveUsers.role` values; Phase 2 remap.
- **Prevents:** facilitator powers on new clients (`REQ-22`); a destructive role migration before rollout (`REQ-37`).
- **Rule:** The database keeps `contributor/facilitator/owner` during transition. New clients implement a two-role model — owner and participant, where participant is the `contributor` value (the UI label is a UX decision). Facilitator powers cease for declared clients (dismissal and bans are owner-only, AD-11); old clients keep the facilitator gate. The facilitator→participant remap and code-reference removal are deferred to Phase 2. Auto waves are owner-only (AD-12).
- **Why:** REQ-22 defines the target role model; REQ-37 defers the destructive remap until after rollout.
- Verified against `INV-8`, `REQ-22`, `REQ-37`.

### AD-16 — Frozen non-auto waves bind joins, invites, and member edits for declared clients

- **Binds:** `joinOpenWave`, `joinWaveByInvite`, `createWaveInvite`, `revokeWaveInvite`, `removeUserFromWave`, and `updateWave` field edits on declared clients; the V2 freeze predicate (AD-3) replaces the legacy date-only gate on these paths.
- **Prevents:** `REQ-18` violations through paths the live code never gated — joining a frozen wave, inviting into one, editing or pruning members while it is frozen; story builders guessing at the non-photo freeze surface.
- **Rule:** WHEN a declared client targets a frozen non-auto wave (V2, AD-3), the backend rejects join, invite create/revoke, and member removal. `updateWave` accepts only the unfreeze transition; every field edit (including the `REQ-20` geo toggle) waits for the `REQ-19` rescue window, which closes on re-freeze. Auto waves are unaffected — AD-12 already rejects every user action on them. Old clients keep today's behavior (none of these operations is on `INV-6`'s protected list).
- **Why:** `REQ-18` makes a frozen wave immutable for all actions, owner included; `REQ-19`'s rescue framing (unfreeze → edit → re-freeze) only holds if frozen blocks the edit surface. The live code gates none of these paths (verified: `update.ts` computes `isFrozen` for the return value only; join/invite have no freeze gate), so this is genuinely new behavior — version-gated like every other new rule.
- Verified against `INV-6`, `INV-8` (auto-wave side, via AD-12), `REQ-18`, `REQ-19`, `REQ-20`. **User confirmed 2027-01-01** ("frozen is frozen for everything, even for join/invite/member-removal/owner-edits") — Open question 6 resolved; the six affected contract entries are settled, no longer provisional.

## Stack

No new pinned dependencies. The epic is built entirely on the shipped stack: Postgres + Sequelize migrations, AppSync/Lambda resolvers, Expo SDK 58 / React Native / Apollo / Jotai. (`contract.yaml` and the schema changes add no runtime dependency.)

## Spine impact and deferred

**Parent spine:** none — this is a standalone epic, so there is no `arch-spine` Contract index to register and no parent `AD-n` to amend.

**Deferred to Phase 2 (post-rollout backlog, not epic stories):**
- Facilitator→participant role remap and removal of `assignFacilitator`/`removeFacilitator`, WaveMembers UI, `removePhoto.ts`/`dismissWaveReport.ts` facilitator branches, and comment-gate exemptions.
- Freeze-exemption removal (owner delete/comment exemptions die for all clients once old clients are gone).
- Legacy auto-wave marker backfill + legacy freeze-semantics migration.
- Retirement of the version-gate old-path branches (`clientProtocol`-absent code paths).
- `AbuseReports_archive` disposition decision.

**Deferred to `bmad-agent-dev` (per-story build detail):**
- Exact `getArgs`/resolver wiring per branching mutation; the `_isWaveFrozenV2`/`_isPhotoSealed` helper placement.
- The auto-wave find-or-create refactor shared between `assignPhotoToAutoWave` and `autoGroupPhotosIntoWaves` (including the V2-frozen filter in the batch).
- Picker component build against `listPickerWaves` (the UX companion owns the surface design).
- Queue-item shape migration and the legacy single-`waveUuid` reader.
- `WaveCard`/status-chip rendering (token work gated by `npm run audit:theme`).

## Open questions

**Resolved — user confirmed 2027-01-01 (locked into [contract.yaml](contract.yaml)):**

1. **Client declaration value (AD-1)** → bundle-scoped protocol marker (e.g. `"2"`); deviation from the forge's `appVersion` wording accepted.
2. **`deletePhoto` creator check (AD-14)** → in scope; declared clients require actor = photo creator; old clients unchanged.
3. **Report model (AD-9/10/13)** → (a) public count pending-only; (b) info-only permanent (evaluated at insert); (c) dedupe archives duplicates (INV-7 safe); (d) `listWaves` re-sorts by `lastActivityAt` for all clients; (f) cloning any owned wave allowed.
4. **Capture-time grouping level (AD-6)** → the user's auto-group setting sent by the client, default `CITY`.

**Resolved — UX companion (final), user decision:**

- **3(e) — Ban-action availability (AD-11)** → the new app's moderation UI **keeps** "ban user from wave": owner-only moderation is Dismiss · Remove from wave · Ban from wave, held distinct from the automatic posting ban ([ux-epic-multi-wave-capture](../ux-epic-multi-wave-capture/ux-epic-multi-wave-capture.md), final). The backend owner-only gate for declared clients stands as designed; nothing in the contract changes.

**Resolved — user confirmed at the finalize read (2027-01-01):**

- **6 — AD-16's non-photo freeze surface** → confirmed: "frozen is frozen for everything, even for join/invite/member-removal/owner-edits." The declared-client freeze gates stand as designed; the six affected `changedMutations` entries in `contract.yaml` are settled, no longer provisional.
- **WaveDetail capture gate** → `WaveDetail` shows the same picker as the main feed; the capture button is disabled unless the viewed wave is unfrozen AND pinned (frozen → owner unfreeze; unpinned → pin via the picker). Refines the UX companion's `!isFrozen` footer gate (AD-7).

**Still open:**

- **5 — Epic OKRs.** The input carries no numeric `OKR-N`; `Done when` checks stand as interim measures. Owner: user. Revisit: when the epic ticket gains numeric OKR targets, re-verify the AD-n bounds against them (none of the 16 decisions depends on a numeric bound today).

**Cross-references to the UX companion** (surfaced, not blocking this design): picker shape + count semantics, sealed-photo language, frozen-wave capture, and moderation ownership are resolved in [ux-epic-multi-wave-capture](../ux-epic-multi-wave-capture/ux-epic-multi-wave-capture.md) (final); its answers feed the app stories and change no backend contract above.