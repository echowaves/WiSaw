---
id: 3
type: story
title: "Auto waves guard themselves — and clone out"
parent: epic-multi-wave-capture
covers: [REQ-10, REQ-14, REQ-15, REQ-16, REQ-17, REQ-18, REQ-22, REQ-34, REQ-35]
invariants: [INV-8]
context: [../WiSaw.cdk/lambda-fns/controllers/waves/delete.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/mergeWaves.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/joinOpenWave.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/joinWaveByInvite.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/createWaveInvite.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/revokeWaveInvite.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/assignFacilitator.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/removeFacilitator.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/removeUserFromWave.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/addPhoto.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/listWaves.ts, src/screens/WavesHub/index.js, src/screens/WaveDetail/index.js, src/screens/WaveMembers/index.js, src/components/WaveCard/index.js, src/components/WavePhotoStrip/index.js, _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/arch-epic-multi-wave-capture.md, _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/contract.yaml, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/DESIGN.md, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-waves-list.html, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-wave-detail-frozen.html]
after: [1, 2]
refined: false
hitl: true
risk: medium
---

# Auto waves guard themselves — and clone out

## Description

Auto waves are the system's own: they follow the user's place and season, and no user action — not even the owner's — may touch them, except one: clone. This story enforces that at every entry point for declared clients and gives owners the escape hatch: cloning an auto wave (frozen or not) produces a normal, shareable wave referencing the same photos. It also settles how waves look everywhere — one shared card pattern with one derived status — and narrows the role model to owner and participant.

- **Guards.** Every user action against an auto wave is rejected: edit, delete, merge (source or target), join, invite create/revoke, facilitator assign/remove, member removal, single-wave add. Frozen non-auto waves additionally reject joins, invites, and member edits.
- **Clone.** Owner-only; works on frozen sources; membership snapshotted at clone time; inherits geo settings; result is a standard shareable wave whose photos seal with the source while the clone stays curatable.
- **Visibility.** The management screen shows every wave regardless of status; every wave list renders cards with a horizontal scrollable photo strip and one derived status — a class marker plus exactly one lifecycle state.
- **Roles.** The new app implements exactly two roles — owner and participant; facilitator powers cease for declared clients.

## Requirements

- **REQ-14 — Auto-wave action rejection:** WHEN a declared client performs any user-initiated action on an auto wave — wave edit, deletion, merge as target or source, join, invite create or revoke, facilitator assign or remove, member removal — the system shall reject it, owner included; cloning shall be the sole exception.
- **REQ-14 — Single-wave add rejection:** WHEN a declared client calls the single-wave add interface, the system shall reject it; the multi-wave add interface shall be the only attach path.
- **REQ-18 — Frozen-wave membership guard (AD-16):** WHEN a declared client targets a frozen non-auto wave, the system shall reject joins, invite create or revoke, and member removal.
- **REQ-15 — Clone:** WHEN the owner of a wave clones it, the system shall create a new non-auto wave owned by the caller, referencing the same photos with membership snapshotted at clone time, inheriting the source's location, radius, grouping level, and anchors, closed to new members, and named "<source> (clone)".
- **REQ-15 — Clone of a frozen source:** The system shall allow cloning a frozen wave; the clone shall be unfrozen and shall follow standard wave rules, including shareability.
- **REQ-16 — Clone seal consequence:** WHEN a clone's source auto wave freezes, the system shall apply the photo seal to the clone's referenced photos while keeping the clone curatable — photos may still be added to and removed from the clone and other unfrozen waves.
- **REQ-17 — Fixed ownership:** The system shall never transfer ownership of an auto wave.
- **REQ-22 — Two-role model:** The system shall support exactly two wave roles, owner and participant; the app shall not surface facilitator assignment or removal for declared clients.
- **REQ-34 — Management visibility:** The waves management screen shall show all waves regardless of status — auto and non-auto, frozen and unfrozen.
- **REQ-35 — Shared list pattern:** Wave lists shall render waves as cards with a horizontal scrollable photo strip and one shared derived status display — a class marker plus exactly one lifecycle state.
- **REQ-10 — Derived status display:** The app shall derive each wave's status display from server fields — a class marker (auto vs non-auto) plus exactly one of frozen, pinned, unpinned, frozen taking precedence.

## Invariants & Boundaries

- Binding invariants: `INV-8` — role ceiling (owner + participant only; an auto wave has only its owner).
- Must not change: old clients' join, invite, and member rules; the database role ladder values (facilitator persists until the post-rollout remap); the waves detail screen's structure (conceptually unchanged — user ruling 2027-01-01); old clients' merge and delete behavior.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| [REQ-14 guards] | Declared client attempts edit, delete, merge as target, merge as source, join, invite create, invite revoke, facilitator assign, facilitator remove, member removal, and single-wave add on an auto wave — actor is the owner | Each action rejected with a reason | Negative automated test per controller |
| [REQ-18 guards] | Declared client attempts join, invite create/revoke, member removal on a frozen non-auto wave | Each rejected | Negative automated test |
| [REQ-15 clone] | Owner clones an unfrozen auto wave | New non-auto wave owned by the caller; same Photo rows; membership snapshot; inherited geo; closed; named "<source> (clone)"; shareable | Automated test + live check of the card-menu item |
| [REQ-15 frozen source] | Owner clones a frozen auto wave | Clone allowed; clone unfrozen and curatable | Automated test |
| [REQ-16] | Freeze a clone's source auto wave | Clone's photos sealed everywhere; clone itself stays curatable (add/remove photos allowed) | Cross-story live check (requires story 2's seal enforcement) |
| [REQ-17] | Attempt any ownership transfer of an auto wave | No path exists; ownership fixed | Review + negative test |
| [REQ-22] | Open the members surface; attempt facilitator assignment (declared) | Only owner and participant shown; facilitator assignment not surfaced | Live UI check |
| [REQ-34 / REQ-35 / REQ-10] | Open the management list | Every wave shown regardless of status; cards with horizontal photo strip; class marker plus exactly one lifecycle chip (frozen > pinned > unpinned); sorted by last activity | Live UI check against mockup key-waves-list |
| Detail screen unchanged | Open the waves detail screen | Structure matches the shipped screen (capture-footer picker and owner unfreeze control aside, per stories 1-2) | Live review against the user ruling |

Verify: On a human-deployed staging backend with a declared dev build: attempt every user action on an auto wave and observe each rejected; clone the auto wave and observe a normal shareable wave with the same photos; open the management list and observe every wave with its class marker and exactly one lifecycle chip.

## References

- parent — _bmad-output/epic-multi-wave-capture/epic-multi-wave-capture.md, Requirements / Invariants / Done when
- architecture — _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/arch-epic-multi-wave-capture.md (AD-2, AD-12, AD-13, AD-15, AD-16 guard side; clone mechanics)
- architecture — _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/contract.yaml (newMutations cloneWave, changedMutations guard set, changedQueries listWaves)
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/DESIGN.md#components
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md#information-architecture
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md#component-patterns
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-waves-list.html
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-wave-detail-frozen.html

## Notes

- Decision: 2027-01-01 — this story's guards consume the update lane owned by story 2 (split approved); hence `after = [1, 2]`.
- Note: clone has no dedicated mockup — Sally's close recorded it as a single card-menu item specified in DESIGN.md#components (polish deferred).
- HITL steps: a person deploys the branch to staging for verification.
- Risk medium — a missed guard means a user-action path onto a system-owned wave.