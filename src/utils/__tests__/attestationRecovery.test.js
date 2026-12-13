/* eslint-env jest */

// Central attestation-rejection recovery (epic-rejection-ux-rollout story 1):
// episode toast + one scheduled relaunch, persisted relaunch ladder with the
// attestedAt clear rule, toast-layer suppression predicate, and the recovery
// link on a REAL ApolloClient (same idiom as gatedMutationLink.test.js —
// streams built from `Observable` re-exported by `@apollo/client/utilities`;
// rxjs must never be required directly).

import { ApolloClient, ApolloLink, gql, InMemoryCache } from '@apollo/client'
import { Observable } from '@apollo/client/utilities'

// async-storage v3 ships ESM only, which this CJS Jest runtime cannot load.
const mockState = { data: {}, secureRecord: null }

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key) => mockState.data[key] ?? null),
    setItem: jest.fn(async (key, value) => { mockState.data[key] = value })
  }
}))
jest.mock('expo-updates', () => ({ reloadAsync: jest.fn(async () => {}) }))
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => mockState.secureRecord)
}))
// The handler lazy-requires showToast; the toast assertion target is the
// showErrorToast entry (the episode toast's destination per DESIGN.md).
jest.mock('../showToast', () => ({ showErrorToast: jest.fn() }))
// The direct-importer suite below drives the real ../showErrorToast, which
// shows through react-native-toast-message.
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }))
jest.mock('../../consts', () => ({ ATTESTATION_RECORD_KEY: 'wisaw_attestation_record' }))

// The recovery module keeps the episode flag in module state, so every test
// gets a FRESH instance: resetModules in beforeEach, then re-require the module
// AND its mocked dependencies together so the mock fn identities stay shared.
let attestationRecovery
let showErrorToast
let Updates

const ATTESTATION_REQUIRED_ERROR = 'Device attestation required'

const rejection = () => Object.assign(
  new Error(ATTESTATION_REQUIRED_ERROR),
  { errors: [{ message: ATTESTATION_REQUIRED_ERROR }] }
)

const updateWaveDoc = gql`
  mutation updateWave($waveUuid: String!) {
    updateWave(waveUuid: $waveUuid, name: "x") {
      id
    }
  }
`

const createPhotoDoc = gql`
  mutation createPhoto($photoId: String!, $uuid: String!) {
    createPhoto(photoId: $photoId, uuid: $uuid) {
      id
    }
  }
`

const getPhotoDoc = gql`
  query getPhotoById($photoId: String!) {
    getPhotoById(photoId: $photoId) {
      id
    }
  }
`

const setLadder = (attempts, lastAttemptAt = '2026-12-12T10:00:00.000Z') => {
  mockState.data.ATTESTATION_RECOVERY_STATE = JSON.stringify({ attempts, lastAttemptAt })
}

beforeEach(() => {
  jest.resetModules()
  jest.useFakeTimers()
  mockState.data = {}
  mockState.secureRecord = null
  attestationRecovery = require('../attestationRecovery')
  showErrorToast = require('../showToast').showErrorToast
  Updates = require('expo-updates')
})

afterEach(() => {
  jest.useRealTimers()
})

