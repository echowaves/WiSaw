/* eslint-env jest */

// The service references the React Native __DEV__ global; define it so the
// module can be loaded under jest.
global.__DEV__ = false

const mockState = {
  queue: [],
  deletedUris: [],
  existingUris: new Set(),
  events: [],
  fileBytes: {},
  folderEntries: [],
  gqlClientCalls: []
}

jest.mock('expo-cached-image', () => ({ CacheManager: { addToCache: jest.fn() } }))
jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(async () => ({ uri: 'file:///docs/pendingUploads/generated-thumb.webp' })),
  SaveFormat: { WEBP: 'webp' }
}))
jest.mock('expo-video-thumbnails', () => ({
  getThumbnailAsync: jest.fn(async () => ({ uri: 'file:///docs/pendingUploads/generated-frame.jpg' }))
}))
jest.mock('expo/fetch', () => ({ fetch: jest.fn(async () => ({ status: 200 })) }))
jest.mock('@apollo/client', () => ({ gql: (strings) => strings }))
jest.mock('react-native', () => ({ Image: { getSize: jest.fn((uri, onSuccess) => onSuccess(1280, 720)) } }))
jest.mock('../../../../utils/showToast', () => ({
  showInfoToast: jest.fn(),
  showErrorToast: jest.fn()
}))

jest.mock('expo-crypto', () => {
  const nodeCrypto = require('crypto')
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    getRandomBytesAsync: jest.fn(async (n) => new Uint8Array(nodeCrypto.randomBytes(n))),
    digest: jest.fn(async (algorithm, data) => {
      const buf = Buffer.from(data instanceof Uint8Array ? data : new Uint8Array(data))
      const digest = nodeCrypto.createHash('sha256').update(buf).digest()
      return digest.buffer.slice(digest.byteOffset, digest.byteOffset + digest.byteLength)
    })
  }
})

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key) => (mockState[key] === undefined ? null : mockState[key])),
  setItemAsync: jest.fn(async (key, value) => { mockState[key] = value }),
  deleteItemAsync: jest.fn(async (key) => { delete mockState[key] })
}))

jest.mock('../../../../consts', () => ({
  DEVICE_SECRET_KEY: 'wisaw_device_secret',
  DEVICE_SECRET_REGISTERED_KEY: 'wisaw_device_secret_registered',
  PENDING_UPLOADS_KEY: 'PENDING_UPLOADS',
  PENDING_UPLOADS_FOLDER: {
    uri: 'file:///docs/pendingUploads',
    exists: true,
    create: jest.fn(),
    list: jest.fn(() => mockState.folderEntries ?? [])
  },
  gqlClient: { query: jest.fn(), mutate: jest.fn() }
}))

jest.mock('uuid', () => ({ v4: () => 'fixed-photo-id' }))

jest.mock('expo-storage', () => ({
  Storage: {
    getItem: jest.fn(async () => JSON.stringify(mockState.queue)),
    setItem: jest.fn(async ({ value }) => {
      mockState.queue = value
    })
  }
}))

jest.mock('expo-file-system', () => ({
  File: class {
    constructor (first, second) {
      this.uri = second !== undefined ? `${first.uri}/${second}` : first
    }
    get exists () {
      return mockState.existingUris.has(this.uri)
    }
    async copy (dest) {
      return mockState.copyImpl ? mockState.copyImpl() : undefined
    }
    async move (dest) {
      mockState.events.push({ type: 'move', from: this.uri, to: dest.uri })
      mockState.existingUris.delete(this.uri)
      mockState.existingUris.add(dest.uri)
    }
    delete () {
      mockState.deletedUris.push(this.uri)
      mockState.existingUris.delete(this.uri)
    }
    async arrayBuffer () {
      const data = mockState.fileBytes[this.uri] ?? new Uint8Array([1, 2, 3, 4])
      return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
    }
  },
  Directory: jest.fn(),
  Paths: { document: 'file:///docs' }
}))

