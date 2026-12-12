# Plan: attestations carry the device's stored nick; legacy nick-only gate exception

Date: 2026-12-11. Route: full (touches the joining gate's admission rules — security-relevant).
Cross-repo: WiSaw (client) + WiSaw.cdk (gate). Branch `feat/device-bound-capture` in both.

## User-stated contract (2026-12-11, supersedes the 2026-12-10 null-credentials posture)

- **Existing (attached) devices** attest at launch with **uuid + deviceUUID + nickName** —
  the nick IS stored on the device; only the secret is human-held and never persisted.
- **Anonymous devices** attest with **uuid + deviceUUID** only (they hold no nick).
- **During the attach flow** (user just typed nick+secret), the immediate re-attestation
  carries **uuid + nickName + secret + deviceUUID** — the secret is in memory, never stored.
- **Gate rule:** for a registered uuid, attestation from a *different* deviceUUID still
  expects nick AND secret (or a grant). The nick-only presentation (no secret at all) is
  accepted **only for legacy identities** — identities registered before the migration
  deployment. That scoping is the only way the server can honor "existing devices only":
  post-cutoff registrations always have a working path (the create/join branch vouches the
  registrant), so the exception is unnecessary for them and would only widen the
  plant-then-attest surface.

## Why legacy-scoped (the security call)

`nickName` is not feed-enumerable, but `WaveMember` exposes `uuid` + `nickName` to wave
co-members — a blanket nick-only exception would let anyone knowing a victim's uuid+nick
(e.g. a wave co-member) hold an attestation row under the victim's uuid, feeding the
plant-then-attest residual. Legacy-row scoping (`Secrets.createdAt <` cutoff constant)
bounds the exception to exactly the pre-attestation population the incident created, and
is removable by deleting the constant + helper once that population is migrated.

## Design

### Server (WiSaw.cdk) — `lambda-fns/controllers/attestation/_attestation.ts`

- `LEGACY_IDENTITY_CUTOFF_MS = Date.parse('2026-12-12T00:00:00Z')` — identities registered
  before the verifyIdentity migration deploy are legacy. Today's test registrations are
  inside the window; anything from the cutoff on uses the normal paths.
- Case 2's SELECT gains `"createdAt"`; on `assertCredentialsMatch` failure the gate tries
  `legacyNickOnlyPass(row, nickName, secret)` BEFORE the grant lookup:
  legacy row AND no secret presented at all (null/undefined/'') AND nick matches the
  stored nick (case-insensitive) → pass. A PRESENT-but-wrong secret never takes the
  exception (the credential oracle surface stays identical).
- Order inside case 2's catch: nick-only exception → grant → reject. (A legacy device with
  a grant passes either way.)

### Client (WiSaw) — `src/utils/deviceAttestation.js` + `src/screens/Secret/reducer.js`

- `readStoredNickName()` — best-effort SecureStore read of `NICK_NAME_KEY` (same shape as
  `getStoredDeviceUUID`; never throws). `SECRET_KEY` is NEVER read (unchanged law).
- `attestAtLaunch(uuid, presented = null)` — `presented` is `{ nickName, secret }`, used
  ONLY by the attach flow (secret in memory). The launch path passes nothing and the flow
  reads the stored nick itself: attached device → nick carried; anonymous → null.
  `attestOnce` sends the same presentation to both `getAttestationChallenge` and
  `recordDeviceAttestation` (the gate runs at both points and must see one presentation).
- `reattestNow(uuid, presented = null)`; `registerSecret` passes
  `{ nickName, secret }` (typed values, in scope at the success path — nothing persisted).
  `resetSecret`/`detachIdentity`/`verifyIdentity` keep the plain call (nick auto-read from
  storage; case 1 / grant / record covers them).
- In-flight dedup stays keyed on uuid: a concurrent launch run may absorb an attach trigger
  — acceptable (the nick-only or grant path covers both populations; next launch retries).

## Work items

- [x] cdk: `_attestation.ts` cutoff + `legacyNickOnlyPass` + case-2 SELECT createdAt; tests
      LEG-1..6 (legacy nick-only passes challenge AND record end-to-end; wrong-nick and
      present-wrong-secret reject; post-cutoff nick-only rejects, full credentials pass;
      grant lookup not consulted when the exception fires). Suite: 101 passing.
- [x] app: `deviceAttestation.js` — `readStoredNickName()`, `attestAtLaunch(uuid, presented)`,
      same presentation on challenge AND record; `reducer.js` — `reattestNow(uuid, presented)`,
      registerSecret passes the typed `{ nickName, secret }`.
- [x] app tests: CLIENT-3 pin rewritten (stored nick carried on both calls, SECRET_KEY never
      read, anonymous sends null); new anonymous-device and attach-presentation pins;
      reattest pins updated for the 2-arg signature (reset/detach/verify → `(uuid, null)`,
      register → `(uuid, { nickName, secret })`). Suites: 97 passing.
- [x] Records: contract sections in `plan-verify-identity-migration.md` and the cdk incident
      record marked revised; deferred-work entry for the wave-co-member residual + cutoff
      removal after migration.
- [x] Verification: cdk suite 101/101; `npx jest --watchman=false src/utils src/screens/Secret`
      97/97; lint clean on all changed files (0 findings, baseline parity).

## Order-independence

Client-before-backend: an old gate treats the carried nick exactly like today's nulls
(credentialsMatch fails on the missing secret → grant → reject/skip) — no breakage.
Backend-before-client: the exception simply has no nick-only callers yet. Either order is
safe; backend-first is still cleaner.

## Plan Change Log

- 2026-12-11: plan created; implemented same session.