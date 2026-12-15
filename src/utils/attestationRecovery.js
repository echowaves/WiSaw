// Central attestation-rejection recovery (epic-rejection-ux-rollout story 1).
//
// One episode = one settled toast + at most one scheduled auto-relaunch. The
// episode flag is in-memory module state, so a relaunch resets it for free
// (EXPERIENCE.md episode contract). The relaunch-LADDER count is persisted in
// AsyncStorage because reloadAsync wipes JS state: after MAX_RELANCE_ATTEMPTS attempts
// the main-flow toast escalates to the still-blocked variant (B) and no further
// relaunch is scheduled until a re-attestation postdates the last attempt.
//
// Cycles: consts.js imports this module (link wiring) and this module needs
// consts' storage keys, so consts and showToast are function-scoped lazy
// requires — the same cycle-breaking pattern as gatedMutationLink.js. Nothing
// here may import consts.js at top level.

import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Updates from 'expo-updates'
import * as SecureStore from 'expo-secure-store'

import { ApolloLink } from '@apollo/client'
import { Observable } from '@apollo/client/utilities'

import { ATTESTATION_REQUIRED_ERROR, GATED_MUTATION_NAMES, isAttestationRequiredError } from './gatedMutationLink'

// Persisted ladder state (NOT user data — no SecureStore needed).
const RECOVERY_STATE_KEY = 'ATTESTATION_RECOVERY_STATE'

// EXPERIENCE.md decision 2: the toast has visibilityTime 5000 and the relaunch
// waits out that visible grace period.
const RELOAD_GRACE_MS = 5000
const TOAST_VISIBILITY_MS = 5000

// EXPERIENCE.md decision 5: "two relaunch attempts cover one bad launch cycle";
// the third rejection escalates to manual-recovery copy.
const MAX_RELANCE_ATTEMPTS = 2

// DESIGN.md attestation-rejection-toast — copy contract, do not re-word.
const VARIANT_COPY = {
  main: {
    text1: 'Not saved',
    text2: 'Device check failed — restarting the app. Try the action again.'
  },
  blocked: {
    text1: 'Still not verified',
    text2: 'Restarting didn\'t help. Use Re-verify Identity in Secret or re-add the device.'
  },
  queue: {
    text1: 'Upload paused',
    text2: 'Photo kept — it uploads automatically once the app re-verifies.'
  }
}

// In-memory episode state — fresh module state per session by design.
let episodeOpen = false

// The single mutation's name, or null when the document is not exactly one
// named mutation. Mirrors gatedMutationLink's guard without touching its exports.
const getSingleMutationName = (query) => {
  const definitions = query?.definitions ?? []
  if (definitions.length !== 1) return null
  const definition = definitions[0]
  if (definition.kind !== 'OperationDefinition' || definition.operation !== 'mutation') return null
  return definition.name?.value ?? null
}

// The gate's rejection is deterministic; only a fresh re-attestation clears it,
// which is why nothing here retries the mutation.
const readAttestationRecord = async () => {
  try {
    const { ATTESTATION_RECORD_KEY } = require('../consts')
    const raw = await SecureStore.getItemAsync(ATTESTATION_RECORD_KEY)
    const record = raw ? JSON.parse(raw) : null
    return record && typeof record === 'object' ? record : null
  } catch (error) {
    console.error('Attestation recovery record read failed:', error)
    return null
  }
}

