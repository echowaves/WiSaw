/* eslint-env jest */

// Mock expo-crypto with the same native-adjacent semantics backed by node:crypto
// so the hand-rolled HMAC construction can be verified against real SHA-256
// (RFC 4231 vectors) in tests.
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

const mockStore = {}

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key) => (mockStore[key] === undefined ? null : mockStore[key])),
  setItemAsync: jest.fn(async (key, value) => { mockStore[key] = value }),
  deleteItemAsync: jest.fn(async (key) => { delete mockStore[key] })
}))

jest.mock('expo-file-system', () => ({
  File: class {
    constructor (uri) {
      this.uri = uri
    }
    async arrayBuffer () {
      return new TextEncoder().encode('photo-bytes').buffer
    }
  },
  Directory: jest.fn(),
  Paths: { document: 'file:///docs' }
}))

jest.mock('../../consts', () => ({
  DEVICE_SECRET_KEY: 'wisaw_device_secret',
  DEVICE_SECRET_REGISTERED_KEY: 'wisaw_device_secret_registered',
  gqlClient: { query: jest.fn(), mutate: jest.fn() }
}))

const {
  bytesToBase64,
  base64ToBytes,
  canonicalRecordBytes,
  signCaptureRecord,
  verifyCaptureRecord,
  hmacSha256,
  getStoredDeviceSecret,
  ensureDeviceSecret,
  hashPhotoFile,
  ensureDeviceSecretRegistered,
  secretFingerprint
} = require('../deviceCredential')
beforeEach(() => {
  for (const key of Object.keys(mockStore)) delete mockStore[key]
  const gqlClient = require('../../consts').gqlClient
  gqlClient.mutate.mockReset()
})

describe('base64 helpers', () => {
  it('encodes and decodes the RFC 4648 vectors', () => {
    expect(bytesToBase64(new TextEncoder().encode(''))).toBe('')
    expect(bytesToBase64(new TextEncoder().encode('f'))).toBe('Zg==')
    expect(bytesToBase64(new TextEncoder().encode('fo'))).toBe('Zm8=')
    expect(bytesToBase64(new TextEncoder().encode('foo'))).toBe('Zm9v')
    expect(bytesToBase64(new TextEncoder().encode('foob'))).toBe('Zm9vYg==')
    expect(bytesToBase64(new TextEncoder().encode('fooba'))).toBe('Zm9vYmE=')
    expect(bytesToBase64(new TextEncoder().encode('foobar'))).toBe('Zm9vYmFy')
  })

  it('round-trips arbitrary bytes', () => {
    const bytes = new Uint8Array([0, 1, 2, 3, 254, 255, 127])
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes))
  })

  it('rejects invalid base64', () => {
    expect(() => base64ToBytes('not base64!')).toThrow()
  })
})

describe('canonicalRecordBytes', () => {
  it('pins the exact signed bytes (fixed key order, no whitespace)', () => {
    const record = { photoId: 'p1', nonce: 'n1', capturedAt: 1733000000000, photoHash: 'hash', type: 'image' }
    expect(canonicalRecordBytes(record)).toBe(
      '{"photoId":"p1","nonce":"n1","capturedAt":1733000000000,"photoHash":"hash","type":"image"}'
    )
  })
})

describe('hmacSha256 (RFC 4231)', () => {
  it('matches RFC 4231 test case 1', async () => {
    const key = new Uint8Array(20).fill(0x0b)
    const hmac = await hmacSha256(key, 'Hi There')
    expect(bytesToBase64(hmac)).toBe(Buffer.from('b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7', 'hex').toString('base64'))
  })

  it('matches RFC 4231 test case 2', async () => {
    const key = new TextEncoder().encode('Jefe')
    const hmac = await hmacSha256(key, 'what do ya want for nothing?')
    expect(bytesToBase64(hmac)).toBe(Buffer.from('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843', 'hex').toString('base64'))
  })

  it('matches a real HMAC-SHA256 for a key longer than the block size', async () => {
    const nodeCrypto = require('crypto')
    const key = new Uint8Array(64).fill(0xaa)
    const hmac = await hmacSha256(key, 'Test Using Larger Than Block-Size Key - Hash Key First')
    const expected = nodeCrypto.createHmac('sha256', Buffer.from(key)).update('Test Using Larger Than Block-Size Key - Hash Key First').digest('base64')
    expect(bytesToBase64(hmac)).toBe(expected)
  })
})

describe('capture record sign/verify roundtrip', () => {
  const secretB64 = Buffer.alloc(32, 7).toString('base64')
  const record = { photoId: 'p1', nonce: 'n1', capturedAt: 1733000000000, photoHash: 'h', type: 'image' }

  it('verifies a freshly signed record', async () => {
    const hmac = await signCaptureRecord(secretB64, record)
    await expect(verifyCaptureRecord(secretB64, record, hmac)).resolves.toBe(true)
  })

  it('rejects a tampered record', async () => {
    const hmac = await signCaptureRecord(secretB64, record)
    await expect(verifyCaptureRecord(secretB64, { ...record, nonce: 'forged' }, hmac)).resolves.toBe(false)
  })

  it('rejects a wrong secret', async () => {
    const hmac = await signCaptureRecord(secretB64, record)
    const wrongSecret = Buffer.alloc(32, 9).toString('base64')
    await expect(verifyCaptureRecord(wrongSecret, record, hmac)).resolves.toBe(false)
  })
})

