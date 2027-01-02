---
idea: "Post the same photo to multiple waves: a slide-up wave picker next to the capture button (every capture-capable screen) chooses which waves receive each upload; auto waves, freeze/seal, and abuse rules restructured around it"
goal: "Harden into a buildable decision set"
status: hardened
---

## Locked

### Model & membership
- A photo can belong to multiple waves; the capturing user's UUID must belong to every target wave (existing `_getWaveRole` gate).
- Every photo belongs to exactly one auto wave + zero or more non-auto waves.
- Auto wave = personal, system-controlled third class: pinned always-on capture target; lifecycle active → inactive (user moves out of bounds, or season switch makes another auto active) → frozen (inactive + 1 month); revives if the user returns before freezing; frozen = dead, new births. Ownership fixed. No actions by any user, owner included.
- Owner may clone an auto wave: a new non-auto wave referencing the same `Photo` rows (snapshot at clone time; frozen sources cloneable; inherits geo bounds, owner can toggle off). When the source freezes, cloned photos seal inside the clone; the clone stays curatable.
- Assignment reuses the existing auto-group mechanism (find-or-create by location + season) invoked at capture/upload time; the manual "Auto-Group Everything" batch survives for legacy photos.
- Roles: owner + participant only — facilitator dies (remap/delete its code references: `assignFacilitator`/`removeFacilitator`, WaveMembers UI, `removePhoto.ts` + `dismissWaveReport.ts` branches, comment-gate exemptions). Auto waves are owner-only.
- No private photos: all photos are publicly visible in the global feed; waves organize, never hide. Seals govern immutability, not visibility.

### Freeze / geo / seal
- Freeze = absolute immutability for all actions, all users; every owner exemption dies (adds, removals, commenting, the delete override). Only a non-auto wave's owner can temporarily unfreeze → re-freeze; auto waves can never be unfrozen.
- Only the owner toggles a wave's geo bound; geo-bound waves reject out-of-range photos (`_assertGeoBounds` already enforces; the picker mirrors eligibility).
- Record-level seal: a photo in ANY frozen wave is immutable for everyone — no system deletion, no posting comments, no deleting comments — wherever it shows. Sealed photos may still be added to and removed from non-frozen waves. Unfreeze rescue: owner unfreezes → anyone in the wave may remove the photo → re-freeze; any remaining frozen membership keeps it sealed.
- System deletion of sealed photos: DB-level only, by an admin operating outside the system (direct DB manipulation) — no in-system build.
- Deleting a photo (the `Photo` record, soft `active=false`) ≠ removing from a wave (`WavePhotos` row) — distinct in the API and in the UI.
- Auto waves need a stored `deactivatedAt` (nothing records inactivity today); season drives naming/matching (`getSeasonKey`), not the freeze clock.

### Picker & lists
- Slide-up picker beside the capture button on every capture-capable screen: unfrozen waves only, sorted by last activity (photo posted/removed + comment added/removed — comment events must bump `Waves.updatedAt`; today only `_updatePhotosCount` does), current auto pinned top, items reuse the `WaveCard` + `WavePhotoStrip` pattern (horizontal scrollable photo thumbs).
- Toggles persist per wave; multiple active non-auto waves; exactly one active auto wave. Geo-ineligible waves appear non-toggleable with a concrete reason; deactivated auto waves hidden from the picker; selection count visible before shooting (badge on the capture button).
- Management screen: all waves regardless of status (auto/non-auto, frozen/non-frozen).
- One reusable status component inside `WaveCard`: class chip `[AUTO]` + exactly one lifecycle chip, precedence `[FROZEN]` > `[ACTIVE]` > `[INACTIVE]`; tokens in both theme tables (`audit:theme` gates).

### Abuse
- One report per user per photo (dedupe — `reportWavePhoto` has no limit today). Wave-scoped reports require a non-empty reason; global-feed reports need none (schema already tolerates `waveUuid = null`). New columns: `AbuseReports.description`, `Photo.reportsCount` (follows the `commentsCount` pattern).
- The count is visible to everyone, at all times — seals don't affect display.
- Ban: more than 3 (4+) reports against a user's photos in the past 10 days, any context → banned from posting new photos (`createPhoto`); commenting/moving/removing existing photos unaffected. Computed from the rolling window, never stored; lifts as reports age out; reports are never removed. Dismissed reports don't count (owner dismissals mitigate bans); the owner dismisses (frozen-wave dismissal via the unfreeze rescue; frozen auto waves → admin at DB level).
- Reports against immutable photos: information-only channel — accepted and recorded (reason per the general rule), invisible to users, uncounted, ban-neutral; for admin analysis and out-of-band action.

