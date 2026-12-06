# Digest Q5 @ c58493c — uuid-keyed tables, resolvers, and migrations

### Tables where the device uuid is key, PK, or identity

- **DeviceSecrets** — `uuid` TEXT **primary key**. THE capture anchor; header comment says the secret "— not the client-claimed uuid —" authorizes createPhoto. **Load-bearing for the anchor claim.**
  - migrations/20261204120000-create-device-secrets.js:18-32 (up), :37-43 (rollback hazard: undo orphans every installed device) @ c58493c
  - lambda-fns/controllers/devices/registerDeviceSecret.ts:13-43 (registerDeviceSecret; `ON CONFLICT (uuid) DO UPDATE` at :36) @ c58493c
  - lambda-fns/controllers/photos/create.ts:67 (`SELECT secret FROM "DeviceSecrets" WHERE uuid = $1` — _lookupCaptureSecret) @ c58493c
- **Secrets** — `uuid` UUID **primary key** (account identity; nickName unique). **Load-bearing, NOT capture.**
  - migrations/20211107163000-create-secret.js:4-8 (up) @ c58493c
  - lambda-fns/controllers/secrets/register.ts:49-79 (registerSecret inserts uuid identity) @ c58493c
  - lambda-fns/controllers/secrets/update.ts:30-53 (updateSecret keys by uuid+nickName) @ c58493c
  - lambda-fns/controllers/waves/_assertHasSecret.ts:3-11 (_assertHasSecret; `WHERE "uuid" = $1`, throws "You must register an identity"); called by waves/create.ts:41, waves/autoGroupPhotosIntoWaves.ts:329, waves/assignFacilitator.ts:22 @ c58493c
- **WaveUsers** — `uuid` half of composite PK `(waveUuid, uuid)`; membership + role identity. **Load-bearing, NOT capture.**
  - migrations/20251124000000-create-waves.js:101-126 (uuid column + composite PK) @ c58493c
  - migrations/20260405120000-add-wave-roles.js:5 (role column added to WaveUsers, keyed by same rows) @ c58493c