describe('ensureDeviceSecret / getStoredDeviceSecret', () => {
  it('mints a 32-byte secret on first call and reuses it on the second', async () => {
    const first = await ensureDeviceSecret()
    expect(base64ToBytes(first).length).toBe(32)

    const second = await ensureDeviceSecret()
    expect(second).toBe(first)
  })

  it('never re-mints inside the upload-style read path', async () => {
    mockStore['wisaw_device_secret'] = Buffer.alloc(32, 7).toString('base64')
    const read = await getStoredDeviceSecret()
    expect(read).toBe(mockStore['wisaw_device_secret'])
    // A read-only call must not mint or persist anything.
    expect(mockStore['wisaw_device_secret']).toBe(read)
  })

  it('treats a corrupt secret as missing (and mints a fresh one)', async () => {
    mockStore['wisaw_device_secret'] = 'not-base64!!!'
    const secret = await ensureDeviceSecret()
    expect(secret).not.toBe('not-base64!!!')
    expect(base64ToBytes(secret).length).toBe(32)
  })

  it('getStoredDeviceSecret returns null when the secret is missing or corrupt', async () => {
    await expect(getStoredDeviceSecret()).resolves.toBeNull()

    mockStore['wisaw_device_secret'] = 'AA==' // 1 byte — not 32
    await expect(getStoredDeviceSecret()).resolves.toBeNull()
  })

  it('leaves the old marker after a re-mint so the next registration re-runs', async () => {
    mockStore['wisaw_device_secret'] = 'not-base64!!!'
    mockStore['wisaw_device_secret_registered'] = 'true'
    const secret = await ensureDeviceSecret()
    // The stale marker is left in place; it provably mismatches the new secret.
    const flag = mockStore['wisaw_device_secret_registered']
    expect(flag).not.toBe(await secretFingerprint(secret))
  })
})

describe('hashPhotoFile', () => {
  it('returns a base64 sha256 of the file bytes', async () => {
    const hash = await hashPhotoFile('file:///docs/pendingUploads/p1.src')
    const expected = require('crypto').createHash('sha256').update('photo-bytes').digest('base64')
    expect(hash).toBe(expected)
  })
})

describe('ensureDeviceSecretRegistered', () => {
  const mutableGql = () => require('../../consts').gqlClient

  it('registers once per device and is skipped on repeat calls', async () => {
    mockStore['wisaw_device_secret'] = Buffer.alloc(32, 7).toString('base64')
    let calls = 0
    mutableGql().mutate.mockImplementation(async () => { calls += 1; return { data: { registerDeviceSecret: { uuid: 'u1' } } } })

    await expect(ensureDeviceSecretRegistered('device-uuid')).resolves.toBe(true)
    await expect(ensureDeviceSecretRegistered('device-uuid')).resolves.toBe(false)
    expect(calls).toBe(1)
    // The flag names the pair, not the secret alone.
    const fingerprint = await secretFingerprint(Buffer.alloc(32, 7).toString('base64'))
    expect(mockStore['wisaw_device_secret_registered']).toBe(`device-uuid:${fingerprint}`)
  })

  it('re-registers when the uuid changes but the secret does not', async () => {
    mockStore['wisaw_device_secret'] = Buffer.alloc(32, 7).toString('base64')
    let calls = 0
    mutableGql().mutate.mockImplementation(async () => { calls += 1; return { data: { registerDeviceSecret: { uuid: 'u1' } } } })

    await expect(ensureDeviceSecretRegistered('device-uuid')).resolves.toBe(true)
    // Identity reset keeps the secret and replaces the uuid. A flag keyed only
    // on the secret would keep matching and the new uuid would never register.
    await expect(ensureDeviceSecretRegistered('a-fresh-uuid')).resolves.toBe(true)
    expect(calls).toBe(2)
  })

  it('re-registers once over a flag written before the uuid was bound in', async () => {
    mockStore['wisaw_device_secret'] = Buffer.alloc(32, 7).toString('base64')
    mockStore['wisaw_device_secret_registered'] = await secretFingerprint(Buffer.alloc(32, 7).toString('base64'))
    let calls = 0
    mutableGql().mutate.mockImplementation(async () => { calls += 1; return { data: { registerDeviceSecret: { uuid: 'u1' } } } })

    await expect(ensureDeviceSecretRegistered('device-uuid')).resolves.toBe(true)
    expect(calls).toBe(1)
    await expect(ensureDeviceSecretRegistered('device-uuid')).resolves.toBe(false)
    expect(calls).toBe(1)
  })

  it('aborts when the secret is unavailable (never mints in the upload step)', async () => {
    await expect(ensureDeviceSecretRegistered('device-uuid')).rejects.toThrow('Device secret unavailable')
    expect(mutableGql().mutate).not.toHaveBeenCalled()
  })
})

describe('ensureDeviceSecretRegistered error path', () => {
  it('leaves the flag unset when the mutation fails', async () => {
    mockStore['wisaw_device_secret'] = Buffer.alloc(32, 7).toString('base64')
    require('../../consts').gqlClient.mutate.mockImplementation(async () => { throw new Error('backend rejects') })
    await expect(ensureDeviceSecretRegistered('device-uuid')).rejects.toThrow('backend rejects')
    expect(mockStore['wisaw_device_secret_registered']).toBeUndefined()
  })
})
