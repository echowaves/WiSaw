# Backend prompt — join grant + attestation-gated secret reset (WiSaw.cdk)

Copy everything below the line into a session opened in `/Users/dmitry/hacks/wisaw/WiSaw.cdk`
(branch `feat/device-bound-capture`). It is the backend half of the app-repo plan
`WiSaw/_bmad-output/initiative-feed-targeting-from-lists/plan-attestation-join-and-gated-reset.md`
(app side is already implemented there; this prompt is the only sanctioned way backend work
lands — the app workspace never edits this repo).

---

You are working in the WiSaw.cdk backend repo on branch `feat/device-bound-capture`
(create it from `main` if not already on it). Implement the following as one BMad
`bmad-build` change (`route: oneshot` is fine), keeping this repo's BMad records current
(`_bmad-output/`, AGENTS.md `bmad:context` block). Follow `.github/instructions/db-migrations.instructions.md`
for migration conventions. Maximum cyclomatic complexity 8. Run `npm test` (mocha, `tests/*.js`)
before finishing — the existing suite must stay green.

## Context

The app (WiSaw repo, branch `feat/device-bound-capture`) attaches a secret (passphrase,
stored as an unsalted SHA-256 hex hash in `Secrets`) to move an identity uuid between
devices, and attests devices at launch via `getAttestationChallenge` /
`recordDeviceAttestation` / `revokeDeviceAttestation` (`lambda-fns/controllers/attestation/`).
A code review found two gaps this change closes:

1. **Join dead-end.** A device joining an already-registered identity via secret can never
   attest: the app attests at launch with `nickName/secret = null` (credentials are
   human-held and never persisted — decision 2026-12-10), while
   `assertAttestationJoiningAllowed` case 2 (`lambda-fns/controllers/attestation/_attestation.ts`)
   demands the registered credentials for any uuid present in `Secrets`. Multi-device uuid
   recovery therefore never produces an attestation row.