describe('handleAttestationRejection — episode semantics', () => {
  test('S-01/S-02: first rejection shows toast A, schedules exactly one reload at +5s', async () => {
    const error = rejection()

    await expect(attestationRecovery.handleAttestationRejection(error)).resolves.toBe(true)

    expect(attestationRecovery.isAttestationEpisodeOpen()).toBe(true)
    expect(showErrorToast).toHaveBeenCalledTimes(1)
    const [title, options] = showErrorToast.mock.calls[0]
    expect(title).toBe('Not saved')
    expect(options.text2).toBe('Device check failed — restarting the app. Try the action again.')
    expect(options.err).toBe(error)
    expect(options.visibilityTime).toBe(5000)
    // The episode toast must never be dropped by its own suppression guard.
    expect(options.skipEpisodeSuppression).toBe(true)
    // No topOffset unless the caller threaded one.
    expect(options).not.toHaveProperty('topOffset')

    // Grace period: nothing fires before 5s.
    expect(Updates.reloadAsync).not.toHaveBeenCalled()
    jest.advanceTimersByTime(4999)
    expect(Updates.reloadAsync).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
    // One relaunch per episode — never a second one, however long we wait.
    jest.advanceTimersByTime(60_000)
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
  })

  test('a caller-threaded topOffset is passed through (upload paths)', async () => {
    await attestationRecovery.handleAttestationRejection(rejection(), { topOffset: 137 })

    expect(showErrorToast.mock.calls[0][1].topOffset).toBe(137)
  })

  test('S-04 (dedupe): a second rejection while the episode is open toasts and relaunches nothing', async () => {
    await attestationRecovery.handleAttestationRejection(rejection())
    jest.advanceTimersByTime(5_000)

    await attestationRecovery.handleAttestationRejection(rejection())

    expect(showErrorToast).toHaveBeenCalledTimes(1)
    jest.advanceTimersByTime(5_000)
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
  })

  test('reload failure is logged, not thrown', async () => {
    Updates.reloadAsync.mockRejectedValue(new Error('reload failed'))
    jest.spyOn(console, 'error').mockImplementation(() => {})

    await attestationRecovery.handleAttestationRejection(rejection())
    jest.advanceTimersByTime(5_000)
    for (let i = 0; i < 10; i += 1) await Promise.resolve()

    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
    // S-02: the failure is logged, never thrown.
    expect(console.error).toHaveBeenCalled()
    console.error.mockRestore()
  })

  test('deferredToast neither toasts nor double-schedules for an already-open episode', async () => {
    // The queue's addPhotoToWave site calls the handler with deferredToast so
    // the episode (dedupe, ladder, relaunch) is marked WITHOUT a second toast —
    // its own accurate copy stands. Here the episode is already open from a
    // prior main-flow rejection, so the deferred call must show nothing.
    await attestationRecovery.handleAttestationRejection(rejection(), { variant: 'main' })
    showErrorToast.mockClear()

    await attestationRecovery.handleAttestationRejection(rejection(), { variant: 'queue', deferredToast: true })
    expect(showErrorToast).not.toHaveBeenCalled()

    await jest.advanceTimersByTimeAsync(5000)
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
  })

  test('deferredToast on a fresh episode opens it, relaunches, and shows no toast', async () => {
    // Fresh-episode shape: the queue-owned wave-add is the FIRST rejection, so
    // deferredToast is what keeps the (false-for-this-path) episode copy from
    // showing while still driving the relaunch recovery.
    const handled = await attestationRecovery.handleAttestationRejection(rejection(), { variant: 'queue', deferredToast: true })

    expect(handled).toBe(true)
    expect(attestationRecovery.isAttestationEpisodeOpen()).toBe(true)
    expect(showErrorToast).not.toHaveBeenCalled()

    await jest.advanceTimersByTimeAsync(5000)
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
  })

  test('INV-5: non-attestation errors pass through untouched', async () => {
    await expect(attestationRecovery.handleAttestationRejection(new Error('Network request failed')))
      .resolves.toBe(false)
    await expect(attestationRecovery.handleAttestationRejection(null))
      .resolves.toBe(false)
    await expect(attestationRecovery.handleAttestationRejection('attestation hiccup'))
      .resolves.toBe(false)

    expect(showErrorToast).not.toHaveBeenCalled()
    expect(Updates.reloadAsync).not.toHaveBeenCalled()
    expect(attestationRecovery.isAttestationEpisodeOpen()).toBe(false)
    jest.advanceTimersByTime(5_000)
    expect(Updates.reloadAsync).not.toHaveBeenCalled()
  })
})

