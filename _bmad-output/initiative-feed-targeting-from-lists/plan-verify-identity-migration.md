# Plan: verifyIdentity client flow — migration path for pre-attestation identities

Date: 2026-12-11. Route: oneshot. Repo: WiSaw (client half); server half already implemented
in WiSaw.cdk `feat/device-bound-capture` commit `da0acf0` (`verifyIdentity(uuid, nickName,
secret, deviceUUID): Boolean!`).

## Problem

Every identity registered before launch attestation existed (prod's newest `Secrets` row:
2026-11-30) can never obtain an attestation row: gate case 2 rejects null-credential launch
attestation, no `DeviceAttestations` row can predate the feature, no grant was ever issued,
and no existing client path re-presents credentials for an attached identity (the attach form
only renders without an identity; `updateSecret` carries no `deviceUUID`). Full analysis:
WiSaw.cdk `_bmad-output/incident-2026-12-11-launch-attestation-prod-outage.md`.

The server mutation `verifyIdentity` is the repair path: the device proves it carries the
identity by presenting the registered nick+secret; the server vouches the device with a
short-lived join grant; the silent launch attestation then passes gate case 2. Nothing is
rotated, returned, or stored beyond the grant.

## Approach

Client half only — one user-facing change: a **"Re-verify Identity"** action in the attached
identity view of the Secret screen.

- `src/screens/Secret/reducer.js` — new `verifyIdentity({ uuid, nickName, secret, topOffset })`:
  - `getAttestationContext()` precondition (same gate as `resetSecret`): null context (simulator
    / no persisted deviceUUID) throws before any network call — the mutation requires a
    `deviceUUID` to vouch, and such a device could never attest anyway.
  - `VERIFY_IDENTITY` gql mutation with `{ uuid, nickName, secret, deviceUUID }` — **no
    `platform` arg** (the grant is platform-bound only through the deviceUUID hash).
  - `Boolean!` contract check (`!== true` throws) before any local effect — same posture as
    `resetSecret`.
  - Success: `clearStoredRecord()` then `reattestNow(uuid)` — deterministic re-attestation in
    the same session (the fresh grant carries it through gate case 2; IMM-2 rationale: a stale
    record would otherwise make the re-attestation a no-op skip). nick+secret are NOT persisted
    (human-held decision 2026-12-10). Nothing else local changes — the identity persists.
  - Failure: log + error toast + rethrow (screen pattern).
- `src/screens/Secret/index.js` — attached identity view gains an ActionRow
  "Re-verify Identity" (between "Forgot Secret? Reset" and Detach) toggling an inline form:
  hint text, prefilled nickname field, single "Current secret" field (no confirm/strength —
  the server is the oracle for an EXISTING secret; strength requirements would lock out users
  whose original secret was weak). Submit uses a dedicated `canVerify`
  (`validateNickname` clean + secret ≥ minNickNameLength) instead of the shared `canSubmit`
  (which demands confirm-match + strength ≥ 3). Mutual exclusivity with the other two forms,
  `resetFields` closes it, success → `resetFields` + toast. No new theme tokens (reuses
  `resetFormHint` and existing form styles) — `audit:theme` stays green by construction.
- `src/screens/Secret/__tests__/verifyIdentity.test.js` — new suite on the shared
  `secretMocks` header: happy path (args shape incl. no platform, record cleared,
  `attestAtLaunch(uuid)` fired, return value), non-`true` payload aborts before local
  effects, missing attestation context throws before the mutation, mutation error propagates
  with no local mutation.

## Work items

- [x] `src/screens/Secret/reducer.js` — `VERIFY_IDENTITY` + `verifyIdentity` export
- [x] `src/screens/Secret/index.js` — state/toggles, ActionRow + form, `handleVerifySubmit`, `canVerify`
- [x] `src/screens/Secret/__tests__/verifyIdentity.test.js` — four pins above
- [x] Verification: `npx jest --watchman=false src/screens/Secret` green (21/21); lint changed files vs baseline
- [x] Records: this plan's change log; WiSaw.cdk `deferred-work.md` app-half closure

## Out of scope

- Proactive prompting (heuristic "attached but no local attestation record" banner/card) —
  product decision deferred to the assertion epic's UX; the action is simply visible to all
  attached identities for now.
- Any backend change (server half shipped in `da0acf0`; inert until `cdk deploy`).
- `updateSecret`/`registerSecret` behavior.

## Verification

- `npx jest --watchman=false src/screens/Secret` — all Secret suites green.
- `HOME="$TMPDIR" npx ts-standard` on changed files vs baseline (no new findings).
- No theme-token change → `audit:theme` unaffected (still run once as belt-and-braces).
- Manual (user): dev build against a backend with `da0acf0` deployed — attached identity,
  Re-verify Identity with the real secret → Metro logs `Device attestation recorded for
  platform <os>`; `DeviceAttestations` gains a row.

## Attestation contract confirmation (user-stated rule, 2026-12-11)

> **REVISED same day** by `plan-attestation-nick-carrying.md`: point 5 below ("client
> sends nickName: null") was superseded — the client now carries the STORED nick on launch
> attestation (the device holds the nick; only the secret is never stored), and the gate
> honors a nick-only presentation for legacy identities. Points 1–4 stand.

User-restated contract, verified line-by-line against `_attestation.ts`
`assertAttestationJoiningAllowed` in WiSaw.cdk:

1. **Existing device, own row (case 1):** attests with only what is on the
   device (uuid + deviceUUID); nick/secret are irrelevant to the pass.
2. **Existing device, no row (pre-attestation identity):** no safe
   credential-less path can exist — `verifyIdentity` (nick+secret → grant) or
   detach is the only route. This plan's action is that route, surfaced in the UI.
3. **Different deviceUUID, same registered uuid (case 2):** nick AND secret are
   always expected; nick alone never satisfies `assertCredentialsMatch`.
4. **The grant path is the sanctioned exception, transitively compliant:**
   `DeviceJoinGrants` rows are created only by calls that presented nick+secret
   (`registerSecret` join/create branch, `verifyIdentity`) — a join never
   happens without credentials having been presented; the grant is a time-boxed
   receipt of that presentation.
5. **Client sends `nickName: null` although the nick is stored** (decision
   2026-12-10: nick+secret human-held; the server has no pass-path using nick
   alone). A "uuid + deviceUUID + nick" pass condition deliberately does not
   exist — nick is quasi-public and accepting it would reopen the identity-
   hijack vector. Attaching the stored nick to attest calls for audit/hint
   purposes (no gate effect) remains an option, not implemented.

## Plan Change Log

- 2026-12-11: plan created; implemented same session on `feat/device-bound-capture`.
- 2026-12-11: verification results — jest 21/21 green; `audit:theme` unchanged by construction
  (no new tokens; 234/61/36 counts are baseline). Lint: reducer and test file perfectly clean;
  `index.js` gains only the same JSX-indentation finding categories the file's existing form
  blocks already carry at baseline (the new form mirrors the reset/change form style
  deliberately) — no new logic-category findings. Not "fixed" to standard style because that
  would make the new block inconsistent with its siblings; repo policy is baseline comparison.