# Rollout plan — gated backend (epic-rejection-ux-rollout, story 3.2)

Status: **ready to execute** — every release in this plan is a manual, user-owned action. This document writes the order down so the 2026-12-11 stranding failure mode is not repeated.

Scope: `feat/attested-mutations` in both repos — WiSaw (app: proof attachment `e9155f44`, rejection UX `722c8e82`) and WiSaw.cdk (backend gate `b17d5e1`, epic-attestation-gate, done).

## Preconditions

- [ ] Backend gate merged/deployable on `feat/attested-mutations` in WiSaw.cdk (commit `b17d5e1`: 30 gated mutations take `deviceUUID`, dispatcher rejects proofless requests with "Device attestation required"; hard-fail, no log-only phase — user decision 2026-12-11, recorded in `tickets/epic-attestation-gate/epic-attestation-gate.md` Notes and `initiative-attested-mutations.md` Notes).
- [ ] App release containing BOTH shipped commits is built and available to users:
  - `e9155f44` — every gated mutation carries its deviceUUID (central link) + `deleteFriendship` acts with the identity uuid.
  - `722c8e82` — rejection UX: settled toast, one bounded auto-relaunch, queue keeps rejected items.
- [ ] OTA channel reachable: the app ships via `npm run publish:prod` (eas update, `production` branch) or a store build; native code is unchanged in both commits, so OTA suffices.

## 1. Deploy order (E03-REQ-02, S-01)

**Ship the app update and `cdk deploy` the backend gate as one release window, app first by minutes — not days.** There is no safe multi-day soak between the two, for a schema reason:

- The pre-gate schema (prod today, WiSaw.cdk `main`/`23433cb`) declares `deviceUUID` **only** on the five attestation/identity mutations (`registerSecret`, `resetSecret`, `verifyIdentity`, `getAttestationChallenge`, `recordDeviceAttestation`, `revokeDeviceAttestation`) — none of the 30 gated mutations.
- The gate commit (`b17d5e1`) adds the 30 argument declarations **in the same commit as the dispatcher guard** — the schema cannot be deployed without the guard being live.
- The new app unconditionally binds `deviceUUID: $deviceUUID` on every gated mutation whose device has a stored deviceUUID (the link's job, story 2.1). Against the OLD schema, AppSync rejects the unknown argument at validation — so an updated device on an old backend would fail **every gated write**, with a validation error that is not the gate's message (story 3.1's recovery UX would not even recognize it). Gate-first has the mirror failure: 100% of old clients refused on every write.

Either half alone against the other half is an outage; only the pairing works. Sequence inside the window:

1. Ship the app update (`publish:prod` or store release). OTA lands on next launch, so exposure is already gradual.
2. `cdk deploy` the backend gate promptly after — same session is fine; see Rollback (§7) for what reverting does.
3. Post-deploy verification (checklist in §5).

If the app update cannot be rolled out atomically with the gate deploy, the safer alternative is to hold the gate and skip the app update entirely — do NOT let updated devices run against the old schema for long.

## 2. Stale-client window (E03-REQ-02, S-02)

- **Before the app update:** nothing changes — old app + old backend behave exactly as today.
- **Between app update and gate deploy (minutes):** devices that picked up the update while the backend is still old hit AppSync validation errors on gated writes — visible, generic, and gone the moment the gate deploys. Keep this window as short as possible (step 1's rationale).
- **After the gate deploys:** any device still on the old app is rejected on every gated mutation, with the distinguishable error "Device attestation required". Story 3.1's recovery UX only exists in the NEW app, so an old client still shows its generic failure toasts — the action is lost, but recoverably so: updating the app makes every action pass again (its first launch attests silently and writes the `DeviceAttestations` row). No backend data repair is involved.
- Residual risk after the gate deploys is bounded by the OTA tail, not by data: nothing about the deploy corrupts or orphans user state.

## 3. Half-shipped states (E03-REQ-02, S-03)

The incident record's deploy note ("inert until both halves ship") holds for **verification**, not for compatibility — corrected here against the schema facts:

- New app + old backend: NOT inert — validation errors on gated writes (above). Deploy the gate promptly after the app update.
- Old app + new backend: proofless rejections — §2.
- Both new: the gate enforces; legitimate attested devices pass with no notice (OKR-3). Attestation "works" only in this state — run the §5 checklist only after both.

## 4. Recovery paths for blocked devices (E03-REQ-04, S-04)

A device is blocked when no live `DeviceAttestations` row binds `(uuid, hash(deviceUUID))`. Recovery, in order of preference:

1. **Re-verify Identity** — Secret screen → attached view → "Re-verify Identity" (shipped `c5b442e2`; reducer `verifyIdentity` → backend `verify.ts`): presents nick+secret, the server vouches the presenting device with a short-lived join grant, the app clears its attestation record and re-attests immediately. This is the migration path for **pre-attestation identities** (registered before the attestation feature existed — per the incident record's corrected scope, that is every existing user with a secret).
2. **Detach and re-attach** — abandons the identity (mints a fresh uuid, attestation then passes as unregistered), re-attach with the same nick+secret to keep content bound to the original uuid via the join branch. The incident record's no-code recovery; still valid.
3. **Forgotten-secret residual (accepted, no fix)** — an owner who forgot the secret of a stranded identity cannot reset it (`resetSecret` is attestation-gated and there is no row to gate on) and cannot re-vouch (a credential-less re-vouch would be an identity-hijack vector — deliberately not built). The old identity stays unreadable; a new identity can be created. Recorded as accepted in the incident record and commit `9e8520d`.

Legacy nick-only exception (unchanged): pre-cutoff `Secrets` rows accept a matching-nick presentation with no secret at launch attestation — the heal path for the stranded population where the nick is all the device holds.

## 5. Post-deploy verification checklist

- [ ] Real device on the new app, gated backend live: post a photo (createPhoto through the queue), edit a wave, comment — all succeed with no toast (OKR-3 Good signal).
- [ ] Force a rejection (e.g. `revokeDeviceAttestation` for the device, then attempt a gated action): the settled toast appears (A, or B after the bounded relaunches), one relaunch fires, and after **Re-verify Identity** the action succeeds again (story 3.1's hitl row + OKR-2 measurement: count error-path toasts vs successful gated mutations; Passable < 5%).
- [ ] Backend log audit: no unexplained "Device attestation required" spike from updated devices after the fleet absorbs the update (OKR-1 tail check; a spike here means the OTA tail is longer than assumed — wait and re-check, do not roll back the gate unless the rate is unacceptable to the user as owner).
- [ ] `DeviceAttestations` rows appear for attesting devices with the expected `environment` (`production` for distributed builds; dev attests in the development environment and is correctly rejected unless `APP_ATTEST_ALLOW_DEVELOPMENT` is on — incident record).

## 6. Invariants floor (INV-5, S-05)

This rollout **changes no attestation semantics**: challenge TTL, nonce single-use, join-grant behaviour, and gate cases 1–4 in `assertAttestationJoiningAllowed` are untouched by both shipped commits and by this plan. The gate adds a row-existence check per mutation; launch attestation, reset, rotate, and revoke flows behave exactly as they did before. If any rollout step appears to require changing these, stop — that is a design change, not a rollout adjustment.

## 7. Rollback

Rolling the backend back to the pre-gate schema (`b17d5e1~1`) removes the 30 `deviceUUID` argument declarations — so **updated clients break against a reverted backend** (AppSync validation errors on gated writes, §3). A backend rollback is therefore only consistent if app updates are ALSO pulled (revert the OTA/update channel), or accepted as a brief known-broken window for updated devices. There is no state to clean up either way: the gate is a pure request-time check, and nothing it wrote or rejected is half-applied.