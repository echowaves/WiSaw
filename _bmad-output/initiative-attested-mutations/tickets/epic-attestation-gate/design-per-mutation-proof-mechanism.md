# Design record — per-mutation proof mechanism (epic-attestation-gate spike 1)

Status: **accepted** (spike 1, E01-REQ-03) — user chose Option B, 2026-12-12.

## Question

What does the app attach to a gated mutation, and what does the backend verify, so that only
calls from a legitimate attested mobile device modify backend state?

## Evidence (verified against live code, 2026-12-12)

- `@expo/app-integrity` native module (`node_modules/@expo/app-integrity/build/ExpoAppIntegrity.types.d.ts`):
  - iOS: `generateKeyAsync`, `attestKeyAsync` (launch), **`generateAssertionAsync(keyId, challenge)`** —
    a Secure-Enclave signature per challenge; verifiable server-side with the stored `publicKey`.
  - Android: only `prepareIntegrityTokenProviderAsync` + `requestIntegrityCheckAsync` — a point-in-time,
    network-bound Play Integrity check. No per-request signing primitive exists on Android.
- `DeviceAttestations` (`../WiSaw.cdk/migrations/20261206120001-create-device-attestations.js`):
  keyed by `deviceUUIDHash` (SHA-256; raw deviceUUID never stored), carries `uuid`, `platform`,
  `keyId`, `publicKey` (iOS only — stored "so the later assertion-binding epic can verify assertions"),
  `environment`, `attestedAt`. `revokeDeviceAttestation` deletes rows; `recordDeviceAttestation` upserts
  in place on re-attestation (uuid rotation follows the device's row).
- The shipped `resetSecret` gate (`../WiSaw.cdk/lambda-fns/controllers/secrets/reset.ts`) already does a
  live-row check for `(uuid, deviceUUIDHash)` — the same check this gate needs, in production.
- App side: `deviceUUID` minted once, stored in SecureStore (`src/utils/deviceAttestation.js`,
  `getStoredDeviceUUID`); the local attestation record is a skip-check only, never a proof.

## Options considered

### A — Per-mutation platform assertions

iOS signs every mutation's server challenge with `generateAssertionAsync`; Android has no equivalent.
**Verdict: rejected** — not unifiable; Android would need a second mechanism or no gate at all, and a
per-mutation network Play check adds cost and latency to every write.

### B — Live attestation row check with presented deviceUUID  ← recommended

Every gated mutation carries `deviceUUID` (already minted and stored per device). The backend gate:

1. hashes the presented `deviceUUID` (same `_hash` as everywhere else);
2. requires a row in `DeviceAttestations` with that `deviceUUIDHash` **and** `uuid` equal to the
   mutation's acting identity (the `uuid` argument the mutation already carries);
3. no matching row → reject with the distinguishable attestation error (INV-3).

Trust argument: the row exists only because a real device passed Apple/Google attestation for that
`(deviceUUID, uuid)` pair; the deviceUUID is SecureStore-held and never transmitted except as this
proof; replaying a mutation requires extracting identity from a compromised attested device, which is
the strongest guarantee available without per-request Android cryptography. Mirrors the `resetSecret`
gate exactly (shipped, tested, incident-hardened).

- **Revocation:** deleting the row instantly disarms the device — no extra state.
- **Identity rotation:** re-attestation upserts the row under the same `deviceUUIDHash`, so the gate
  follows the device across uuid changes with no action.
- **Offline queue:** a queued upload presents the device's `deviceUUID` at upload time; the row check
  passes iff the row is still live and bound to the acting identity. A revoked device's queued uploads
  fail with the distinguishable error (E03 owns what the user sees). No capture-time freshness term:
  the gate is row-existence at request time, so no new TTL is introduced (per the initiative Assumption).
- **Cost:** one indexed SELECT per gated mutation (same shape as `resetSecret`'s check).

### C — Server-issued post-attestation session ticket

After a successful `recordDeviceAttestation`, the backend issues a short-lived signed ticket
(deviceUUIDHash+uuid+exp); mutations present the ticket; the server verifies the signature (and
optionally row liveness). Adds proof of a *recent* native attestation, but: new table or token
format, TTL/refresh policy, revocation lag within TTL, offline staleness handling — all new moving
parts on top of B's guarantee. **Verdict: deferred hardening layer**, not this initiative
(brainstorm's "Option B later" pattern). Revisit if row-existence ever proves too weak.

### D — Hybrid (iOS assertions now, Android tickets)

Two wire formats, two verification paths, platform-split behavior. **Verdict: rejected** —
complexity without added coverage over B for the stated goal.

## Decision (accepted 2026-12-12 by user)

**Option B.** Wire format: gated mutations gain two optional-at-schema-level arguments
`deviceUUID: String` (required-in-practice; absent → rejected like any proofless request). Verification
rule: the live-row check above, implemented as **one shared guard helper** invoked by every gated
resolver (complexity-8 discipline), reusing the `resetSecret` row-query pattern. Rejection error: a
distinct message/error code (E03 and epic-app-attaches-proofs key off it). Authorization scope: the
guard authorizes exactly `(acting uuid, presented deviceUUID)` — it does not inspect target-resource
ownership, which stays the resolver's existing job.

## Consequences for the stories

- Story 1.2 (backend gate): args on ~34 gated mutations in `schema.graphql`, `index.ts` wiring, guard
  helper + per-controller invocation, distinguishable error, mocha cases per the story's matrix.
- Epic 2 (app attaches proofs): attachment point is the central Apollo link — it must add
  `deviceUUID` to every gated mutation's variables; `revokeDeviceAttestation` is exempt but harmless
  if it carries it.
- Epic 3: the distinguishable error is its contract; queued-upload rejection behavior is B's row check
  at upload time, already defined above.