const loadLadderState = async () => {
  let attempts = 0
  let lastAttemptAt = null
  try {
    const raw = await AsyncStorage.getItem(RECOVERY_STATE_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    if (Number.isInteger(parsed?.attempts)) attempts = parsed.attempts
    if (typeof parsed?.lastAttemptAt === 'string') lastAttemptAt = parsed.lastAttemptAt
  } catch (error) {
    console.error('Attestation recovery state read failed:', error)
  }

  // Clear rule: a re-attestation newer than the last attempt means the ladder
  // earned a fresh start (device re-verified; earlier failures are moot).
  const record = await readAttestationRecord()
  if (record?.attestedAt && (!lastAttemptAt || record.attestedAt > lastAttemptAt)) {
    attempts = 0
  }
  return { attempts, lastAttemptAt }
}

const persistAttempt = async (attempts, lastAttemptAt) => {
  try {
    await AsyncStorage.setItem(RECOVERY_STATE_KEY, JSON.stringify({ attempts, lastAttemptAt }))
  } catch (error) {
    console.error('Attestation recovery state persist failed:', error)
  }
}

const showEpisodeToast = (variantKey, error, topOffset) => {
  const copy = VARIANT_COPY[variantKey] || VARIANT_COPY.main
  try {
    const { showErrorToast } = require('./showToast')
    showErrorToast(copy.text1, {
      text2: copy.text2,
      // The rejection rides the long-press detail sheet (DESIGN.md) — the toast
      // copy itself never contains the backend's literal token.
      err: error,
      visibilityTime: TOAST_VISIBILITY_MS,
      // This IS the episode toast; never let our own suppression drop it.
      skipEpisodeSuppression: true,
      ...(typeof topOffset === 'number' ? { topOffset } : {})
    })
  } catch (toastError) {
    console.error('Attestation recovery toast failed:', toastError)
  }
}

const scheduleRelaunch = () => {
  // One reload per episode, after the toast's visible grace period.
  // Fire-and-forget like the attestation code itself: a failed reload is
  // logged, never thrown.
  setTimeout(() => {
    try {
      Promise.resolve(Updates.reloadAsync()).catch((reloadError) => {
        console.error('Attestation recovery relaunch failed:', reloadError)
      })
    } catch (reloadError) {
      console.error('Attestation recovery relaunch failed:', reloadError)
    }
  }, RELOAD_GRACE_MS)
}

/**
 * True while an attestation-rejection episode is open (one toast + at most one
 * scheduled relaunch have fired, and no more will until the next session).
 */
export function isAttestationEpisodeOpen () {
  return episodeOpen
}

/**
 * Suppression predicate for the toast layer: an ERROR toast carrying an
 * attestation rejection is dropped while the episode toast already owns the
 * screen. Non-attestation errors are never suppressed (INV-5).
 */
export function isToastSuppressedByEpisode (error) {
  if (!episodeOpen) return false
  // String carriers count: sites that stringify the rejection into text2 or
  // message (e.g. `text2: err.toString()`) must be suppressed too — the token
  // substring is exactly what isAttestationRequiredError matches on Errors.
  if (typeof error === 'string') return error.includes(ATTESTATION_REQUIRED_ERROR)
  return isAttestationRequiredError(error)
}

/**
 * Recognize and own one attestation rejection. Returns true when the error was
 * an attestation rejection (handled or deduped), false for everything else so
 * callers fall through to their generic handling untouched.
 *
 * @param {unknown} error the rejected value that may carry the gate rejection
 * @param {{ variant?: 'main' | 'queue', topOffset?: number, deferredToast?: boolean }} options
 *   'main' — live gated mutation (link-driven; escalates to variant B once the
 *   persisted relaunch ladder is exhausted). 'queue' — offline replay path
 *   (variant C; the photo stays queued either way). 'deferredToast' — the link
 *   has already fired this episode's toast for the same rejection (e.g. a
 *   queue-origin addPhotoToWave); keep the episode, ladder, and relaunch but
 *   show no second toast — the caller's own accurate copy stands.
 */
export async function handleAttestationRejection (error, { variant = 'main', topOffset, deferredToast = false } = {}) {
  if (!isAttestationRequiredError(error)) return false
  if (episodeOpen) return true

  episodeOpen = true

  const { attempts } = await loadLadderState()
  const ladderExhausted = attempts >= MAX_RELANCE_ATTEMPTS
  // Only the main flow escalates to B; the queue copy ("Photo kept") stays
  // true regardless of the ladder, but the relaunch is still suppressed.
  const toastVariant = ladderExhausted && variant !== 'queue' ? 'blocked' : variant

  if (!deferredToast) showEpisodeToast(toastVariant, error, topOffset)

  if (ladderExhausted) return true

  await persistAttempt(attempts + 1, new Date().toISOString())
  scheduleRelaunch()
  return true
}

// Recovery link on the shared client: observes gated mutation results and fires
// the episode handler. Two named skips, both queue-owned on the path that
// matters (photoUploadService): createPhoto (the queue recognizes the rejection
// and keeps the item queued under variant C) and addPhotoToWave (a queue-origin
// wave-add rejection means the photo WAS saved — only the association failed —
// so the link's "Not saved" copy would be wrong; the site shows its accurate
// copy instead). Non-queue addPhotoToWave callers keep their own error toasts;
// they forgo the auto-relaunch recovery, an accepted tradeoff (walkthrough
// second opinion, 2026-12-13). Errors and error results pass through untouched
// (INV-3).
const QUEUE_OWNED_MUTATIONS = new Set(['createPhoto', 'addPhotoToWave'])

export const attestationRecoveryLink = new ApolloLink((operation, forward) => {
  const name = getSingleMutationName(operation.query)
  if (!name || !GATED_MUTATION_NAMES.has(name) || QUEUE_OWNED_MUTATIONS.has(name)) {
    return forward(operation)
  }
  return new Observable((subscriber) => {
    const fire = (rejection) => {
      handleAttestationRejection(rejection, { variant: 'main' }).catch((handlerError) => {
        console.error('Attestation recovery handler failed:', handlerError)
      })
    }
    const innerSubscription = forward(operation).subscribe({
      next: (result) => {
        if (Array.isArray(result?.errors) && isAttestationRequiredError({ errors: result.errors })) {
          fire({ errors: result.errors })
        }
        subscriber.next(result)
      },
      error: (error) => {
        if (isAttestationRequiredError(error)) fire(error)
        subscriber.error(error)
      },
      complete: () => subscriber.complete()
    })
    return () => innerSubscription.unsubscribe()
  })
})
