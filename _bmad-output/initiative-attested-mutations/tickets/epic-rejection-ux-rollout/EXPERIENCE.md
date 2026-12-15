---
name: WiSaw — Attestation Rejection Experience
description: The settled rejection experience for attestation-gated mutations — one error toast plus auto-relaunch, with queue, cadence, and blocked-state rules. Closes the epic's deferred open question.
status: final
sources:
  - ./epic-rejection-ux-rollout.md
  - ../initiative-attested-mutations.md
updated: 2026-12-12
---

# Attestation Rejection — Experience Spine

> Epic-level section, not a whole-app spine. Covers every main flow that can hit the gate (photo post, wave edit/merge, friend ops, comments, secret ops on the 30 `GATED_MUTATION_NAMES`) plus the offline upload queue. Visual contract: `./DESIGN.md` (attestation-rejection-toast). Trigger: `isAttestationRequiredError(error)` in `src/utils/gatedMutationLink.js` matching the backend's `Device attestation required` message (INV-3, already implemented).

## Foundation

An attestation rejection is deterministic, not transient: retrying the same call in-process cannot help — the backend demands a live `DeviceAttestations` row for `(uuid, deviceUUID)`. The only things that change that row are the silent launch attestation (`src/utils/deviceAttestation.js`, `attestAtLaunch`, unchanged per INV-5) and the secret-screen flows. So the experience is: **tell the user once, then pull the recovery lever that actually works — relaunch.**

## Settled Decisions (no open questions)

| # | Decision | Resolution | Rationale |
|---|---|---|---|
| 1 | Toast copy + title | Exactly the three variants in DESIGN.md: main flow `Not saved` / "Device check failed — restarting the app. Try the action again."; still-blocked `Still not verified`; queue `Upload paused` / "Photo kept — it uploads automatically once the app re-verifies." | Names the two facts E03-REQ-01 demands (action not saved + how it comes back) in ≤ 80 chars so nothing truncates; matches `showErrorToast`'s `title`/`text2` pattern already used in `photoUploadService.js`. |
| 2 | Relaunch cadence | **One relaunch per rejection episode** (a relaunch attempt, not a per-retry refire). The relaunch fires **after a 5s visible grace period** — the toast has `visibilityTime: 5000` and `Updates.reloadAsync()` is scheduled `setTimeout(… , 5000)`. | Per-retry relaunching would let each tap of a stuck button kill the app mid-thought; one episode covers every rejection until recovery. Grace period exists because a toast is erased by its own process restart — the toast is the only explanation the user gets. expo-updates is installed (`~58.0.22`, precedent: `src/components/ForceUpdateModal`), so `Updates.reloadAsync()` is the primitive. |
| 3 | Offline queue variant | On a replay rejection the item **stays queued** (E03-REQ-03), the queue **toast fires once per item per episode**, and no other queue toast fires for the batch. After the relaunch and successful re-attestation, the persisted queue replays normally through the existing upload path. | The queue is AsyncStorage-persisted (`PENDING_UPLOADS_KEY`), so it survives the relaunch — that is what makes "stay queued" free. Once-per-episode prevents an N-failure batch from toasting N times and stacking N relaunches. |
| 4 | Per-flow wording | **One shared experience for all main flows** — photo post, wave edit/merge, friend ops, comments. No flow names the action; none needs distinct wording. Only the queue gets its own variant (decision 3) because "not saved" is wrong there — the photo is safe. | Recovery is identical for every gated mutation (re-attest by relaunch), and the user knows what they just tried; per-flow copy multiplies test surface for zero user value in a hobby project. |
| 5 | States | **Rejected → recovered:** toast + relaunch; relaunch re-runs `attestAtLaunch` silently; the user simply tries the action again (or the queue auto-replays). No "you're verified" confirmation. **Still blocked after relaunch** (revoked/superseded device — backend stays refusing until re-attestation succeeds): the next rejection shows the variant-B toast with the manual recoveries (Secret → "Re-verify Identity", or detach-and-re-attach) and the app **stops auto-relaunching for the rest of that session**. | The relaunch working silently is a feature, not a gap — `attestAtLaunch` is fail-soft by design, so success needs no announcement; the retried action succeeding is the confirmation. The relaunch-loop breaker matters because a revoked device re-rejects every attempt: max one relaunch cycle per episode, and a session already through a failed cycle escalates to manual copy instead of ping-ponging forever. |

## Episode definition (implementation contract for the builder)

