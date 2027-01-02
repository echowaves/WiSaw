---
id: 2
type: story
title: "Frozen photos are forever"
parent: epic-multi-wave-capture
covers: [REQ-14, REQ-18, REQ-19, REQ-20, REQ-23, REQ-24, REQ-25, REQ-33]
invariants: [INV-4, INV-5]
context: [../WiSaw.cdk/lambda-fns/controllers/photos/delete.ts, ../WiSaw.cdk/lambda-fns/controllers/comments/create.ts, ../WiSaw.cdk/lambda-fns/controllers/comments/delete.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/removePhoto.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/update.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/_isPhotoInFrozenWave.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/_isPhotoInFrozenWaveForUser.ts, ../WiSaw.cdk/lambda-fns/controllers/waves/_isWaveFrozen.ts, src/components/Photo/index.js, src/components/PhotoActionButtons/index.js, src/screens/WaveDetail/index.js, _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/arch-epic-multi-wave-capture.md, _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/contract.yaml, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/DESIGN.md, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-photo-actions.html, _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-wave-detail-frozen.html]
after: [1]
refined: false
hitl: true
risk: medium
---

# Frozen photos are forever

## Description

A frozen wave is WiSaw's permanent record: nothing in it may change anymore. This story makes that guarantee record-level and absolute for new clients — a photo in any frozen wave can no longer be deleted or commented on by anyone, from any screen, the wave's own owner included — while the photo stays publicly visible and stays curatable in unfrozen waves. A non-auto wave's owner can rescue a frozen wave by unfreezing: members remove what they want, then the owner re-freezes.

- **Seal.** One unified freeze predicate binds photo deletion, comment posting, comment deletion, and wave removal for declared clients; legacy owner and facilitator exemptions survive for old clients.
- **Rescue.** Unfreeze, members remove, re-freeze; an auto wave can never be unfrozen or edited.
- **Distinct operations.** Delete (record-level, creator-only for declared clients) versus remove (membership-level), each with its own label and confirm.
- **Curation survives.** Sealed photos can still be added to and removed from unfrozen waves; a sealed photo removed from a frozen wave stays sealed while it belongs to any other frozen wave.

## Requirements

- **REQ-18 — Absolute freeze:** The system shall treat a frozen wave as immutable for all actions by all users, owner included.
- **REQ-18 — Seal predicate:** WHEN a photo belongs to any wave frozen under the unified predicate — manual freeze, or an auto wave past its date window or one month past unpinning — THEN the system shall treat the photo as sealed for declared clients.
- **REQ-18 — Sealed delete gate:** WHEN a declared client deletes a photo belonging to any frozen wave, the system shall reject the deletion, from any screen, owner exemption included.
- **REQ-18 — Sealed comment gates:** WHEN a declared client posts a comment on, or deletes a comment from, a photo belonging to any frozen wave, the system shall reject the action, owner and facilitator exemptions included.
- **REQ-14 — Auto-wave edit rejection:** WHEN a declared client edits an auto wave, the system shall reject the edit.
- **REQ-19 — Unfreeze rescue:** WHEN the owner of a frozen non-auto wave unfreezes it, the system shall allow any member of that wave to remove photos from the wave and make wave changes until the owner re-freezes.
- **REQ-19 — Auto never unfrozen:** The system shall never allow unfreezing an auto wave.
- **REQ-19 — Sealed after rescue:** WHEN a photo is removed from a wave during the rescue window, the system shall keep it sealed while it belongs to any other frozen wave.
- **REQ-20 — Geo toggle owner-only:** Only a wave's owner shall enable or disable the wave's geo bounds.
- **REQ-20 — Frozen field-edit window (AD-16):** WHEN a declared client edits fields of a frozen non-auto wave, the system shall accept only the unfreeze transition; the system shall reject field edits — the geo toggle included — until the rescue window opens, and shall reject them again once the owner re-freezes.
- **REQ-23 — Delete vs remove:** The system shall provide deleting a photo (record-level) and removing a photo from a wave (membership-level) as distinct operations; the app shall present each with a distinct label and its own confirm.
- **REQ-23 — Creator-only delete:** WHEN a declared client deletes a photo, the system shall require the acting user to be the photo's creator.
- **REQ-23 — Count fix, all clients:** WHEN a photo is deleted, the system shall update the photo count across every membership of that photo, for all clients.
- **REQ-24 — Curation survives:** The system shall allow sealed photos to be added to, and removed from, non-frozen waves.
- **REQ-25 — No in-app sealed deletion:** The system shall provide no in-application path to delete a photo that belongs to any frozen wave; such deletion shall occur only through direct database manipulation by an administrator outside the system.
- **REQ-33 — Activity on comment and removal:** WHEN a comment is added or removed, or a photo is removed from a wave, the system shall bump that wave's last-activity timestamp.
- **REQ-18 — Frozen marker with reason (UX rule):** The app shall pair every frozen photo marker with the wave it belongs to — "Frozen — belongs to <wave>" — wherever the photo is immutable.
- **REQ-36 — Old clients preserved:** A client that does not declare the new version shall keep today's frozen behavior, owner delete and comment exemptions included.