const { queueFileForUpload, processCompleteUpload, getQueue, initPendingUploads } = require('../photoUploadService')
const DEVICE = require('../../../../utils/deviceCredential')
const { gqlClient } = require('../../../../consts')
const { showErrorToast } = require('../../../../utils/showToast')

const SECRET = Buffer.alloc(32, 7).toString('base64')
const VALID_LOCATION = { coords: { latitude: 40.7, longitude: -74.0 } }

beforeEach(() => {
  const Crypto = require('expo-crypto')
  Crypto.digest.mockImplementation(async (algorithm, data) => {
    const nodeCrypto = require('crypto')
    const buf = Buffer.from(data instanceof Uint8Array ? data : new Uint8Array(data))
    const digest = nodeCrypto.createHash('sha256').update(buf).digest()
    return digest.buffer.slice(digest.byteOffset, digest.byteOffset + digest.byteLength)
  })

  mockState.queue = []
  mockState.deletedUris = []
  mockState.existingUris = new Set()
  mockState.events = []
  mockState.fileBytes = {}
  mockState.folderEntries = []
  mockState.copyImpl = undefined
  mockState.gqlClientCalls = []
  // Clean keys the mocks read from mockState.
  delete mockState['wisaw_device_secret']
  delete mockState['wisaw_device_secret_registered']
  mockState['wisaw_device_secret'] = SECRET

  gqlClient.mutate.mockClear()
  gqlClient.query.mockClear()
  gqlClient.query.mockImplementation(async ({ query }) => (
    query[0].includes('generateUploadUrl')
      ? { data: { generateUploadUrl: 'https://upload.invalid/signed' } }
      : { data: { getPhotoById: null } }
  ))
  gqlClient.mutate.mockImplementation(async ({ mutation, variables }) => {
    const text = Array.isArray(mutation) ? mutation.join(' ') : `${mutation}`
    if (text.includes('registerDeviceSecret')) {
      mockState.events.push({ type: 'register-device-secret', variables })
      return { data: { registerDeviceSecret: { uuid: variables.uuid } } }
    }
    mockState.events.push({ type: 'create-photo', variables })
    return { data: { createPhoto: { id: 'fixed-photo-id', active: false } } }
  })
  showErrorToast.mockClear()
})

const enqueue = async (overrides = {}) => {
  await queueFileForUpload({
    cameraImgUrl: 'file:///tmp/camera/photo.jpg',
    type: 'image',
    location: VALID_LOCATION,
    waveUuid: undefined,
    ...overrides
  })
  const [entry] = mockState.queue
  // The Copy in the real pipeline creates the dest file — emulate it.
  mockState.existingUris.add(entry.originalCameraUrl)
  return entry
}