describe('handleAttestationRejection — persisted relaunch ladder', () => {
  test('S-03: with 2 persisted attempts the toast escalates to B and no relaunch is scheduled', async () => {
    setLadder(2)

    await attestationRecovery.handleAttestationRejection(rejection())

    expect(showErrorToast).toHaveBeenCalledTimes(1)
    const [title, options] = showErrorToast.mock.calls[0]
    expect(title).toBe('Still not verified')
    expect(options.text2).toContain('Re-verify Identity')
    jest.advanceTimersByTime(10_000)
    expect(Updates.reloadAsync).not.toHaveBeenCalled()
  })

  test('queue variant: the C copy shows below the cap, with one scheduled relaunch', async () => {
    // The offline-replay copy contract (DESIGN.md variant C): "Upload paused" /
    // "Photo kept" — never the escalation copy, and the relaunch still fires.
    await attestationRecovery.handleAttestationRejection(rejection(), { variant: 'queue' })

    expect(showErrorToast).toHaveBeenCalledTimes(1)
    const [title, options] = showErrorToast.mock.calls[0]
    expect(title).toBe('Upload paused')
    expect(options.text2).toBe('Photo kept — it uploads automatically once the app re-verifies.')
    jest.advanceTimersByTime(5_000)
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
  })

  test('queue variant keeps its copy with an exhausted ladder — no escalation, no relaunch', async () => {
    // The && variant !== 'queue' guard: an exhausted ladder must NOT swap the
    // queue replay's copy for the still-blocked escalation ("the photo stays
    // queued either way"), and no further relaunch is scheduled.
    setLadder(2)

    await attestationRecovery.handleAttestationRejection(rejection(), { variant: 'queue' })

    expect(showErrorToast).toHaveBeenCalledTimes(1)
    expect(showErrorToast.mock.calls[0][0]).toBe('Upload paused')
    jest.advanceTimersByTime(10_000)
    expect(Updates.reloadAsync).not.toHaveBeenCalled()
  })

  test('below the cap each episode schedules a relaunch until the ladder says stop', async () => {
    // Ladder at 1 (one cycle already spent): main toast still fires + one relaunch.
    setLadder(1)
    await attestationRecovery.handleAttestationRejection(rejection())
    expect(showErrorToast.mock.calls[0][0]).toBe('Not saved')
    jest.advanceTimersByTime(5_000)
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
    // The attempt counter advanced to the cap...
    expect(JSON.parse(mockState.data.ATTESTATION_RECOVERY_STATE).attempts).toBe(2)
  })

  test('clear rule: a re-attestation newer than the last attempt resets the ladder', async () => {
    setLadder(2, '2026-12-12T09:00:00.000Z')
    mockState.secureRecord = JSON.stringify({ attestedAt: '2026-12-12T11:00:00.000Z' })

    await attestationRecovery.handleAttestationRejection(rejection())

    expect(showErrorToast.mock.calls[0][0]).toBe('Not saved')
    jest.advanceTimersByTime(5_000)
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
    expect(JSON.parse(mockState.data.ATTESTATION_RECOVERY_STATE).attempts).toBe(1)
  })

  test('an older attestation record does NOT reset the ladder', async () => {
    setLadder(2, '2026-12-12T11:00:00.000Z')
    mockState.secureRecord = JSON.stringify({ attestedAt: '2026-12-12T09:00:00.000Z' })

    await attestationRecovery.handleAttestationRejection(rejection())

    expect(showErrorToast.mock.calls[0][0]).toBe('Still not verified')
    jest.advanceTimersByTime(10_000)
    expect(Updates.reloadAsync).not.toHaveBeenCalled()
  })
})

