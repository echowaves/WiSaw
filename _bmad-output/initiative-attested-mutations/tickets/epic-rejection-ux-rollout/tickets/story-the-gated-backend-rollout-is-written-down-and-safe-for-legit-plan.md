---
title: 'The gated-backend rollout is written down and safe for legitimate devices'
type: chore
ticket: 2
created: '2026-12-12'
status: built
baseline_revision: 722c8e82
route: oneshot
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - ../WiSaw.cdk/_bmad-output/incident-2026-12-11-launch-attestation-prod-outage.md
  - _bmad-output/initiative-attested-mutations/tickets/epic-attestation-gate/design-per-mutation-proof-mechanism.md
  - _bmad-output/initiative-attested-mutations/tickets/epic-app-attaches-proofs/epic-app-attaches-proofs.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E03-REQ-02, E03-REQ-04 / INV-5

**Problem:** The backend gate hard-fails every proofless mutation, so deploying it before the proof-carrying app ships would strand every current client — the order, the stale-client window, and the pre-attestation-identity recovery exist only as scattered incident-record facts, with nothing written for the user who performs the manual releases.

**Approach:** One rollout-plan document (`plan-gated-backend-rollout.md` beside the epic) stating the deploy order, the stale-client behavior before/after gate deploy, the inert-until-both-shipped note, both stranded-recovery paths plus the forgotten-secret residual, and an explicit no-semantics-change assertion — evidence-based, no code, no deploys.

## Boundaries & Constraints

**Always:** the plan answers every story check S-01..S-05 of story 3.2; recovery-path names match shipped code (Secret → "Re-verify Identity", commit c5b442e2; detach-and-re-attach); the deploy note mirrors the incident record.

**Never:** run or script any deploy (`eas build/update`, `publish:prod`, `cdk deploy` stay user-owned manual actions); change any code; re-test the backend gate or the app attachment (prior epics, done); restate semantics that INV-5 freezes.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| S-01 (E03-REQ-02) | ORDER | Plan read | Gate deploys only after the app release ships, with the hard-fail reason named | — |
| S-02 (E03-REQ-02) | WINDOW | Plan read | Old clients: normal behavior before gate deploy; distinguishable rejection after (story 3.1 toast) | — |
| S-03 (E03-REQ-02) | INERT | Plan read | Inert-until-both-shipped note present, per the incident record | — |
| S-04 (E03-REQ-04) | RECOVERY | Plan read | Re-verify Identity AND detach-and-re-attach named; forgotten-secret residual named | — |
| S-05 (INV-5) | FLOOR | Plan read | Explicit assertion: no attestation semantics change (TTL, nonce, grants, gate cases 1–4) | — |
| hitl | EXECUTE | User performs the rollout | Order followed; no stranding observed; OKR-2 inputs collected | Manual — user-owned |

</frozen-after-approval>

## Implementation Notes

Oneshot route: the deliverable is a single markdown document synthesized from already-shipped, already-committed evidence (the incident record, the accepted design record, story 2.1 and 3.1 commits) — no code, no tests, no subagent split needed. Structure it so the user can follow it top-to-bottom at deploy time: Preconditions → Deploy order → Stale-client window → Recovery paths → Verification checklist → Invariants floor. Cite commits/paths inline so each claim is checkable.

**Build-time facts that corrected the frozen intent (surfaced to the user at presentation):** the pre-gate schema (WiSaw.cdk `b17d5e1~1`, prod `main`) declares `deviceUUID` only on the 6 attestation/identity mutations — none of the 30 gated ones — and `b17d5e1` adds the 30 argument declarations in the SAME commit as the dispatcher guard, so the schema cannot deploy without the guard. Verified by reading `git show b17d5e1~1:graphql/schema.graphql` and the commit itself. Consequences folded into the document: (1) "new app + old backend is inert/no-change" is FALSE — updated devices get AppSync validation errors on every gated write until the gate deploys; (2) app and gate must ship as one window (app first by minutes), not app-days-before-gate; (3) backend rollback also removes the arguments, so it is only consistent with pulling app updates. The story's S-02/S-03 lines and this plan's frozen matrix rows encode the old head-start assumption; the story file's lines were corrected in place (ticket authored this session) and the plan's corrected document deviates from the frozen rows' letter while serving their intent (stale-client and half-shipped behavior described truthfully) — user ratifies at presentation.

Deliverable: `_bmad-output/initiative-attested-mutations/tickets/epic-rejection-ux-rollout/plan-gated-backend-rollout.md` — sections: Preconditions, §1 deploy order (one-window rule), §2 stale-client window, §3 half-shipped states, §4 recovery paths (Re-verify Identity / detach-re-attach / forgotten-secret residual / legacy nick-only exception), §5 post-deploy verification checklist (incl. OKR-2/OKR-3 measurement steps), §6 invariants floor, §7 rollback.

## Review Triage Log

- Pass 1 (quick lens), finding 1 — §1–§3 + Rollback premise false: pre-gate schema lacks the 30 gated `deviceUUID` args and args+guard ship in one commit, so app-first-by-days creates a write outage for updated devices; rollback claim equally false. Verdict: **high** — independently verified against `b17d5e1~1` schema and `b17d5e1` diff; a user following the original document would ship an outage. Route: **patch** — document rewritten (one-window order, corrected window/inert/rollback sections), story S-02/S-03 corrected, deviation from frozen rows surfaced to the user rather than silently absorbed.
- Pass 1 (quick lens), finding 2 — hard-fail decision mis-cited to the design record. Verdict: **low→corrected as part of finding 1's patch** (same edit pass); the decision lives in `epic-attestation-gate.md:83` and the initiative Notes; citation fixed.
- Pass 1 (quick lens), finding 3 — scope line attributed rejection-UX commit `722c8e82` to proof attachment. Verdict: **low** — one-line header fix, corrected with finding 1's patch.
- Pass 1 (quick lens), finding 4 — story-plan context path `../WiSaw.cdk/...` does not resolve from the ticket folder. Verdict: **low** — paths are `{project-root}`-relative by convention (`AGENTS.md` and the template say so), and every other context entry follows it; not a defect. No change.