describe('capture record minted at queue time', () => {
  it('signs a canonical record that verifies against the device secret', async () => {
    const entry = await enqueue()

    expect(entry.captureRecord).toBeDefined()
    expect(entry.captureRecord.photoId).toBe(entry.photoId)
    expect(entry.captureRecord.nonce).toBeTruthy()
    expect(typeof entry.captureRecord.capturedAt).toBe('number')
    expect(entry.captureRecord.photoHash).toBeTruthy()
    expect(entry.captureRecord.hmac).toBeTruthy()

    const record = {
      photoId: entry.captureRecord.photoId,
      nonce: entry.captureRecord.nonce,
      capturedAt: entry.captureRecord.capturedAt,
      photoHash: entry.captureRecord.photoHash,
      type: entry.type
    }
    await expect(DEVICE.verifyCaptureRecord(SECRET, record, entry.captureRecord.hmac)).resolves.toBe(true)
  })

  it('signs the type both verifiers rebuild, never the raw picker asset type', async () => {
    // `type` is not stored on the queue entry: it is folded back from the video
    // boolean at verify time, here and in the backend's captureRecord.ts. The
    // picker's asset type is wider than that, so signing it raw would produce
    // bytes neither verifier can reproduce.
    const entry = await enqueue({ type: 'livePhoto' })

    const rebuilt = {
      photoId: entry.captureRecord.photoId,
      nonce: entry.captureRecord.nonce,
      capturedAt: entry.captureRecord.capturedAt,
      photoHash: entry.captureRecord.photoHash,
      type: 'image'
    }
    await expect(DEVICE.verifyCaptureRecord(SECRET, rebuilt, entry.captureRecord.hmac)).resolves.toBe(true)

    const asSignedRaw = { ...rebuilt, type: 'livePhoto' }
    await expect(DEVICE.verifyCaptureRecord(SECRET, asSignedRaw, entry.captureRecord.hmac)).resolves.toBe(false)
  })

  it('aborts the enqueue when the device secret is missing — no queue entry, no durable copy', async () => {
    delete mockState['wisaw_device_secret']

    await expect(queueFileForUpload({
      cameraImgUrl: 'file:///tmp/camera/photo.jpg',
      type: 'image',
      location: VALID_LOCATION,
      waveUuid: undefined
    })).rejects.toThrow('Device credential unavailable')

    expect(mockState.queue).toEqual([])
    expect(mockState.deletedUris).toEqual([])
  })
})

describe('offline queue window', () => {
  it('preserves the signed record byte-for-byte for an upload that happens later', async () => {
    const entry = await enqueue()
    const recordBefore = JSON.parse(JSON.stringify(entry.captureRecord))

    // Simulate the offline window: re-read the queue item from storage —
    // through the real serialization path (getQueue round-trips via
    // getItem/setItem) — as the upload loop does.
    const replayed = (await getQueue())[0]
    expect(JSON.stringify(replayed.captureRecord)).toBe(JSON.stringify(recordBefore))

    await processCompleteUpload({ item: replayed, uuid: 'device-uuid' })

    const createPhoto = mockState.events.find((e) => e.type === 'create-photo')
    expect(createPhoto).toBeDefined()
    expect(createPhoto.variables.captureNonce).toBe(recordBefore.nonce)
    expect(createPhoto.variables.captureCapturedAt).toBe(recordBefore.capturedAt)
    expect(createPhoto.variables.capturePhotoHash).toBe(recordBefore.photoHash)
    expect(createPhoto.variables.captureHmac).toBe(recordBefore.hmac)
  })
})

describe('registration at first upload', () => {
  it('registers the device secret exactly once per device across uploads', async () => {
    const entry = await enqueue()
    const first = await processCompleteUpload({ item: entry, uuid: 'device-uuid' })
    expect(first).toBeDefined()

    const entry2 = await enqueue()
    const second = await processCompleteUpload({ item: entry2, uuid: 'device-uuid' })
    expect(second).toBeDefined()

    const registrations = mockState.events.filter((e) => e.type === 'register-device-secret')
    expect(registrations).toHaveLength(1)
    expect(registrations[0].variables.uuid).toBe('device-uuid')
    expect(registrations[0].variables.secret).toBe(SECRET)

    const createPhotos = mockState.events.filter((e) => e.type === 'create-photo')
    expect(createPhotos).toHaveLength(2)
  })
})

describe('signing failure at queue time', () => {
  it('aborts the enqueue, leaves no queue entry, and deletes the durable copy', async () => {
    const Crypto = require('expo-crypto')
    Crypto.digest.mockImplementationOnce(async () => {
      throw new Error('simulated crypto failure')
    })

    await expect(queueFileForUpload({
      cameraImgUrl: 'file:///tmp/camera/photo.jpg',
      type: 'image',
      location: VALID_LOCATION,
      waveUuid: undefined
    })).rejects.toThrow('simulated crypto failure')

    // No entry persisted, and the durable copy was deleted best-effort.
    expect(mockState.queue).toEqual([])
    expect(mockState.deletedUris).toEqual(['file:///docs/pendingUploads/fixed-photo-id.src'])
  })
})

