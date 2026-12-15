# Walkthrough: feat/attested-mutations (both repos)

Target: `feat/attested-mutations` in **WiSaw** (`efb9c01d..679d5002`, 11 commits — 2 feat + 9 docs) and **WiSaw.cdk** (`main..feat/attested-mutations`: `b17d5e1`, `abaa8e1`).

Session focus requested by the user: confirm the backend gate is *properly implemented* — resolvers and functions, not just schema — and walk the whole branch.

## Block 1 — Intent [x] done

Verbatim from the initiative ticket ([initiative-attested-mutations.md](../initiative-attested-mutations/initiative-attested-mutations.md), Description):

> The app currently attests the device once per launch and stores the result in `DeviceAttestations`, but no state-changing GraphQL mutation checks that record — a stolen API key or a tampered fork can post, delete, comment, join, and register as any identity. This initiative binds every state-mutating backend call to the device's current attestation so that only calls originating from a legitimate, attested mobile device can modify backend state.

Source: initiative ticket + the accepted design record (Option B: every gated mutation carries `deviceUUID`; backend verifies a live `DeviceAttestations` row binding `(uuid, hash(deviceUUID))`; rejection message "Device attestation required").

## Block 2 — Broad strokes [x] done

Five entry points, in the order a reader should open them:

1. **Backend gate helper** — [../WiSaw.cdk/lambda-fns/controllers/attestation/_gate.ts](../WiSaw.cdk/lambda-fns/controllers/attestation/_gate.ts): the exemption set, the error string, and `assertMutationAttested` (validate → hash → live-row SELECT → same error on every failure).
2. **Backend dispatcher** — [../WiSaw.cdk/lambda-fns/index.ts](../WiSaw.cdk/lambda-fns/index.ts) (~line 413): the one enforcement point — every gated mutation passes `assertMutationAttested(event.arguments?.uuid, event.arguments?.deviceUUID)` before its resolver runs.
3. **Backend schema** — [../WiSaw.cdk/graphql/schema.graphql](../WiSaw.cdk/graphql/schema.graphql): the gate comment over `type Mutation`, `deviceUUID` added to the 30 gated mutations, `deleteFriendship` gains `uuid: String!` (bug fix).
4. **App proof link** — [src/utils/gatedMutationLink.js](../../src/utils/gatedMutationLink.js): the 30-name allowlist and the ApolloLink that rewrites gated operation documents + variables to bind `deviceUUID: $deviceUUID`.
5. **App rejection UX** — [src/utils/attestationRecovery.js](../../src/utils/attestationRecovery.js): the episode handler (one toast + one bounded auto-relaunch) and its recovery link; wired in [src/consts.js](../../src/consts.js).

## Block 3 — Backend: the gate is a real implementation, not a schema change [x] done

Mechanism: the 30 gated resolvers are **deliberately untouched** — enforcing at the resolver layer would mean 30 copies of the check. Instead the dispatcher (`exports.main` in `lambda-fns/index.ts`) runs the guard for every mutation whose field is in `mutationHandlers` and not in `UNGATED_MUTATIONS`, before calling `handler.resolver`. The proof rides `event.arguments`; resolver signatures and payloads are unchanged (INV-5). This is a recorded, reviewer-accepted deviation from the design record's "invoked by every gated resolver" wording (WiSaw `823a94e6`; backend plan line 56).

What was verified for this walkthrough:

- `assertMutationAttested` shape-fails before any SQL (missing/empty/malformed `uuid` or `deviceUUID` → the same distinguishable error, no half-probe oracle); uuid lowercased, deviceUUID hashed with the app-side `_hash`; `psql.connect()`/`clean()` paired on both accept and reject paths.
- Exemption set is exactly the six decided names; `isMutationGated` is denylist-based over the handler map, so a future gated mutation is caught by the handler-set-vs-schema pin.
- `deleteFriendship` bug fix is real resolver work: `delete.ts` now takes and validates `uuid` (asserted before any DB touch), and the dispatcher forwards `args.uuid` via `getArgs`.
- Suite run on this checkout just now: `tests/mutation-attestation-gate.js` — **14 passing**, including pins that a dropped `await`, a dropped mutation-only condition, a schema/handler drift, or a missing gate would all fail the suite (mutation-verified in `abaa8e1`).
- Known limitation, recorded not hidden: dispatcher *integration* is pinned by source-text assertions, not by importing the lambda (the repo's ts-node setup can't import `lambda-fns/index.ts` — pre-existing); the gate decision logic itself is unit-tested against a mocked `psql`.

## Block 4 — App: proof attachment (story 2.1, `e9155f44`) [x] done

Mechanism: one central link rewrites gated mutations so the server actually sees the argument — AppSync binds only declared+bound variables, so the link injects `$deviceUUID: String` and `deviceUUID: $deviceUUID` into the operation document and sets the variable. Allowlist of exactly the 30 gated names; exempt mutations, queries, and anonymous ops pass through byte-identical; missing stored deviceUUID degrades to an unattached request (server rejects distinguishably). `deleteFriendship` gained the acting identity `uuid` from the `STATE.uuid` atom. Reviewed twice during build (a real wire-gap was caught and fixed in review loop 1); 219+ jest passing at its commit.

## Block 5 — App: rejection UX (story 3.1, `722c8e82`) [x] done

Mechanism: `attestationRecovery.js` owns the episode — one settled toast (A "Not saved" / B "Still not verified" / C "Upload paused", copy frozen in DESIGN.md) plus one `Updates.reloadAsync()` 5s later, bounded by a persisted 2-attempt relaunch ladder that resets when re-attestation postdates the last attempt. A recovery link fires it for every gated rejection (createPhoto delegated to the upload queue, which keeps the item queued under variant C); error-toast suppression in `showErrorToast.js` keeps the episode toast the only one — including the 14 sites importing that module directly. Reviewed once (two real gaps found and patched: direct-import bypass, wave-add info toast). OKR-2 hitl row and the real-device runs remain user-owned.

## Block 6 — Periphery [in progress]

- Rollout plan: [plan-gated-backend-rollout.md](../epic-rejection-ux-rollout/plan-gated-backend-rollout.md is inside the initiative folder — see Block note) — one-release-window deploy order corrected by review against the pre-gate schema facts; recovery paths; verification checklist. (Full path: `../initiative-attested-mutations/tickets/epic-rejection-ux-rollout/plan-gated-backend-rollout.md`.)
- Tickets/plans/memlogs for all three epics (`_bmad-output/initiative-attested-mutations/`), backend plan + deferred-work note in WiSaw.cdk `_bmad-output/`.
- No native changes in either repo; app ships via OTA (`expo-updates`), backend via `cdk deploy` — both user-owned.
