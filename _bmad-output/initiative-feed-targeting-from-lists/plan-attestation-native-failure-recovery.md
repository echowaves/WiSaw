---
title: 'Harden iOS attestation failure recovery: re-mint on any non-server error, log native codes'
type: 'bugfix'
ticket: ''
created: '2026-12-14'
status: 'built'
baseline_revision: '88817357f23aa2a2ff37072c967d333fdf8fafe2'
route: 'oneshot'
route_source: 'pinned'
risk: 'low'
review: 'quick'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Prod diagnosis (2026-12-14, `../WiSaw.cdk/_bmad-output/incident-2026-12-11-launch-attestation-prod-outage.md` lineage) found a dev build whose launch attestation dies at the native `attestKeyAsync` with `DCError.invalidInput` (`ERR_APP_INTEGRITY_INVALID_INPUT` — Apple-side rejection despite well-formed inputs). `src/utils/deviceAttestation.js` only re-mints the enclave key on `ERR_APP_INTEGRITY_INVALID_KEY`, so this device re-attests with the **same rejected key every launch** — a permanent, self-inflicted attestation failure while the mutation gate rejects everything downstream. Separately, the deferred-failure log line carries only the error message, so prod diagnostics cannot distinguish native error codes without attaching a dev build.

**Approach:** Two client-side changes in `src/utils/deviceAttestation.js`, following Expo's documented guidance ("if `ERR_APP_INTEGRITY_SERVER_UNAVAILABLE`, retry later with the same key; for any other error, discard the key identifier and create a new key"): (1) `attestIOS` re-mints the key once on **any** native failure except `serverUnavailable`, instead of only `invalidKey`; (2) both the re-mint log line and the `Device attestation deferred to next launch:` line carry the native error code (`error?.code ?? error?.nativeError?.code`) when present. Bounded at one re-mint per launch; silent-by-design contract (never throws, never toasts) unchanged.

**Decisions settled by the agent autonomously (user delegated):** `featureUnsupported` is not excluded from re-minting — the `isSupported` preflight (`isPlatformAttestationBlocked`) runs before any server contact, so reaching it at attest time is anomalous and a failed re-mint propagates to the same deferred-to-next-launch end state; keeping the rule "everything except serverUnavailable" matches Expo's guidance verbatim. Code errors without an `ERR_APP_INTEGRITY_*` code are also re-minted (bounded, harmless). Android path untouched (no key concept). No backend change — the gate and record contract are correct; this hardens only the device's recovery from a native rejection.

</frozen-after-approval>

## Implementation Notes

Oneshot route, so the rationale lives here. Trigger: prod deploy of `feat/attested-mutations` (both repos) left `DeviceAttestations` empty; the orphan unconsumed challenge row proved the client fetched a challenge and died at the native step. The existing recovery (`isInvalidKeyError` → re-mint once) covers only `invalidKey`; `invalidInput` falls through to the same-key retry forever.

**Change sites — `src/utils/deviceAttestation.js`:**

1. Replace `isInvalidKeyError` with two helpers keeping the same code carrier (`error?.code ?? error?.nativeError?.code`): `nativeErrorCode(error)` (returns the code or null) and `isServerUnavailableError(error)` (=== `'ERR_APP_INTEGRITY_SERVER_UNAVAILABLE'`).
2. `attestIOS` catch: rethrow when `isServerUnavailableError(error)` (same key stays valid — Expo: retry later with the same key); otherwise log the failure **with its code** (`nativeErrorCode(error) ?? 'no code'` plus the message), `mintKeyId()` once, re-attest once with the fresh key. Second failure propagates — no loop. Comment must cite the 2026-12-14 prod diagnosis as the reason the rule widened beyond `invalidKey`.
3. `attestAtLaunch` catch: the deferred line becomes `` `Device attestation deferred to next launch: ${code}: ${message}` `` when a code is present (prefix format preserved — the incident-record diagnostic greps it), unchanged message-only otherwise.