describe('missing record aborts the upload', () => {
  it('never falls back to the un-verifiable path', async () => {
    const legacyItem = {
      photoId: 'fixed-photo-id',
      originalCameraUrl: 'file:///docs/pendingUploads/fixed-photo-id.src',
      localImageName: 'photo.jpg',
      type: 'image',
      location: VALID_LOCATION,
      existingUris: true
    }
    mockState.queue = [legacyItem]
    mockState.existingUris.add(legacyItem.originalCameraUrl)

    await expect(processCompleteUpload({ item: legacyItem, uuid: 'device-uuid' })).resolves.toBeNull()

    expect(gqlClient.mutate).not.toHaveBeenCalled()
    expect(showErrorToast).toHaveBeenCalled()
    // The item is classified unrecoverable (same as missing-file/invalid-location)
    // so the loop skips it instead of looping forever on queue[0].
    const replayed = (await getQueue()).find((i) => i.photoId === legacyItem.photoId)
    expect(replayed.unrecoverable).toBe(true)
    expect(replayed.unrecoverableReason).toBe('missing-capture-record')
  })
})

describe('active photo idempotent path (existing photo)', () => {
  it('skips creation entirely when the photo is already active upstream', async () => {
    const entry = await enqueue()

    // The backend reports the photo as already active for this device.
    gqlClient.query.mockImplementation(async ({ query }) => {
      const text = Array.isArray(query) ? query.join(' ') : `${query}`
      if (text.includes('generateUploadUrl')) {
        return { data: { generateUploadUrl: 'https://upload.invalid/signed' } }
      }
      return { data: { getPhotoById: { id: entry.photoId, active: true } } }
    })

    const result = await processCompleteUpload({ item: entry, uuid: 'device-uuid' })

    expect(result).toBeDefined()
    expect(result.id).toBe(entry.photoId)
    // No creation attempted, no registration attempted, queue entry removed.
    const events = mockState.events
    expect(events.filter((e) => e.type === 'create-photo')).toHaveLength(0)
    expect(events.filter((e) => e.type === 'register-device-secret')).toHaveLength(0)
    expect(mockState.queue.some((item) => item.photoId === entry.photoId)).toBe(false)
  })
})

describe('server rejection leaves the item queued', () => {
  it('surfaces the error and keeps the item in the queue when the mutation fails', async () => {
    const entry = await enqueue()
    gqlClient.mutate.mockImplementation(async () => {
      throw new Error('createPhoto failed: unauthorized')
    })

    const result = await processCompleteUpload({ item: entry, uuid: 'device-uuid' })

    expect(result).toBeNull()
    expect(showErrorToast).toHaveBeenCalled()
    // The item stays queued — never removed on a verification/network failure.
    expect(mockState.queue.some((item) => item.photoId === entry.photoId)).toBe(true)
  })
})

describe('stale capture record (superseded device secret)', () => {
  it('classifies the item unrecoverable instead of retrying forever', async () => {
    const entry = await enqueue()

    // Secret re-mint (e.g. corrupt stored secret replaced at startup): a NEW
    // secret is in place after this record was signed. The server will at
    // most hold the new one, so this record can never verify — it must be
    // skipped, not retried from queue[0].
    mockState['wisaw_device_secret'] = Buffer.alloc(32, 9).toString('base64')

    await expect(processCompleteUpload({ item: entry, uuid: 'device-uuid' })).resolves.toBeNull()

    // The stale gate fires before the createPhoto mutation is ever sent.
    expect(mockState.events.filter((e) => e.type === 'create-photo')).toHaveLength(0)

    const replayed = (await getQueue()).find((i) => i.photoId === entry.photoId)
    expect(replayed.unrecoverable).toBe(true)
    expect(replayed.unrecoverableReason).toBe('stale-capture-record')
  })

  it('keeps the item queued when the secret is merely unreadable — not staleness', async () => {
    const entry = await enqueue()

    // A transient SecureStore failure must NOT be misread as a stale record;
    // marking unrecoverable here would destroy a still-verifiable upload.
    delete mockState['wisaw_device_secret']
    mockState['wisaw_device_secret'] = null

    await expect(processCompleteUpload({ item: entry, uuid: 'device-uuid' })).resolves.toBeNull()

    const replayed = (await getQueue()).find((i) => i.photoId === entry.photoId)
    expect(replayed).toBeDefined()
    expect(replayed.unrecoverable).toBeUndefined()
  })
})

