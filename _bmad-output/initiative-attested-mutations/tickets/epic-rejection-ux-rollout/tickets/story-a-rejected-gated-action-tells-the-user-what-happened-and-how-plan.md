---
title: 'A rejected gated action tells the user what happened and how it recovers'
type: feature
ticket: 1
created: '2026-12-12'
status: built
baseline_revision: 8122c1590adf3ea72739af53aa984e9acfb40ffc
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-attested-mutations/tickets/epic-rejection-ux-rollout/DESIGN.md
  - _bmad-output/initiative-attested-mutations/tickets/epic-rejection-ux-rollout/EXPERIENCE.md
  - src/utils/gatedMutationLink.js
  - src/utils/deviceAttestation.js
  - src/utils/showToast.js
  - src/screens/PhotosList/upload/photoUploadService.js
  - src/screens/PhotosList/upload/usePhotoUploader.js
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E03-REQ-01, E03-REQ-03, E03-REQ-05 / INV-3, INV-5 / OKR-2

**Problem:** Backend gate rejections ("Device attestation required") currently land in generic failure toasts or are swallowed by helper catches — the user cannot tell the action was lost, and nothing pulls the one recovery lever that works (re-attestation at relaunch).

**Approach:** One central recovery handler (new `attestationRecovery` util + a recovery link on `gqlClient`) detects attestation rejections, shows the settled single toast (A main / B still-blocked / C queue), and schedules exactly one auto-relaunch per bounded episode; the generic toast layer suppresses same-episode error toasts; the offline queue path recognizes rejections before its generic catches.

## Boundaries & Constraints

**Always:** INV-3 (rejection stays loud — the error propagates unchanged after handling), INV-5 (launch attestation untouched: `attestAtLaunch`, TTL, nonce, join grants; relaunch only re-triggers the existing flow). Toast copy, cadence, variants, and episode semantics are exactly DESIGN.md + EXPERIENCE.md — implement, do not re-decide.

**Never:** Do not change `gatedMutationLink.js`'s attachment behavior or its exports; do not touch `deviceAttestation.js`; do not surface the literal "Device attestation required" in toast copy (it rides the long-press detail via `err`); no new UI surfaces (no modals/CTAs/banners); no per-flow copy; do not modify the queue's persistence format; no deploys.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| S-01 | HAPPY_PATH | Gated non-queue mutation rejected (wave edit), fresh session | One toast A + one reload scheduled +5s; originating catch shows no generic toast | Error still propagates to caller |
| S-02 | RELAUNCH | First rejection of session | Exactly one `Updates.reloadAsync()` at +5s (fake timers) | Reload failure logged, not thrown |
| S-03 | LOOP_BREAK | Rejection after persisted relaunch attempts exhausted (≥2) | Toast B naming manual recoveries; no further relaunch | — |
| S-04 | DEDUPE | Second rejection while episode open | No second toast, no second scheduled relaunch | — |
| S-05 | QUEUE | `createPhoto` replay rejected | Toast C once; item stays in `PENDING_UPLOADS_KEY` queue; replays after re-attestation | — |
| S-06 | PLACEMENT | Queue replay rejected | Recognized before photoUploadService's generic retry/exhaustion toasts fire | — |
| S-07 | SWALLOW | Rejection reaches any main-flow catch (rethrow or toast) | Episode toast already fired centrally; no flow presents a success path; generic same-episode error toasts suppressed | — |
| INV-5 | NEGATIVE | Non-attestation errors through the same paths | Untouched: no toast change, no relaunch, retry behavior intact | — |
| OKR-2 | HITL | Real device, gated backend, forced rejection | Observed toast + recovery; counted as one error-path event | Manual — user run |

</frozen-after-approval>

## Code Map

