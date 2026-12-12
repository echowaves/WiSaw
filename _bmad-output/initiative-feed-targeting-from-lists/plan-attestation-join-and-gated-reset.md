---
title: 'Attestation join grant + attestation-gated secret reset (app + backend)'
type: feature
ticket: ''
created: '2026-12-10'
status: built
baseline_revision: 'WiSaw ddf8f13718ed301d5c0b7bcbdd822f5e1828a644; WiSaw.cdk c675a96e9581e9506058a5f742f4749d7eaad6e6'
route: 'full'
route_source: 'auto'
risk: 'high'
review: 'quick'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - _bmad-output/initiative-feed-targeting-from-lists/plan-device-attestation-at-launch.md
  - _bmad-output/initiative-feed-targeting-from-lists/plan-attestation-reset-on-secret-change.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Two cross-cutting gaps from the 2026-12-10 branch review: (A) a device joining an already-registered identity via secret can never attest — the app attests with `nickName/secret = null` while backend gate case 2 demands registered credentials, so multi-device uuid recovery silently never produces an attestation row; (B) secret reset is claimed attestation-gated but the server enforces nothing — reset is a local key-delete plus an unauthenticated revoke.

**Approach (user decisions 2026-12-10, OQ-1=b identity-dropping, OQ-2=c join grant):** (A) `registerSecret` gains an optional `deviceUUID`; when the registration is a join (existing identity returned), the backend writes a short-lived join grant binding that deviceUUID to the uuid, and gate case 2 honours a live grant — so the joining device's ordinary silent launch attestation (null credentials) succeeds via the grant and gate case 1 covers every later launch. (B) a new server `resetSecret` mutation that succeeds only when the caller's deviceUUID has a live attested `DeviceAttestations` row for that uuid; the app calls it before the existing local abandon (revoke, key deletes, fresh uuid) and aborts on rejection. Backend work ships as a copy-paste-ready prompt for the WiSaw.cdk workspace (branch `feat/device-bound-capture`).

## Boundaries & Constraints

**Always:**
- Backend repo never edited from this workspace — backend items are prompt text targeting branch `feat/device-bound-capture` in `../WiSaw.cdk`.
- No credential ever written to any persistent store or log (grants store hashes only).
- Existing attestation ops stay additive-compatible: new arguments optional, new table, existing callers/tests keep passing.
- Gate cases 3/4, challenge TTL, and the per-device live-challenge cap semantics unchanged.
- Launch attestation stays silent and fail-soft (retry-by-relaunch); the grant makes retry converge instead of failing forever.
- Max cyclomatic complexity 8; extract helpers, return early.
- Keep BMad records current in both repos (`_bmad-output/`, AGENTS.md `bmad:context`).