describe('isToastSuppressedByEpisode', () => {
  test('S-01/S-04/S-07: suppression opens with the episode and covers err-carrying rejections', async () => {
    expect(attestationRecovery.isToastSuppressedByEpisode(rejection())).toBe(false)

    await attestationRecovery.handleAttestationRejection(rejection())

    expect(attestationRecovery.isToastSuppressedByEpisode(rejection())).toBe(true)
    expect(attestationRecovery.isToastSuppressedByEpisode(
      { errors: [{ message: ATTESTATION_REQUIRED_ERROR }] }
    )).toBe(true)
  })

  test('F4: string carriers (text2/message as strings) are suppressed mid-episode too', async () => {
    // Sites that stringify the rejection (text2: err.toString(),
    // message: error.message) must not stack a second toast during an episode.
    await attestationRecovery.handleAttestationRejection(rejection())
    require('react-native-toast-message').show.mockClear()
    const showErrorToastDirect = require('../showErrorToast').default

    showErrorToastDirect('Unable to create Friend', { text2: `${rejection()}`.trim() })
    showErrorToastDirect({ title: 'Error removing friend', message: ATTESTATION_REQUIRED_ERROR })
    expect(require('react-native-toast-message').show).not.toHaveBeenCalled()

    // A different error still shows.
    showErrorToastDirect('Network problem', { text2: 'Connection lost' })
    expect(require('react-native-toast-message').show).toHaveBeenCalledTimes(1)
  })

  test('INV-5: non-attestation errors are never suppressed, even mid-episode', async () => {
    await attestationRecovery.handleAttestationRejection(rejection())

    expect(attestationRecovery.isToastSuppressedByEpisode(new Error('Network request failed'))).toBe(false)
    expect(attestationRecovery.isToastSuppressedByEpisode(null)).toBe(false)
  })
})

describe('direct-import showErrorToast suppression (S-01/S-07)', () => {
  // 14 files import utils/showErrorToast.js directly, bypassing showToast;
  // the episode suppression lives in the underlying module so both routes
  // share one check.
  let Toast
  let directShowErrorToast

  beforeEach(() => {
    Toast = require('react-native-toast-message')
    directShowErrorToast = require('../showErrorToast').default
    Toast.show.mockClear()
  })

  test('an attestation-carrying error toast is dropped while an episode is open', async () => {
    await attestationRecovery.handleAttestationRejection(rejection())
    Toast.show.mockClear()

    directShowErrorToast('Something went wrong', { err: rejection() })
    // Photo-reducer idiom: the rejection rides `message`.
    directShowErrorToast({ title: 'Watch failed', message: rejection() })
    // Top-level Error argument form.
    directShowErrorToast(rejection(), { title: 'Watch failed' })
    // The recovery module's own toast (and any explicit opt-out) is never dropped.
    directShowErrorToast('Episode toast', { err: rejection(), skipEpisodeSuppression: true })

    expect(Toast.show).toHaveBeenCalledTimes(1)
  })

  test('INV-5: a non-attestation error is never suppressed, even mid-episode', async () => {
    await attestationRecovery.handleAttestationRejection(rejection())
    Toast.show.mockClear()

    directShowErrorToast('Something went wrong', { err: new Error('Network request failed') })
    directShowErrorToast({ title: 'Watch failed', message: new Error('Watch failed') })

    expect(Toast.show).toHaveBeenCalledTimes(2)
  })
})