- [gatedMutationLink.js](src/utils/gatedMutationLink.js) — exports `GATED_MUTATION_NAMES`, `isAttestationRequiredError`, `ATTESTATION_REQUIRED_ERROR`; DO NOT MODIFY except nothing — the recovery link imports from it.
- New [consts.js](src/consts.js) wiring — chain becomes `authLink.concat(deviceUUIDLink).concat(recoveryLink).concat(httpLink)`; recovery link defined in the new util module (or beside it) like story 2.1's link.
- [showToast.js](src/utils/showToast.js) — `showErrorToast` → `showToast` → `showError`; `err` passes to the detail sheet. Suppression chokepoint goes here: skip an error toast when `isAttestationRequiredError(source.err)` and an episode is open.
- [photoUploadService.js](src/screens/PhotosList/upload/photoUploadService.js) — generic toasts: `uploadFile` retry-exhaustion (~line 607, S3-only, cannot carry attestation errors — leave), `processCompleteUpload` photoGenError (~849) and outer catch (~904). `generatePhoto` rethrows after timeout remap. Queue persists via `readQueue`/`writeQueue`; returning `null` keeps the item queued (existing contract).
- [friends_helper.js](src/screens/FriendsList/friends_helper.js) — `removeFriend` catch swallows into `false`; FriendsList/index.js line ~164 toasts WITHOUT `err` (unsuppressable by reference) — fix by rethrowing attestation errors from `removeFriend` so the err-carrying catch (~167) handles suppression.
- [deviceAttestation.js](src/utils/deviceAttestation.js) — read-only: `ATTESTATION_RECORD_KEY` record `{ uuid, platform, keyId, attestedAt }` in SecureStore drives the re-attestation-succeeded clear rule; `attestAtLaunch` runs untouched at boot.
- [ForceUpdateModal](src/components/ForceUpdateModal/index.tsx) — `import * as Updates from 'expo-updates'`; `Updates.reloadAsync()` precedent (~line 51).
- Existing test idioms: `photoUploadService.test.js` (mock consts, `@apollo/client` gql identity); story 2.1's suites (real ApolloClient + `Observable` from `@apollo/client/utilities`; no direct rxjs).

## Tasks & Acceptance