**Never:**
- No per-mutation deviceUUID enforcement — next initiative.
- No changes to `_hash`, the `Secrets` table shape, `registerSecret`/`updateSecret` verification semantics, or `revokeDeviceAttestation`.
- No credential re-prompt UX and no relaxation of gate case 2's credential requirement for non-granted devices.
- No touch to vendored `src/zxcvbn.js`, `ios/`, `android/`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| GRANT-1 | Join | `registerSecret(uuid, nickName, secret, deviceUUID)` where nickName exists and secret matches, returning the existing uuid | New `DeviceJoinGrants` row: (lower-cased uuid, deviceUUID hash, expiresAt = now + GRANT_TTL); registration response unchanged | Invalid deviceUUID shape → registration still succeeds, no grant (validated like elsewhere) |
| GRANT-2 | Join then launch attest | Joining device (own row absent) calls `getAttestationChallenge` with null credentials | Gate case 2 finds live grant for (uuid, deviceUUIDHash) → issues nonce; record succeeds; grant deleted on successful record | Expired/absent grant → existing "try different combination" error (unchanged) |
| GRANT-3 | Fresh registration | nickName not found — new identity created | No grant row written (device's own next-launch attestation passes case 3 anyway) | n/a |
| GRANT-4 | Grant abuse bound | Repeated attest attempts with one grant | Single-use: deleted at first successful record; TTL-bounded otherwise | n/a |
| RST-1 | Gated reset happy path | `resetSecret(uuid, deviceUUID, platform)`; live `DeviceAttestations` row for `(uuid, deviceUUIDHash)` exists | Returns true; app proceeds with local abandon (revoke old identity, delete UUID/NICK/SECRET/RECORD keys, mint fresh uuid) | n/a |
| RST-2 | Unattested device | Same call, no matching row, or row expired/consumed | Server throws; app shows error toast and performs NO local mutation | Old identity intact |
| RST-3 | Unsupported platform / no deviceUUID stored | App on simulator or deviceUUID never persisted | App skips the gate call (cannot attest anyway) and performs the existing local reset unchanged | Silent skip, logged |
| BE-1 | Connection hygiene | Any new/changed attestation or reset controller path | `psql.clean()` on success and every throw path (review finding) | n/a |

</frozen-after-approval>

## Code Map

App (`WiSaw`, branch `feat/device-bound-capture`):
- `src/screens/Secret/reducer.js` -- `registerSecret` (~103-152: mutation, cross-uuid revoke, `clearAttestationRecord`); `resetSecret` (~202-236: local abandon flow); `revokeAttestation` (~42-70). Both target functions live here.
- `src/utils/deviceAttestation.js` -- `getStoredDeviceUUID` (exported, read-only); launch attestation flow unchanged.
- `src/screens/Secret/index.js` -- reset confirmation handler (~216) calls `reducer.resetSecret({ topOffset })`; unchanged if the gate stays inside the reducer.
- `src/consts.js` -- SecureStore key constants (~30-57); no new key.
- Tests: `src/screens/Secret/__tests__/secretAttestation.test.js`, `src/screens/Secret/__tests__/resetSecret.test.js` (stateful uuid store + events log; ordering pinned there); `src/utils/__tests__/deviceAttestation.test.js` (launch flow — must stay green untouched).

Backend (`WiSaw.cdk`, same branch — prompt-only from here):
- `lambda-fns/controllers/attestation/_attestation.ts` -- `assertAttestationJoiningAllowed` (~54-95): case 1 own-row check, case 2 credential gate; grant check slots into case 2.
- `lambda-fns/controllers/secrets/register.ts` -- join branch = "nickName found, secret matches" (~85-90); grant insert goes there.
- `lambda-fns/controllers/attestation/revokeDeviceAttestation.ts` -- row-key pattern `(uuid, platform, deviceUUIDHash)` to mirror in the new reset controller; attestation controllers lack `psql.clean()` (idiom: `controllers/photos/create.ts`).
- `lambda-fns/index.ts` (~269-306) + `graphql/schema.graphql` (~415-430, ~549-600) -- resolver wiring, mutation shapes.
- `_migrations/20261206120001-create-device-attestations.js` -- `DeviceAttestations` shape reference for the new `DeviceJoinGrants` migration; `.github/instructions/db-migrations.instructions.md` conventions apply (and its stale `deviceIdStringHash` exception text should be corrected — review finding).
- `tests/device-attestation.js` -- mocha + psql-stub suite (describe blocks at lines 130-930) to extend.

## Tasks & Acceptance

**Execution:**
- [x] `../WiSaw.cdk` (prompt only) -- write `plan-attestation-join-and-gated-reset-backend-prompt.md` beside this plan: (1) `DeviceJoinGrants` migration + grant write in `register.ts` join branch; (2) grant check in gate case 2 + delete-on-record; (3) new `resetSecret(uuid, deviceUUID, platform): Boolean!` controller gated on a live attested row; (4) `psql.clean()` hygiene across attestation controllers; (5) fix stale migration-instructions doc; (6) mocha tests for all -- rationale: backend is prompt-only from this workspace
- [x] `src/screens/Secret/reducer.js` -- extend the `registerSecret` gql mutation with optional `$deviceUUID: String` and pass `getStoredDeviceUUID()`; on success no other change (next-launch silent attestation now converges via the grant) -- rationale: GRANT-1..4
- [x] `src/screens/Secret/reducer.js` -- at the top of `resetSecret`, add the gated call: when `currentPlatform()` and a stored deviceUUID both exist, mutate the new `resetSecret(uuid, deviceUUID, platform)`; on error toast + rethrow (no local mutation); on unsupported platform/no deviceUUID skip with a log; then run the existing abandon flow unchanged -- rationale: RST-1..3, OQ-1=b
- [x] `src/screens/Secret/__tests__/secretAttestation.test.js` -- pin: registerSecret sends deviceUUID; same-uuid echo and fresh-register paths unchanged -- rationale: GRANT-1, JOIN regression
- [x] `src/screens/Secret/__tests__/resetSecret.test.js` -- pin: gate mutation precedes every local delete (events-log ordering); server rejection aborts with no deletes and a toast; simulator/no-deviceUUID path skips the gate and resets locally; timeout/hang keeps existing revoke-timeout tests green -- rationale: RST-1..3

**Acceptance Criteria:**
- GRANT-1: WHEN registerSecret matches an existing identity and a well-formed deviceUUID is presented, the backend shall create exactly one unexpired join-grant row binding that deviceUUID to the returned uuid.
- GRANT-2: WHEN a device without its own attestation row presents a live grant, the backend shall issue a challenge and accept the record with null credentials, deleting the grant on successful record.
- GRANT-4: WHEN a grant has been used once or expired, the backend shall reject further credential-less joins for it exactly as before the feature.
- RST-1: WHEN resetSecret is called by a device with a live attested row, the backend shall return true and the app shall complete the local abandon (fresh uuid minted, old identity revoked).
- RST-2: WHEN the backend rejects the gated reset, the app shall change no local keys and show an error toast.
- RST-3: WHEN the platform is unsupported or no deviceUUID is stored, the app shall skip the gate and perform the local reset unchanged.
- BE-1: WHEN any attestation or reset controller path completes or throws, the backend shall release its connection via `psql.clean()`.

## Implementation Notes

- 2026-12-10: App side implemented (subagent unavailable in this session — implemented directly per step-03). `assertResetAllowed` extracted as its own helper (complexity headroom); gate skipped when there is no stored uuid too (nothing to authorize — same skip as the existing revoke). `resetSecret.test.js` gqlClient mock now dispatches on the mutation document (gate and revoke share a variable shape); `defaultMutate` is re-applied in `beforeEach` so per-test overrides cannot leak.
- Verification run: `npx jest --watchman=false src/screens/Secret/__tests__ src/utils/__tests__/deviceAttestation.test.js` — 37/37 pass. Full suite: 195/196 — the single failure (`PhotosList/upload/__tests__/queueWriteLock.test.js`) reproduces identically at baseline `ddf8f137` (verified via stash) and is untouched by this change; left as-is per policy (no unrelated fixes).
- Lint: `HOME="$TMPDIR" npx ts-standard` on the three changed files — only the pre-existing unused `showInfoToast` import finding; no new findings.
- Matrix rows GRANT-2, GRANT-4, BE-1 are backend-only: covered by the mocha cases enumerated in the backend prompt; they run in the WiSaw.cdk session, not here (inherent to the prompt-only backend policy). App-side rows RST-1..3 and the GRANT-1 client half (deviceUUID is sent) are pinned by the passing tests above.

## Plan Change Log

## Review Triage Log

- Pass 1 (2026-12-10, lens: quick). Verdicts: 0 high / 0 medium / 0 low / 1 false / 1 defer.
  - **false** — "Fourth gate-skip condition (no stored uuid) is an unlogged deviation from RST-3; should be in Plan Change Log." Refuted: the plan task scopes the gate to "platform and stored deviceUUID both exist", a missing uuid is an unspecified edge whose skip matches pre-existing tested revoke behavior, and the plan template places implementation decisions in Implementation Notes reserving Plan Change Log for step-04 loopbacks — the disclosure is where the template puts it.
  - **defer** — "AGENTS.md `bmad:context` block does not mention the new resetSecret gate." Real staleness, but the fix edits an agent-context file and the block is refresh-managed (bmad-project-context), and the gate is only half-shipped until the backend prompt lands in WiSaw.cdk — routed to deferred-work.md per step-04 rules.

## Design Notes

Join grant replaces the earlier one-shot-credential-hand-off idea: the server, not the client, vouches for the join at `registerSecret` time (the one moment credentials are legitimately in hand), so the client's silent null-credential launch path needs zero changes and there is no retry gap (OQ-2=c). Grant row stores `_hash(deviceUUID)` only; TTL ~24 h, deleted at first successful `recordDeviceAttestation` — single-use bounds replay. Inside gate case 2, a credential match still short-circuits first and the grant is consulted only when credentials are absent or mismatched, so the credential-oracle surface (adversarial finding #4) is unchanged. Reset (OQ-1=b) reuses gate case 1's row query as the authorization check — no new proof exchange; live per-mutation proof stays in the next initiative. Simulator/no-deviceUUID bypass preserves today's behavior on hardware that cannot attest; real-device enforcement is unaffected. Repeating the row-check SQL inline in the new controller (rather than exporting a helper) is acceptable — two call sites, different intents (gate vs authorization); consolidate only if a third appears.

## Verification

**Commands:**
- `npx jest --watchman=false src/screens/Secret/__tests__ src/utils/__tests__/deviceAttestation.test.js` -- expected: all pass, including existing ordering/skip-check/timeout tests
- `HOME="$TMPDIR" npx ts-standard src/screens/Secret/reducer.js` -- expected: no NEW findings vs the ~600-finding baseline
- Backend prompt's own verification (run in the WiSaw.cdk session): repo's mocha suite green, including new grant/reset describes