## Invariants & Boundaries

- Binding invariants: `INV-4` — seal (record-level immutability); `INV-5` — public corpus (a seal never hides: the global feed stays public).
- Must not change: old clients' exemptions until declared; photo visibility anywhere; curation in unfrozen waves; friend P2P connection mechanics.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| [REQ-18 sealed delete] | Declared client deletes a photo in a frozen wave — actor is a member, the wave owner, or the photo creator | Rejection from the feed, the wave detail screen, and the photo detail view | Negative automated test at the delete seam + live check |
| [REQ-18 sealed comments] | Declared client posts a comment on, or deletes a comment from, a sealed photo | Both rejected, owner and facilitator exemptions included | Negative automated test |
| [REQ-24 / INV-5] | Sealed photo shown in the global feed and in an unfrozen wave | Photo publicly visible; add to and remove from unfrozen waves allowed | Automated test + live check |
| [REQ-19 rescue loop] | Owner unfreezes; a member removes a photo; owner re-freezes | Member actions allowed during the window; seal returns everywhere the photo still belongs to a frozen wave | Live app check (mockup states: frozen-owner, frozen-participant, unfrozen) |
| [REQ-14 / REQ-19 auto] | Attempt to unfreeze or edit an auto wave (declared) | Both rejected | Negative automated test |
| [REQ-20] | Non-owner toggles geo bounds; field edit on a frozen non-auto wave; edit during rescue window; edit after re-freeze | Non-owner rejected; frozen wave accepts only the unfreeze transition; window edits allowed; post-re-freeze edits rejected | Automated test at the update seam |
| [REQ-23 labels] | Open delete and remove on a photo | Distinct labels and distinct confirms; never conflated | Live UI check against mockup key-photo-actions |
| [REQ-23 creator-only] | Declared client who is not the creator deletes a photo | Rejection | Negative automated test |
| [REQ-23 count fix] | Delete a photo belonging to multiple waves (store-version build) | Photo count decrements across every membership | Automated test |
| [REQ-25] | Search every in-app surface for a path to delete a sealed photo | No such path exists | Live review + automated check |
| [REQ-33] | Add a comment, delete a comment, remove a photo from a wave | Last-activity timestamp bumps each time | Automated backend test |
| [REQ-36 old clients] | Store-version build against the deployed backend | Owner delete and comment exemptions behave exactly as today | Manual smoke (human-deployed staging) |

Verify: On a human-deployed staging backend with a declared dev build: freeze one of a photo's waves, then observe deletion and comment attempts rejected from every view with the frozen marker and reason shown; unfreeze the wave, remove the photo from it, re-freeze, and observe the seal return; a store-version build keeps today's behavior.

## References

- parent — _bmad-output/epic-multi-wave-capture/epic-multi-wave-capture.md, Requirements / Invariants / Done when
- architecture — _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/arch-epic-multi-wave-capture.md (AD-3, AD-4, AD-14, AD-16; seal enforcement + unfreeze rescue)
- architecture — _bmad-output/epic-multi-wave-capture/arch-epic-multi-wave-capture/contract.yaml (rules.sealPredicate, changedMutations deletePhoto/createComment/deleteComment/removePhotoFromWave/updateWave)
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/DESIGN.md#components
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md#component-patterns
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md#key-flows
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/EXPERIENCE.md#state-patterns
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-photo-actions.html
- design — _bmad-output/epic-multi-wave-capture/ux-epic-multi-wave-capture/mockups/key-wave-detail-frozen.html

## Notes

- Decision: 2027-01-01 — the update lane (auto-wave edit rejection, frozen field-edit window, geo-toggle owner-only) is owned by this story (split approved).
- Decision: 2027-01-01 — the photo-count fix applies to ALL clients (AD-14, user-confirmed): a disclosed correctness fix, not version-gated.
- HITL steps: a person deploys the branch to staging for verification.
- Risk medium — the seal binds every client-visible mutation on the photo record; wrong behavior means either a broken record or a bypassable one.