---
name: WiSaw — Attestation Rejection (delta)
description: Visual delta for the attestation-rejection toast experience; no new tokens, components, or surfaces beyond the app's existing error toast.
status: final
sources:
  - ./epic-rejection-ux-rollout.md
  - ../initiative-attested-mutations.md
updated: 2026-12-12
---

<!-- Delta posture: this file specifies ONLY what the attestation-rejection experience adds on top of the app's existing toast system (`src/utils/showToast.js` → `showErrorToast.js`, react-native-toast-message). Everything not listed here is inherited unchanged. No new colors, typography, spacing, or components exist in this feature. -->

# WiSaw — Attestation Rejection

## Components

### attestation-rejection-toast

An instance of the existing error toast. Zero visual delta — same error styling, position `top`, long-press-to-detail bottom sheet (`app/_layout.tsx` `openErrorDetail`). Only the copy contract, duration, and detail payload are specified here.

| Variant | `text1` (title) | `text2` (body) | When |
|---|---|---|---|
| A — main flow | `Not saved` | `Device check failed — restarting the app. Try the action again.` | First attestation rejection of a live gated mutation (photo post, wave edit, friend ops, comments). |
| B — still blocked | `Still not verified` | `Restarting didn't help. Use Re-verify Identity in Secret or re-add the device.` | A rejection arriving after the auto-relaunch recovery has already failed twice in a row (revoked / superseded device). |
| C — offline queue | `Upload paused` | `Photo kept — it uploads automatically once the app re-verifies.` | A queued offline upload is rejected during replay. |

Behavioral specs:

- `visibilityTime: 5000` — the toast must complete before `Updates.reloadAsync()` fires (see EXPERIENCE.md cadence); 8s default would delay recovery, 3s default is too short for variant B.
- `text2` must stay ≤ 80 characters — `showErrorToast` truncates at `MAX_REASON_LENGTH = 80` with an ellipsis; all three strings above are ≤ 80.
- Pass the rejection error as `err` so the long-press detail sheet carries the backend's literal `Device attestation required` message (and stack when available); the toasts themselves deliberately avoid backend jargon.
- Do not pass a custom `topOffset`; inherit the caller's (upload paths already thread one).

## Do's and Don'ts

- Do reuse `showErrorToast` / `showToast({ type: 'error' })` exclusively — the reason-guarantee and per-toast detail attachment are the point of that module.
- Do keep the title naming the state (`Not saved`, `Upload paused`) — the user's first question is "did my thing happen?".
- Don't add a modal, blocking CTA, banner, dedicated screen, or a second toast for the same episode. One toast plus a relaunch is the whole surface; strongly evaluated and rejected: a blocking "Device verification failed" dialog (adds a tap between the user and the recovery that is about to happen automatically).
- Don't write per-flow copy (photo vs. wave vs. friends). One shared experience suffices — the recovery is identical for every gated mutation, and the user knows what they just tried (rationale in EXPERIENCE.md, decision 4).
- Don't surface the string "Device attestation required" in the toast body — it is a backend contract token, not user language; it lives in the detail sheet.