2. **Ungated reset.** Secret reset is documented as attestation-gated ("only from a properly
   attested device that already has this uuid attached") but no server path enforces it.

Design decisions (already approved by the user — do not reopen):

- **Join grant, not relaxed credentials.** `registerSecret` gains an optional `deviceUUID`;
  when the registration is a *join* (existing identity returned), the server writes a
  short-lived single-use grant binding that deviceUUID to the uuid. Gate case 2 consults the
  grant only when the presented credentials are absent or mismatched (credential match still
  short-circuits first, so the unauthenticated credential-oracle surface does not widen).
- **Reset is identity-dropping.** The new `resetSecret` mutation is a gate + confirmation:
  it succeeds only when the caller's deviceUUID has a `DeviceAttestations` row for that uuid,
  and returns `true`. It drops nothing server-side (the app abandons the identity locally and
  revokes its own row via the existing `revokeDeviceAttestation`).

## Work items

### 1. Migration: `DeviceJoinGrants`

New migration `migrations/<timestamp>-create-device-join-grants.js` following the existing
`20261206120001-create-device-attestations.js` pattern (TEXT columns, no surrogate PK,
`DeviceJoinGrants` documented in the instructions file's exceptions section — add the entry
there with the *correct shipped* names):

- `deviceUUIDHash` TEXT NOT NULL — SHA-256 hex of the presenting deviceUUID (`_hash`, same as everywhere)
- `uuid` TEXT NOT NULL — lower-cased identity uuid
- `expiresAt` BIGINT NOT NULL — epoch ms
- `createdAt` / `updatedAt` DATE with `CURRENT_TIMESTAMP` defaults (match DeviceAttestations)
- Non-unique index `idx_DeviceJoinGrants_uuid_deviceUUIDHash` on `['uuid', 'deviceUUIDHash']`
  (re-registers may stack grants; the gate reads any live one)
- Proper `down` (dropTable)

### 2. `registerSecret` writes a grant on join

`lambda-fns/controllers/secrets/register.ts` + `graphql/schema.graphql` + resolver wiring in
`lambda-fns/index.ts`:

- Schema: `registerSecret(uuid: String!, nickName: String!, secret: String!, deviceUUID: String): Secret!`
  (new arg optional/additive; existing callers unaffected)
- In the *existing-identity* branch (nickName found, secret matches — currently returns
  `existingSecret[0]`): if `deviceUUID` was supplied and passes `assertValidUuid(deviceUUID,
  'deviceUUID')`, insert one `DeviceJoinGrants` row (`uuid` = the row's uuid lower-cased,
  `deviceUUIDHash` = `_hash(deviceUUID)`, `expiresAt` = now + 24 h; export the TTL as
  `DEVICE_JOIN_GRANT_TTL_MS` from `_attestation.ts`). A malformed or absent `deviceUUID`
  must NOT fail the registration — skip the grant silently.
- The fresh-registration branch writes no grant (a fresh device's launch attestation passes
  gate case 3 anyway).

### 3. Gate case 2 consults the grant; record consumes it

`lambda-fns/controllers/attestation/_attestation.ts` + `recordDeviceAttestation.ts`:

- In `assertAttestationJoiningAllowed` case 2: after `credentialsMatch` fails, check for a
  live grant — `SELECT 1 FROM "DeviceJoinGrants" WHERE "uuid" = $1 AND "deviceUUIDHash" = $2
  AND "expiresAt" > $3` — and return (allow) when found; otherwise throw the existing
  `'try different combination of nickName/secret'` error unchanged. `deviceUUIDHash` is
  already a parameter of the gate; no signature change needed.
- In `recordDeviceAttestation.ts`, after a successful upsert, delete grants for the recorded
  pair: `DELETE FROM "DeviceJoinGrants" WHERE "uuid" = $1 AND "deviceUUIDHash" = $2`
  (single-use; idempotent). Expired rows may remain until a natural sweep — no new TTL job in
  this change; note it in the plan's deferred section.

### 4. New mutation: `resetSecret` (attestation gate)

New controller `lambda-fns/controllers/secrets/reset.ts`, wired in `lambda-fns/index.ts` and
`graphql/schema.graphql`:

- `resetSecret(uuid: String!, deviceUUID: String!, platform: String!): Boolean!`
- Logic: `psql.connect()`; `assertValidUuid(uuid, 'uuid')`; `assertValidUuid(deviceUUID,
  'deviceUUID')`; `normalizePlatform(platform)`; then
  `SELECT 1 FROM "DeviceAttestations" WHERE "uuid" = $1 AND "deviceUUIDHash" = $2 LIMIT 1`
  (uuid lower-cased). No row → throw `new Error('Secret reset requires an attested device')`.
  Row found → `return true`. Nothing is mutated or deleted — the app performs the local
  identity abandon and calls the existing `revokeDeviceAttestation` for its own row.
- Do not reuse `assertAttestationJoiningAllowed` (different intent: authorization, not
  joining) — the one-line row check inline is fine.

### 5. Connection hygiene (review finding BE-1)

The three attestation controllers (`getChallenge.ts`, `recordDeviceAttestation.ts`,
`revokeDeviceAttestation.ts`) and the new `reset.ts` never call `psql.clean()`, unlike the
~60 other controllers (idiomatic pattern: `lambda-fns/controllers/photos/create.ts`). Ensure
every new/changed path releases the connection on success **and** on every throw path
(e.g. `try { ... } finally { await psql.clean() }` or the repo's established idiom).

### 6. Doc fix (review finding)

`.github/instructions/db-migrations.instructions.md` "Documented exceptions" still names
`deviceIdStringHash` / `uq_DeviceAttestations_deviceIdStringHash` for DeviceAttestations;
shipped migration `20261206120001` uses `deviceUUIDHash` / `uq_DeviceAttestations_deviceUUIDHash`.
Correct the text and add the `DeviceJoinGrants` exception entry from item 1.

### 7. Tests (`tests/device-attestation.js`, mocha + psql stub style already in the file)

- GRANT-1: join `registerSecret` with a valid `deviceUUID` inserts exactly one
  `DeviceJoinGrants` row (assert via stub call inspection, uuid lower-cased, hash = sha256 hex);
  malformed `deviceUUID` → registration still succeeds, no grant row; fresh registration → no grant row.
- GRANT-2: gate case 2 with a live grant and null credentials allows (challenge issued);
  with an expired grant (`expiresAt` in the past) → existing error.
- GRANT-4: successful `recordDeviceAttestation` deletes the pair's grants.
- RST-1/RST-2: `resetSecret` returns true when the DeviceAttestations row exists; throws
  `'Secret reset requires an attested device'` when it does not; invalid uuid / platform
  shapes throw before any DB read.
- BE-1: each attestation/reset controller calls `psql.clean()` on success and on a thrown path.
- Wiring: the "additive GraphQL wiring" describe covers the new `resetSecret` mutation and the
  optional `deviceUUID` arg on `registerSecret`.

## Verification

- `npm test` — full suite green (existing + new cases).
- `npx tsc --noEmit` if the repo has a tsconfig check (match whatever CI-less convention the
  repo already uses).

## Boundaries

- Never edit files outside this repo. Never commit `.env` or secrets. No deploys.
- Do not change `_hash`, the `Secrets` table shape, `updateSecret`, or
  `revokeDeviceAttestation` semantics.
- Do not add per-mutation deviceUUID enforcement (next initiative), no TTL sweeper job,
  no gate-case-3/4 or challenge-cap changes.