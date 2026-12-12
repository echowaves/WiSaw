---
title: 'Walkthrough: device attestation at launch'
target: 'WiSaw 17c2e3c5 + WiSaw.cdk b4abcfd on feat/device-bound-capture (local, unpushed)'
created: '2026-12-06'
review_status: complete
---

# Walkthrough: device attestation at launch

## Block 1 — Intent  `[done — accepted 2026-12-06]`

The device-bound capture gate (Option A: a device-held HMAC secret wired into `createPhoto`)
shipped on `feat/device-bound-capture` but is the wrong intermediate stage for prod launch.
The user wants it fully rolled back and replaced by platform device attestation — Apple App
Attest on iOS, Google Play Integrity on Android — performed at app launch.

Approach, in two stages: **A** revert every capture-gate file in both repos to its `main`
shape and delete the `DeviceSecrets`/`CaptureNonces` migrations (plus an idempotent
`DROP TABLE IF EXISTS` for dev databases); **B** add an additive attestation feature —
the app attests silently once at launch, the server gains two new GraphQL mutations and
fresh tables — with no existing API parameter changed. Binding existing mutations to
attestation is a separate, later epic.

User decisions (2026-12-05): failure UX silent + background retry; server surface GraphQL;
DeviceCheck deferred; Apple/Google console prerequisites ready (user-owned setup).

*Source: the plan's frozen intent block — [plan-device-attestation-at-launch.md](../plan-device-attestation-at-launch.md).*

## Block 2 — Broad strokes  `[done — accepted 2026-12-06]`

The change is one committed unit per repo. The five places a reader should open first:

1. [app/_layout.tsx](../../../app/_layout.tsx) — startup hook that fires attestation after the uuid hydrates (fire-and-forget).
2. [src/utils/deviceAttestation.js](../../../src/utils/deviceAttestation.js) — the whole app-side flow: skip-if-recorded, platform branches, silent failure.
3. [recordDeviceAttestation.ts](../../../../WiSaw.cdk/lambda-fns/controllers/attestation/recordDeviceAttestation.ts) — server redemption: atomic nonce consume → platform verify → record upsert.
4. [schema.graphql](../../../../WiSaw.cdk/graphql/schema.graphql) — the two additive mutations; nothing else changed there.
5. The three new migrations in [migrations/](../../../../WiSaw.cdk/migrations) — one drop (rollback), two creates (attestation tables).

## Block 3 — Slice A: the rollback  `[done — accepted 2026-12-06]`

## Block 4 — Slice B: app-side attestation  `[done — accepted 2026-12-06]`

## Block 5 — Slice C: server challenge & verification  `[done — accepted 2026-12-06]`

## Block 6 — Slice D: the review patch pass  `[done — accepted 2026-12-06]`

## Block 7 — Periphery  `[done — accepted 2026-12-06]`