describe('orphaned source copies', () => {
  // A capture is copied to <photoId>.src before its queue entry is persisted, so a
  // crash or a failed addToQueue between the two leaves a file nothing references.
  const entryNamed = (name) => ({ name, delete: jest.fn() })

  it('deletes the durable copy no queue entry claims, and spares the ones it does', async () => {
    const entry = await enqueue()
    const claimedName = entry.originalCameraUrl.slice(entry.originalCameraUrl.lastIndexOf('/') + 1)

    mockState.folderEntries = [
      entryNamed(claimedName),
      entryNamed('orphaned-copy.src'),
      entryNamed('not-a-source-copy.webp')
    ]

    await initPendingUploads()

    expect(mockState.folderEntries[0].delete).not.toHaveBeenCalled()
    expect(mockState.folderEntries[1].delete).toHaveBeenCalledTimes(1)
    expect(mockState.folderEntries[2].delete).not.toHaveBeenCalled()
  })

  it('keeps startup alive when the sweep itself fails', async () => {
    await enqueue()
    const { PENDING_UPLOADS_FOLDER } = require('../../../../consts')
    PENDING_UPLOADS_FOLDER.list.mockImplementation(() => {
      throw new Error('listing not permitted')
    })

    await expect(initPendingUploads()).resolves.toBeUndefined()
  })
})

describe('anchor missing server-side', () => {
  it('clears the registration flag so the next pass can re-register', async () => {
    const entry = await enqueue()
    await DEVICE.ensureDeviceSecretRegistered('device-uuid')
    expect(mockState['wisaw_device_secret_registered']).toBeTruthy()

    gqlClient.mutate.mockImplementation(async ({ mutation, variables }) => {
      const text = Array.isArray(mutation) ? mutation.join(' ') : `${mutation}`
      if (text.includes('registerDeviceSecret')) {
        return { data: { registerDeviceSecret: { uuid: variables.uuid } } }
      }
      throw new Error('Unregistered device: no capture secret stored for this uuid')
    })

    await expect(processCompleteUpload({ item: entry, uuid: 'device-uuid' })).resolves.toBeNull()

    // The flag is gone, so the next pass re-registers rather than presenting a
    // record the server will refuse forever. The item itself stays queued.
    expect(mockState['wisaw_device_secret_registered']).toBeUndefined()
    const replayed = (await getQueue()).find((i) => i.photoId === entry.photoId)
    expect(replayed).toBeDefined()
    expect(replayed.unrecoverable).toBeUndefined()
  })

  it('leaves the flag alone for a refusal that is not about the anchor', async () => {
    const entry = await enqueue()
    await DEVICE.ensureDeviceSecretRegistered('device-uuid')

    gqlClient.mutate.mockImplementation(async ({ mutation, variables }) => {
      const text = Array.isArray(mutation) ? mutation.join(' ') : `${mutation}`
      if (text.includes('registerDeviceSecret')) {
        return { data: { registerDeviceSecret: { uuid: variables.uuid } } }
      }
      throw new Error('Capture signature mismatch')
    })

    await expect(processCompleteUpload({ item: entry, uuid: 'device-uuid' })).resolves.toBeNull()

    expect(mockState['wisaw_device_secret_registered']).toBeTruthy()
  })
})