### Release & compatibility (constraint added post-hardening; verified against code 2027-01-01)
- Verdict: **backwards compatible is achievable.** The new backend ships first; major functions — posting/deleting photos, adding/removing comments, auto-group, friend P2P — keep working for store (old) clients until the new apps are approved and rolled out. Everything else is optional until full release.
- Strategy — additive schema only: new columns/fields (`AbuseReports.description`, `Photo.reportsCount`, `Waves.deactivatedAt`, an auto-wave marker, `lastActivityAt`) and new optional mutation arguments. AppSync binds only variables the operation document declares (wire constraint documented in `gatedMutationLink`) — old clients' documents are untouched by additive schema.
- Strategy — parallel mutations for new semantics: multi-wave add, clone, capture-time auto-assignment, wave-less reports get new names only the new app calls. Old mutations keep today's semantics: `addPhotoToWave` stays MOVE; `autoGroupPhotosIntoWaves` unchanged (legacy batch keeps its +1-month freeze); `dismissWaveReport` keeps its facilitator gate during transition.
- Strategy — version-gated enforcement: `gatedMutationLink` already rewrites all 30 gated mutation documents to inject `deviceUUID`; the same single place injects `appVersion` in the new app. Resolvers read `event.arguments` (proven — the gate reads `deviceUUID` that way; `getArgs` in `lambda-fns/index.ts` flows args to controllers). Absent = old client = legacy rules; present = new rules (absolute seal, ban).
- Major-function mapping: posting → `createPhoto` unchanged for old clients (ban check version-gated); deleting → `deletePhoto` legacy path keeps the owner exemption; comments → `createComment`/`deleteComment` legacy exemptions intact; auto-group → batch mutation untouched, and the "exactly one auto wave" invariant holds for old-app photos via the legacy batch (already-locked allowance); friend P2P → zero changes in this build (sharing/introductions are the adjacent forge).
- Transition trade-off (accepted): the absolute seal and the ban bind new-client traffic; old clients keep today's freeze checks — preserved status quo, never an expanded permission. Cross-cohort note: until rollout completes, an old-app owner can still delete a photo in a frozen wave (today's behavior).
- Destructive migrations deferred to post-rollout: facilitator→participant mapping, exemption removal, legacy auto-wave freeze semantics, schema cleanup.
- Known degradations (none major): old `addPhotoToWave` move logic removes only one membership (`LIMIT 1`) — moving a multi-wave photo from an old app leaves stale memberships; global report dedupe rejects a second report of the same photo from an old app (error toast); new mutations must be added to `GATED_MUTATION_NAMES` when the new app ships (the link's documented single update point).

### Adjacent — separate forge (split confirmed)
- Private/public wave types: private = owner shares only with users they're connected with; sharing adds the friend to the wave; existing members see the new user. Mapping onto today's `open` flag + joinUrl unsettled.
- Introduction chains: A–B and B–C connected (P2P, server-brokered, names local), sharing a wave → A–C may connect via B. Details open (frozen/private contexts; identity exposure of "members see the new user").

## Rejected

- Owner freeze exemptions (add/remove/comment/delete): freeze absolute — a half-true closed banner is worse than none.
- Season-end auto-wave freeze: superseded — freeze = inactive + 1 month; season drives naming/matching only.
- Membership-level seal: record-level chosen — a photo in any frozen wave is sealed everywhere; curation survives via removal from unfrozen waves.
- Admin as an in-system role: admin operates outside the system (DB-level); no admin build.
- Eager auto-wave creation: lazy find-or-create at capture — moves and season switches alone mint nothing.
- Copying photo records for clones: shared references — one photo, one identity.

## Weak points (planner, watch these)

- WaveDetail pattern reuse never confirmed — working reading: WaveDetail gains a horizontal "your waves" strip using the shared card pattern; verify with the user at plan time.
- Auto-wave geo geometry: anchor-string match + distance thresholds (15/50/300/2000 km by level) vs owner-wave radius — one definition needed for deactivation.
- Inactivity detection mechanics: when/how `deactivatedAt` is written (lazy at capture vs background) — freeze timing depends on it.
- Schema has no auto-wave flag (identifiable only by convention: `groupingLevel` + anchors + `open=false` + `createdBy`) — a first-class marker is needed; `mergeWaves` must exclude auto waves.
- `delete.ts` shows no creator/permission check beyond the frozen gate, and updates the photo count for only one wave (`LIMIT 1`) — verify and fix for multi-membership.
- Downstream rebuild for multi-membership: move flow (`WaveSelectorModal`), moderation removal, member notifications, upload queue payload (single `waveUuid` → list).