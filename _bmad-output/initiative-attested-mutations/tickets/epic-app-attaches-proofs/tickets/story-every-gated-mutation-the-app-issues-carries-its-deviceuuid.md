---
id: 1
type: story
title: "Every gated mutation the app issues carries its deviceUUID"
parent: epic-app-attaches-proofs
covers: [E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-04, E02-REQ-05, E02-REQ-06]
okrs: [OKR-3]
invariants: [INV-3, INV-4]
after: []
refined: true
hitl: true
risk: medium
context:
  - src/consts.js
  - src/utils/deviceAttestation.js
  - src/screens/FriendsList/friends_helper.js
  - src/screens/PhotosList/upload/photoUploadService.js
---

# Every gated mutation the app issues carries its deviceUUID

## Description

The app's GraphQL client attaches the stored per-device `deviceUUID` to every gated mutation automatically — one central link, not ~30 call sites — so a legitimate attested device passes the backend gate on every action without the user noticing anything. The offline photo upload queue rides the same client and gets parity for free; `deleteFriendship` gains the acting `uuid` its backend contract now requires.

## Requirements

- **E02-REQ-01 (OKR-3) — Central attachment:** WHEN the app issues a gated mutation, THEN the GraphQL client shall attach the stored deviceUUID to the mutation variables without user interaction.
- **E02-REQ-02 — Gated-set alignment:** The attachment shall apply only to the 30 gated mutation names — AppSync rejects unknown arguments, so attaching to an exempt mutation would break it.
- **E02-REQ-03 — Queue parity:** WHEN an offline-queued photo upload replays, THEN it shall carry the same deviceUUID attachment as an online mutation.
- **E02-REQ-04 — deleteFriendship uuid:** WHEN the app deletes a friendship, THEN it shall send the acting uuid alongside the friendshipUuid.
- **E02-REQ-05 — Loud failures:** IF a gated mutation is rejected with the attestation error, THEN the app shall propagate it as a distinguishable failure, never swallow it silently.
- **E02-REQ-06 — Graceful degrade:** IF no deviceUUID is stored, THEN the app shall issue the mutation unattached without crashing or silently dropping the action.

## Invariants & Boundaries

- Binding invariants: `INV-3` (rejection is a distinguishable error — the app keys off `Device attestation required`), `INV-4` (no user interaction for attachment).
- Must not change: the launch attestation flow in `deviceAttestation.js` (its record stays a skip-check, not a proof); query operations (queries are not gated — the link must touch mutations only); the six exempt mutation call sites in a way that adds `deviceUUID` (AppSync would reject the unknown argument).
- The gated name list is the backend schema's 30 gated mutations (see References); keep it as one named constant with a pointer comment to the backend schema, so a future backend gate change has exactly one app-side place to update.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| [E02-REQ-01] | A gated mutation issued through `gqlClient` with a stored deviceUUID (jest, mocked terminal link) | The operation's variables carry `deviceUUID` equal to the stored value; no user-facing prompt occurs | Automated test on the link |
| [E02-REQ-02] | An exempt mutation (e.g. `registerSecret`, `revokeDeviceAttestation`) and a query issued through the client | Variables are untouched — no `deviceUUID` added | Automated test (negative) |
| [E02-REQ-03] | An offline-queued photo upload replayed through the upload service | The replayed `createPhoto` mutation carries `deviceUUID` via the same link | Automated test through the queue path |
| [E02-REQ-04] | `deleteFriendship` called from `friends_helper` | The mutation sends `friendshipUuid` and the acting `uuid` | Automated test |
| [E02-REQ-05] | Server responds `Device attestation required` to a gated mutation | The caller receives a distinguishable rejection (not a silent success-path swallow); no crash | Automated test + code inspection of catch paths on main flows |
| [E02-REQ-06] | No stored deviceUUID (fresh install / SecureStore failure) | The mutation is issued unattached; the server's distinguishable rejection propagates; no crash | Automated test |
| [E02-REQ-01/03] | Real device, backend gate deployed, app run end-to-end | A gated mutation (photo post or wave edit) succeeds against the gated backend | Manual/hitl run — user-owned deploys |

Verify: `npx jest --watchman=false` covers rows 1–6; the hitl row is the user's real-device run after they deploy the backend gate by hand.

## References

- parent — _bmad-output/initiative-attested-mutations/tickets/epic-app-attaches-proofs/epic-app-attaches-proofs.md, section Requirements
- architecture — _bmad-output/initiative-attested-mutations/tickets/epic-attestation-gate/design-per-mutation-proof-mechanism.md (Option B wire format: `deviceUUID` argument, `Device attestation required` error)
- source — ../WiSaw.cdk/graphql/schema.graphql (the 30 gated mutation names; the six exempt carry no `deviceUUID` argument)
- source — src/consts.js (`gqlClient`, `authLink`/`httpLink` chain — the attachment point; a custom ApolloLink rewriting `operation.variables` is the shape — `setContext` cannot modify variables)
- source — src/utils/deviceAttestation.js (`getStoredDeviceUUID` — read-only export; the launch flow must stay untouched)
- source — src/screens/FriendsList/friends_helper.js (`deleteFriendship` mutation call — add the acting uuid)
- source — src/screens/PhotosList/upload/photoUploadService.js (offline queue replays through `gqlClient` — parity via the link)

## Notes

- Decision 2026-12-12: one chunky story — splitting link-attachment from queue-parity would be horizontal (the queue rides the same client by construction); the real-device acceptance is the hitl step, not a separate go-live story.
- The acting `uuid` for `deleteFriendship` is the identity uuid the rest of the app already reads (see how sibling screens obtain it) — NOT the deviceUUID; the two are different identifiers.