- An **episode** opens on the first `isAttestationRequiredError` rejection observed in the current app session, and closes when a rejection arrives with no un-fired relaunch pending **and** the session's relaunch counter shows a failed cycle (episode counter is in-memory module state — a relaunch resets it naturally, which is the desired semantics).
- While an episode is open: dedupe — show at most one toast (main-flow or queue variant; the queue path is allowed exactly its own one toast per its first rejected item) and at most one scheduled relaunch.
- Recovery ladder within a session: 1st rejection episode → toast A/C + relaunch. Relaunch → `attestAtLaunch` runs at startup (existing code, untouched). If gated actions still reject after that relaunch, the next rejection shows toast B and auto-relaunch is disabled until the next manual cold start. This bound is deliberate: two relaunch attempts cover "one bad launch cycle"; beyond that only re-attestation flows with user-held credentials (Re-verify Identity / detach-and-re-attach) can clear it.

## State Patterns

| State | Trigger | Treatment |
|---|---|---|
| Rejected (live action) | `isAttestationRequiredError` on a main-flow mutation | Toast A (variant, if no failed cycle yet) + schedule relaunch at +5s. The optimistic UI update is abandoned with the process — no lingering half-state to clean. |
| Rejected (queued upload) | Same check inside the replay path, **before** the generic `'Complete upload process error'` / retry-exhaustion catches fire | Toast C; item untouched in queue; one relaunch per episode. |
| Recovered | Relaunch → `attestAtLaunch` succeeds | Silence. User retries; queue replays on its own schedule. |
| Still blocked | Rejection after a completed relaunch in the same session | Toast B (manual recovery named, ≤ 80 chars); no further auto-relaunch this session; long-press detail still available. |
| Pre-attestation identity (stranded) | Gated secret/join op rejected before any attestation record exists | Same toast A/C path applies; the durable recovery named in toast B — **Secret → Re-verify Identity** or detach-and-re-attach — is the documented fix (E03-REQ-04 owns naming it in the rollout plan). |

## Voice and Tone (rejection rows)

| Do | Don't |
|---|---|
| "Not saved" — state first, blame-free. | "Device attestation required" (backend token, not user language). |
| Name the recovery that is happening ("restarting the app") or the one the user can take (variant B). | Promise a fix that may not happen ("This will fix it automatically"). |
| Queue: reassure the photo is kept — it is true. | Say "Upload failed" during replay — the item never left the queue. |

## Component Patterns

| Component | Use | Behavioral rules |
|---|---|---|
| Error toast (`showErrorToast`) | The entire surface | `visibilityTime: 5000`; pass rejection as `err` for the detail sheet; never chain a second toast for the same episode. |
| Error detail bottom sheet (existing, `app/_layout.tsx`) | Long-press on rejection toasts | Carries the literal backend message + stack for debuggability. No change to it. |
| `Updates.reloadAsync()` | The recovery lever | Called once per episode, +5s after the toast; fire-and-forget like the attestation code itself. |

## Interaction Primitives

- No new taps required: the recovery is automatic. Variant B is the only state that asks the user to act, and it names the exact screen control ("Re-verify Identity" in Secret).
- Banned for this feature: blocking dialogs, retry buttons on the toast, badge counts of failed actions, a "verification status" surface.

## Accessibility Floor

- The toast is the app's standard error surface — it inherits whatever announcement behavior `react-native-toast-message` already provides on existing error toasts; nothing new to label.
- The 5s grace period is a reading window, not a deadline: nothing is interactive during it, so no motion/size sensitivity is introduced. Reduce Motion is unaffected (toasts use the existing fade).
- Variant B's recovery steps are navigable with the app's existing keyboard/screen-reader flows — "Re-verify Identity" is an existing labeled button.

## Handoff notes for the story refiner

- Story 1 (build order) owns all of this in code; story 2 (rollout plan) only needs the recovery-path names from toast B and decision 5's stranded-identity row.
- The builder must place the `isAttestationRequiredError` check **above** the upload service's generic error handling (`photoUploadService.js` lines ~607/849/904 toast 'Upload failed after retries' / 'Complete upload process error') or the rejection will masquerade as an ordinary failure — and above the 3-retry `uploadFile` loop semantics, since rejection is deterministic.
- The episode state (one toast + one relaunch, failed-cycle flag) is fresh module state — simplest home is a small util next to `gatedMutationLink.js`; a relaunch clears it for free.
- OKR-2's hitl count treats this toast as the counted error path: variants A/B/C are all "app error path" events.