describe('attestationRecoveryLink (real ApolloClient)', () => {
  // The link fires the handler fire-and-forget; let its await chain settle
  // before asserting (no real timers involved — plain microtask ticks).
  const flush = async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve()
  }

  const makeClient = (terminalImpl) => {
    const terminal = new ApolloLink((operation) => new Observable((subscriber) => {
      terminalImpl({ subscriber })
    }))
    return new ApolloClient({
      link: attestationRecovery.attestationRecoveryLink.concat(terminal),
      cache: new InMemoryCache(),
      defaultOptions: { mutate: { fetchPolicy: 'no-cache' } }
    })
  }

  const succeed = ({ subscriber }) => {
    subscriber.next({ data: { updateWave: { id: 'wave-1' } } })
    subscriber.complete()
  }

  test('S-01: fires the handler on a gated rejection and propagates the error untouched', async () => {
    const client = makeClient(({ subscriber }) => {
      subscriber.error(rejection())
    })

    await expect(client.mutate({ mutation: updateWaveDoc, variables: { waveUuid: 'w-1' } }))
      .rejects.toThrow(ATTESTATION_REQUIRED_ERROR)
    await flush()

    expect(showErrorToast).toHaveBeenCalledTimes(1)
    expect(showErrorToast.mock.calls[0][0]).toBe('Not saved')
    jest.advanceTimersByTime(5_000)
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
  })

  test('S-04: a second gated rejection in the same session adds nothing', async () => {
    const client = makeClient(({ subscriber }) => {
      subscriber.error(rejection())
    })

    await expect(client.mutate({ mutation: updateWaveDoc, variables: { waveUuid: 'w-1' } }))
      .rejects.toThrow(ATTESTATION_REQUIRED_ERROR)
    await expect(client.mutate({ mutation: updateWaveDoc, variables: { waveUuid: 'w-2' } }))
      .rejects.toThrow(ATTESTATION_REQUIRED_ERROR)
    await flush()

    expect(showErrorToast).toHaveBeenCalledTimes(1)
    jest.advanceTimersByTime(5_000)
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
  })

  test('createPhoto and addPhotoToWave are the named queue-owned skips', async () => {
    // Both mutations are owned by the upload queue on the path that matters:
    // the link must not fire for them, so the queue site's accurate copy and
    // episode handling stand alone.
    const addPhotoToWaveDoc = gql`
      mutation addPhotoToWave($waveUuid: String!, $photoId: String!, $uuid: String!) {
        addPhotoToWave(waveUuid: $waveUuid, photoId: $photoId, uuid: $uuid)
      }
    `
    for (const [doc, vars] of [
      [createPhotoDoc, { photoId: 'p-1', uuid: 'u-1' }],
      [addPhotoToWaveDoc, { waveUuid: 'w-1', photoId: 'p-1', uuid: 'u-1' }]
    ]) {
      jest.resetModules()
      attestationRecovery = require('../attestationRecovery')
      showErrorToast = require('../showToast').showErrorToast
      Updates = require('expo-updates')

      const client = makeClient(({ subscriber }) => {
        subscriber.error(rejection())
      })

      await expect(client.mutate({ mutation: doc, variables: vars }))
        .rejects.toThrow(ATTESTATION_REQUIRED_ERROR)
      await flush()

      expect(showErrorToast).not.toHaveBeenCalled()
      jest.advanceTimersByTime(5_000)
      expect(Updates.reloadAsync).not.toHaveBeenCalled()
      expect(attestationRecovery.isAttestationEpisodeOpen()).toBe(false)
    }
  })

  test('INV-5: non-attestation errors and non-gated operations pass through untouched', async () => {
    const client = makeClient(({ subscriber }) => {
      subscriber.error(new Error('Wave not found'))
    })

    await expect(client.mutate({ mutation: updateWaveDoc, variables: { waveUuid: 'w-1' } }))
      .rejects.toThrow('Wave not found')
    await expect(client.query({ query: getPhotoDoc, variables: { photoId: 'p-1' } }))
      .rejects.toThrow()

    expect(showErrorToast).not.toHaveBeenCalled()
    jest.advanceTimersByTime(5_000)
    expect(Updates.reloadAsync).not.toHaveBeenCalled()
    expect(attestationRecovery.isAttestationEpisodeOpen()).toBe(false)
  })

  test('success results are untouched', async () => {
    const client = makeClient(succeed)

    const result = await client.mutate({ mutation: updateWaveDoc, variables: { waveUuid: 'w-1' } })

    expect(result.data).toEqual({ updateWave: { id: 'wave-1' } })
    expect(showErrorToast).not.toHaveBeenCalled()
  })
})