- **WaveBans** — composite PK `(waveUuid, uuid)`; ban identity. migrations/20260405120004-create-wave-bans.js:17-37 @ c58493c
- **Photos.uuid** — indexed (not PK; PK is integer id; a separate `photoUuid` public-id column added later). Doubles as uploader attribution and device idempotency key. **Load-bearing (both uses).**
  - migrations/20171020203423-create-photo.js:10-13,27 @ c58493c
  - migrations/20250718120000-add-photo-uuid-columns.js:5-10 (photoUuid distinct from uuid) @ c58493c
  - lambda-fns/controllers/photos/create.ts:257 (assertValidUuid), :262-263 (uuid.toLowerCase() only for anchor lookup), :275-276 (count of THIS device's photos for abuse ban check), :283 (idempotent replay `WHERE id AND uuid AND active`) @ c58493c
  - lambda-fns/utilities/captureRecord.ts:6 (comment: "client-claimed uuid is NOT identity — it stays the idempotency key") @ c58493c
- **Friendships** — `uuid1`/`uuid2` are the two parties' identities, both indexed. **NOT capture.**
  - migrations/20211120193100-create-firendships.js:9-14,27-28 @ c58493c
  - lambda-fns/controllers/friendships/createFriendship.ts:12-35 (self = uuid1) @ c58493c
  - lambda-fns/controllers/friendships/getFriendshipsList.ts:16-19,43-56 (LEAST/GREATEST unordered-pair join on uuid; photo counts partitioned by uuid) @ c58493c
  - lambda-fns/controllers/friendships/acceptFriendshipRequest.ts:33-44 (sets uuid2 = uuid) @ c58493c
- **Watchers** — uuid = watcher; indexed, `(uuid, photoId)` upsert/delete target. migrations/20191024185500-create-watchers.js:14-15,32 @ c58493c; photos/watch.ts:20-36, photos/unwatch.ts:17 @ c58493c
- **Comments** — uuid = commenter. migrations/20190124184800-create-comments.js:15-16 @ c58493c; comments/create.ts:20-53 @ c58493c
- **AbuseReports** — uuid = reporter. migrations/20171025162629-AbuseReport.js:10-11,23 @ c58493c; abuseReports/create.ts:8-27; waves/reportWavePhoto.ts:13-40 @ c58493c
- **ContactForms** — uuid = sender. migrations/20171027176629-ContactForm.js:10-11,27 @ c58493c; contactForms/create.ts:7-26 @ c58493c
- **Waves.createdBy / WavePhotos.createdBy** — plain indexed UUID author columns. migrations/20251124000000-create-waves.js:22-25,38,63-66 @ c58493c
- **CaptureNonces** — PK is `nonce` (TEXT), **no uuid column**; not uuid-anchored, only indirectly (nonce accepted because the record verifies under the uuid's DeviceSecrets secret). migrations/20261204120001-create-capture-nonces.js:17-31 @ c58493c
- Historical: Chats/ChatUsers/Messages/ChatPhotos carried uuids (20211120200500, 20220109115200) but tables are dropped by migrations/20260401120000-remove-chat-tables.js.

### Resolver families passing `args.uuid` (lambda-fns/index.ts @ c58493c; 53 controllers call assertValidUuid)

- **Capture/device** (anchor-related): createPhoto (:262-271, capture record object), registerDeviceSecret (:297-299).
- **Identity** (non-capture): registerSecret (:293-295), updateSecret (:301-303).
- **Waves** (~20 files behind `_assertWaveRole`/`_assertNotBanned`/`_getWaveRole`/`_assertHasSecret`): create :319, update :323, addPhoto :331, removePhoto :335, autoGroupPhotosIntoWaves :339, mergeWaves :343 (owner checks on both waves, merges WaveUsers uuids :38-58), createWaveInvite :347, listWaveInvites :351, joinWaveByInvite :355 (:49-57 inserts/joins on `(waveUuid, uuid)`), revokeWaveInvite :359, removeUserFromWave :363, banUserFromWave :367 (:22,55-62 delete + ban row keyed by uuid), assignFacilitator :371, listWaveBans :375, dismissWaveReport :379, reportWavePhoto :383, listWaves :205-209 (`WHERE WaveUsers.uuid = $1` membership filter, listWaves.ts:39), isLocationInWave :245, getWave/listWaveMembers.
  - Guards: _getWaveRole.ts:3-7 (role lookup by uuid); _assertWaveRole.ts:9-10; _assertNotBanned.ts:3-7 (WaveBans uuid).
- **Photos feeds/ownership** (non-capture): feedForWatcher :155-157, feedForUngrouped :159-161 (`p."uuid" = $1`, feedForUngrouped.ts:29), watchPhoto :273-275, unwatchPhoto :277-279, deletePhoto :281-283 (actor uuid), createComment :285-287, deleteComment :289-291.
- **Social/moderation/comms** (non-capture): createContactForm :254-256, createAbuseReport :258-260, friendships mutations :307-315 (getFriendshipsList :225, createFriendship, acceptFriendshipRequest, removeFriendship :311).

### Rejection points on the uuid path

- lambda-fns/utilities/assertValidUuid.ts — every resolver entry rejects malformed uuid.
- photos/create.ts:86 — "Unregistered device: no capture secret stored for this uuid" (DeviceSecrets miss).
- waves/_assertHasSecret.ts:10 — rejects uuids with no Secrets row.
- waves/_assertNotBanned.ts:3 — rejects uuids with a WaveBans row.

### graphql/auth surface

- graphql/schema.graphql — 57 `uuid: String!` fields (types + args) @ c58493c; the client always claims its uuid, so the wire contract is uuid-everywhere.
- lib/resources/app-sync.ts — contains no uuid (auth is apiKeyConfig only); searched, confirmed the locator's note.

### Not capture-related (explicit)

Secrets PK account identity, the `_assertHasSecret` gate on wave actions, WaveUsers/WaveBans membership and bans, the whole friendships graph (uuid1/uuid2 pair identity), Watchers, Comments, AbuseReports/ContactForms reporter attribution, per-user photo feeds (feedForUngrouped/feedForWatcher), and the Waves.createdBy authorship columns. Only DeviceSecrets, its registerDeviceSecret/createPhoto lookup, and CaptureNonces (indirectly) concern device capture.

### Searched, not found

No uuid in `lib/` resources (no aws-cdk table constructs keyed by uuid found there); no `secrets/login.ts` or secrets-level `_assertHasSecret` (the gate lives under waves/); no CaptureNonces.uuid reference anywhere in lambda-fns/. Budget note: fully read 10 files; other files cited via `git grep -n` line hits only, staying within the 15-file budget; nothing material unread.