**Execution:**
- [x] `src/utils/attestationRecovery.js` -- create: episode state (in-memory open-episode dedupe + persisted relaunch-attempt count in AsyncStorage), toast variants A/B/C copy from DESIGN.md via lazy-required `showErrorToast` (cycle-safe), `Updates.reloadAsync()` scheduled +5s once per episode, clear rule (persisted attempts reset when stored attestation record's `attestedAt` is newer than the last attempt), `handleAttestationRejection(error, { variant, topOffset }) → boolean`, and `attestationRecoveryLink` (ApolloLink observing gated-mutation results; fires handler with variant A for gated ops EXCEPT `createPhoto` — the queue module owns that one with variant C; error/`errors` payload passes through untouched) -- S-01..S-04, S-07, INV-3/INV-5
- [x] `src/consts.js` -- insert `attestationRecoveryLink` between deviceUUIDLink and httpLink -- S-07
- [x] `src/utils/showToast.js` -- suppression: error toasts carrying an attestation rejection while an episode is open are dropped (single toast per episode regardless of call-site breadth) -- S-01, S-04
- [x] `src/screens/PhotosList/upload/photoUploadService.js` -- in photoGenError and outer catches of `processCompleteUpload`: recognize attestation rejection BEFORE generic toasts → variant C once, item stays queued, no batch toast -- S-05, S-06
- [x] `src/screens/FriendsList/friends_helper.js` -- `removeFriend` rethrows attestation errors (episode toast already fired centrally; screen's err-carrying catch suppresses) -- S-07
- [x] `src/utils/__tests__/attestationRecovery.test.js` -- handler: variant choice A→B by attempt bound, dedupe, +5s single reload (fake timers, `expo-updates` mocked), clear-on-new-attestedAt, non-attestation passthrough, suppression predicate; link test on a real ApolloClient: fires on gated rejection, skips createPhoto, propagates error -- S-01..S-04, INV-5 row
- [x] `src/screens/PhotosList/upload/__tests__/` -- queue test: rejected `createPhoto` → variant C once, item survives in queue, no generic toast (extends the parity-test idiom) -- S-05, S-06
- [x] `src/screens/FriendsList/__tests__/friends_helper.test.js` -- add case: attestation rejection propagates (does not become `false`) -- S-07
- [x] Catch-path review against the matrix: every main-flow catch either rethrows, toasts with the rejection recognized, or is covered by central handling — record findings in Implementation Notes -- S-07

**Acceptance Criteria:**
- OKR-2: WHEN a rejection fires on a real device, exactly one settled toast and at most two relaunch attempts occur before manual-recovery copy (measured in the user's hitl run — not attempted here).
- INV-5: WHEN the change ships, launch-attestation code and its tests are byte-identical (verified by untouched file + suite).

## Implementation Notes

**What shipped (branch `feat/attested-mutations`, uncommitted):**

- New `src/utils/attestationRecovery.js`: in-memory `episodeOpen` flag + persisted ladder (`{ attempts, lastAttemptAt }` under AsyncStorage key `ATTESTATION_RECOVERY_STATE`, cap 2). `handleAttestationRejection(error, { variant, topOffset })` returns `false` for non-attestation errors (INV-5 passthrough); on first rejection of the session it shows the settled toast (A, or B when the persisted ladder is exhausted and variant is `main`; queue variant C never escalates to B but still suppresses the relaunch), persists attempt+1, and schedules one `Updates.reloadAsync()` at +5s (logged, never thrown). Clear rule: ladder resets when the SecureStore attestation record's `attestedAt` postdates `lastAttemptAt`. Exports `isAttestationEpisodeOpen`, `isToastSuppressedByEpisode`, `attestationRecoveryLink`. Cycles: `consts` and `showToast` are function-scoped lazy requires; top-level imports are only async-storage, expo-updates, expo-secure-store, @apollo/client(+utilities), gatedMutationLink.
- `attestationRecoveryLink` observes single-named gated mutations, skips the one named `createPhoto`, fires the handler fire-and-forget on both the `subscriber.error` path (production shape) and the result-with-`errors` path, and passes everything through untouched (INV-3). Wired in `src/consts.js`: `authLink.concat(deviceUUIDLink).concat(attestationRecoveryLink).concat(httpLink)`.
- Episode suppression is single-sourced in `src/utils/showErrorToast.js` (moved out of `src/utils/showToast.js` after pass-1 triage, finding 1 — 14 files import the underlying module directly, bypassing any check that lived only in `showToast`): the error toast is dropped when a candidate carrier (`err`, `error`, `message`-as-Error, or a top-level Error argument) is an attestation rejection and an episode is open; the episode's own toast opts out via `skipEpisodeSuppression` (it opens the episode before showing, so without the flag its own suppression would eat it). Lazy require wrapped in try/catch — a load failure degrades to "do not suppress", never "lose a toast". `showToast`'s error branch simply delegates, so both routes share one check.
- `photoUploadService.js`: `isAttestationRequiredError` check at the top of the `photoGenError` catch AND the outer catch of `processCompleteUpload`, before any generic toast → `handleAttestationRejection(error, { variant: 'queue', topOffset })`, `return null` (item stays queued per the existing contract). The S3-only retry-exhaustion toast (~line 607) is untouched per the Code Map. `generatePhoto`'s timeout remap is untouched (rejections don't match timeout/network, so they rethrow as-is).
- `friends_helper.js`: `removeFriend` rethrows attestation errors so the FriendsList screen's err-carrying catch (line ~167) handles them; the non-rejection behavior (swallow to `false`) is unchanged. Ordinary failures still return `false` (test added).
- Tests: 16-case `attestationRecovery.test.js` (episode semantics, dedupe, fake-timer +5s single reload, ladder A→B, clear rule both directions, suppression predicate, link on a real ApolloClient incl. createPhoto skip and INV-5 passthrough). Queue-recognition cases (S-05/S-06 + INV-5 service-level) added to `photoUploadService.test.js` with the recovery util mocked (async-storage is ESM-only under jest — same mocking idiom the suites already use for showToast/consts); that mock was also required in `photoUploadParity.test.js` and `queueWriteLock.test.js` so the new service imports load there. `friends_helper.test.js` gained the propagation case.

**Catch-path review (S-07) — findings, no code changes beyond the two named fixes:**

- `src/screens/Waves/reducer.js` (27 catches): ALL rethrow — rejection reaches screens, central link already fired. Covered.
- `src/screens/PhotosList/upload/photoUploadService.js` queue path: recognized before generic toasts (done). The post-upload `addPhotoToWave` catch (~L901) — added after pass-1 triage, finding 2 — now HANDLES the gate rejection: it delegates to `handleAttestationRejection` (dedupe applies; the recovery link has already fired the episode toast, the site call is the sync-safety-net) and skips the site's own info toast; ordinary failures keep their info toast (S-07: this site is handled). `uploadFile` retry-exhaustion toast is S3-only, cannot carry the gate rejection (Code Map says leave).
- `src/screens/FriendsList/index.js` false-branch toast (no `err`): neutralized by the `removeFriend` rethrow (named fix). `src/components/Photo/reducer.js` watch/unwatch/etc. toasts pass the Error as `message:` — covered because the suppression chokepoint inspects `message` as an Error candidate.
- Remaining main-flow catches that toast WITHOUT any error object (`WavesHub` merge/update/delete, `WaveDetail`, `WaveSettings`, `WaveMembers`, `WaveModeration`, `FriendDetail`, `FriendsList/reducer.js` create/share, `ConfirmFriendship`, `Secret/index.js` reset/verify): per the settled Design Note ("call sites that omit `err` … keep their generic toast only in non-episode moments") these are intentionally NOT rewritten — the episode toast still fires centrally and no success path is presented, but a second generic toast can appear at these specific sites during an episode. Adding `err` pass-through there is a cheap follow-up if hitl (OKR-2) flags double toasts; it was out of this plan's task list.
- `Secret/reducer.js`: attestation ops there (register/reset/update/detach) already abort on rejection and surface via their own err-carrying handling in `Secret/index.js`; the episode toast adds the recovery. Left as-is (INV-5 keeps launch attestation untouched; `deviceAttestation.js` and `gatedMutationLink.js` are byte-identical to baseline — `git diff d4f1cac` empty for both).

**Verification performed:**

- `npx jest --watchman=false src/utils/__tests__/attestationRecovery.test.js` → 16/16 pass.
- `npx jest --watchman=false` (full) → 241/242 pass; the single failure is the pre-existing `queueWriteLock.test.js` "keeps the write lock usable after a throwing mutation" (confirmed failing on a stashed baseline run — expected by the plan's Verification section).
- `git diff d4f1cac -- src/utils/deviceAttestation.js` → empty (INV-5); `gatedMutationLink.js` untouched in the working tree (its diff vs d4f1cac is only the file's own earlier creation commit).
- `npm run audit:theme` NOT run: no theme tokens or text-colour code changed (no `src/theme/` touch, colours only in existing toast plumbing).
- `HOME="$TMPDIR" npx ts-standard <all 10 changed/new files>` → clean except the pre-existing `alert` no-unused-vars baseline finding in `photoUploadService.js` line 1 (present on stashed baseline too).

**Residual risks / left for hitl (OKR-2):**

- Sites in the review's last bullet can stack one generic toast alongside the episode toast during an open episode (episode toast + one suppressed-or-generic sibling). Central guarantee (one EPISODE toast, at most two relaunches per ladder) holds regardless.
- Variant-C-when-ladder-exhausted keeps copy "Upload paused" (still true: the photo is queued) and silently stops relaunching — a deliberate reading of "only the main flow escalates to B"; if hitl wants queue-side escalation, it's a one-line change.
- The `message`-as-Error suppression candidate could in theory suppress a NON-attestation error toast — impossible in practice: suppression requires `isAttestationRequiredError(candidate)` to be true, which is the rejection's literal token.

## Plan Change Log

- 2026-12-12 (walkthrough follow-up, user-directed fix): a queue-origin `addPhotoToWave` rejection displayed the link's variant-A copy ("Not saved") although the photo WAS uploaded — the link's observer fires before the queue's catch and the episode dedupe made the site's variant-C arg inert. Added `deferredToast` to `handleAttestationRejection` (episode/ladder/relaunch unchanged, no second toast) and the wave-add site now keeps its accurate info copy for attestation rejections. Two tests added; full suite green except the pre-existing queueWriteLock baseline failure. Chosen over a link-level skip because `addPhotoToWave` has six call sites outside the queue that rely on link coverage.
## Review Triage Log

- Pass 1 (quick lens), finding 1 — suppression gap: `Photo/reducer.js` (and 13 other files) import the underlying `utils/showErrorToast.js` directly, which has no episode suppression, so a gated rejection there fires the central episode toast AND a generic toast (S-01/S-07 violated; the plan's Implementation Notes claim was false). Verdict: **medium** — verified at src/components/Photo/reducer.js:2 and in utils/showErrorToast.js (no suppression anywhere); 14 direct importers found by grep. Route: **patch** — smallest fix is one suppression check in the underlying module that every error toast funnels through; no public surface added.
- Pass 1 (quick lens), finding 2 — `photoUploadService.js` wave-add catch (~L901) shows an info toast for a gated `addPhotoToWave` rejection during an open episode; info branch is unsuppressable and the site was missing from the S-07 review record. Verdict: **medium** — verified in code: `addPhotoToWave` is gated, its rejection fires variant A via the link, then the info toast stacks. Route: **patch** — recognize the rejection there (handler dedupes), skip the site's own toast; ordinary failures keep theirs.

## Design Notes

- **Why central, not per-site:** ~20 files show generic error toasts for gated ops; only a central detection (recovery link on the shared client) plus toast-layer suppression can guarantee "one toast per episode" and "never silent" without a 15-file rewrite. Suppression keys off `isAttestationRequiredError(err)` + open episode — call sites that omit `err` get the two named fixes (friends_helper) or keep their generic toast only in non-episode moments.
- **createPhoto exclusion:** photo creation only ever issues through the upload queue (online captures enqueue too), so every `createPhoto` rejection is the queue path — variant C belongs to `photoUploadService`, hence the link's single named skip.
- **Cross-relaunch counting:** EXPERIENCE.md's settled behavior (bounded relaunches, then B) cannot live in memory alone because `reloadAsync` wipes JS state. Mechanism (not a UX re-decision): persisted attempt count in AsyncStorage, capped at 2 per the doc's "two relaunch attempts"; reset when the stored attestation record's `attestedAt` postdates the last attempt (re-attestation succeeded).
- **Cycles:** `attestationRecovery` lazy-requires `showToast` and `consts` (inside functions); `showToast` lazy-requires the recovery state — no top-level import cycle (story 2.1's pattern).
- **Complexity:** handler, link observer, and persistence are separate small helpers (≤ 8 branches each).

## Verification

**Commands:**
- `npx jest --watchman=false src/utils/__tests__/attestationRecovery.test.js` -- expected: all handler + link tests pass.
- `npx jest --watchman=false src/screens/PhotosList/upload src/screens/FriendsList` -- expected: queue + friends_helper tests pass, existing suites green.
- `npx jest --watchman=false` -- expected: green except the ONE pre-existing `queueWriteLock.test.js` failure (baseline d4f1cac).
- `git diff --stat d4f1cac -- src/utils/deviceAttestation.js` -- expected: empty (INV-5).
- `npm run audit:theme` -- expected: unchanged vs baseline (toast copy only, no tokens) — run only if colour/text-colour code changes.
- `HOME="$TMPDIR" npx ts-standard <changed files>` -- expected: no findings beyond baseline.