**Tests — `src/utils/__tests__/deviceAttestation.test.js`** (same file conventions: `Object.assign(new Error(...), { code: 'ERR_APP_INTEGRITY_*' })` mocks, B-series pins):

- Keep B-5 (`invalidKey` re-mint) passing unchanged.
- New pin: `invalidInput` first-call rejection → one `generateKeyAsync` re-mint, second `attestKeyAsync` with the fresh keyId, record call carries `{ attestation, keyId }` of the fresh pair.
- New pin: `serverUnavailable` → `generateKeyAsync` NOT called, `attestKeyAsync` called once, launch defers (no record write, record cleared).
- New pin: deferred log line carries the native code string.

**Constraints:** max cyclomatic complexity 8 (AGENTS.md); no new deps; silent-by-design (`attestAtLaunch` never rejects/toasts) preserved; no changes to challenge/record wire contract, gate handling, or queue code.

**Completion (2026-12-14, `feat/attested-mutations`, baseline `88817357`):** files touched: `src/utils/deviceAttestation.js` (replaced `isInvalidKeyError` with `nativeErrorCode` + `isServerUnavailableError`; `attestIOS` re-mints on any non-serverUnavailable native failure with the code in the log line; `attestAtLaunch`'s deferred line carries `code: message` when a code is present) and `src/utils/__tests__/deviceAttestation.test.js` (3 new pins: invalidInput re-mint, serverUnavailable keeps key + defers, deferred line carries the code; header comment updated). Review patches applied: `nativeErrorCode` normalized to string-or-null (empty-string code reads as absent at both log sites), deferred line coerces the thrown value with `String()` to protect the never-throws contract, serverUnavailable pin gained the "no record write" negative assertion. Verification: `npx jest --watchman=false src/utils/__tests__/deviceAttestation.test.js` → 30/30 pass; `HOME="$TMPDIR" npx ts-standard` on both files → clean. No other references to the removed helper existed (grepped).

## Plan Change Log

## Review Triage Log

Quick lens (session ses_d898a185bffeWL3lM8l5S70CH7), 5 findings, all verified real, all patched:

- **Stale plan artifact in review diff / empty index blob** — real (process). The `git add -N` intent-to-add entry held git's empty blob and the diff was captured before the `lenses_ran` edit; a bare index commit would have committed an empty plan. Action: commit stage re-adds the file's real content (`git add` the path); no code impact.
- **serverUnavailable pin missing "no record write" assertion** — real, low. The plan's own test spec says "no record write, record cleared"; only the latter was pinned, against the adjacent B-4 negative-pin convention. Patched: added `expect(SecureStore.setItemAsync).not.toHaveBeenCalledWith(CONST.ATTESTATION_RECORD_KEY, expect.anything())`.
- **Empty-string code rendered inconsistently by the two log sites** — real, low (edge case; no current bridge source emits `''`). `??` passes `''` through, so the re-mint log logged an empty token while the deferred line treated it as absent, contradicting the plan's "code or null". Patched: `nativeErrorCode` now returns string-or-null with an explicit empty-string check.
- **Template interpolation could throw inside the never-throws catch** — real but theoretical (no current failure source throws a Symbol); still the first divergence from the file's raw-`console.log` convention and a pinned-invariant violation if ever reached. Patched: the deferred line builds `error?.message ?? String(error)` once — `String()` never throws on exotic values.
- **Duplicate `## Implementation Notes` headings in the plan** — real (my edit inserted a second heading). Patched: completion text merged into the single section.

No findings deferred.

## Verification

**Commands:**
- `npx jest --watchman=false src/utils/__tests__/deviceAttestation.test.js` -- expected: all pins pass, including the three new ones
- `HOME="$TMPDIR" npx ts-standard src/utils/deviceAttestation.js src/utils/__tests__/deviceAttestation.test.js` -- expected: no NEW findings vs the pre-change baseline for these files (repo baseline is ~600 findings; lint only changed files per AGENTS.md)