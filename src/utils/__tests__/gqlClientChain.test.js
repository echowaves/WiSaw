/**
 * Pins the production gqlClient link chain in src/consts.js: the proof-attachment
 * link and the rejection-recovery link MUST sit between authLink and the terminal
 * httpLink, in that order. Every other suite builds its own ApolloClient or mocks
 * consts away, so a dropped or reordered concat here would ship green while every
 * gated mutation fails against the attestation-gated backend. Source-text pin,
 * matching the repo's precedent (scripts/theme-contrast-audit consumers).
 */
/* eslint-env jest */
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..', '..', '..')
const consts = fs.readFileSync(path.join(root, 'src', 'consts.js'), 'utf8')

describe('gqlClient link chain (src/consts.js)', () => {
  test('wires authLink → deviceUUIDLink → attestationRecoveryLink → httpLink in order', () => {
    const chain = consts.match(/link:\s*([^\n]+)/)
    expect(chain).not.toBeNull()
    const wiring = chain[1]
    const order = ['authLink', 'deviceUUIDLink', 'attestationRecoveryLink', 'httpLink']
      .map((name) => wiring.indexOf(name))
    expect(order.every((idx) => idx !== -1)).toBe(true)
    // strictly increasing: each link is concatenated after the previous one
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i]).toBeGreaterThan(order[i - 1])
    }
  })

  test('the deviceUUID getter lazily requires ./utils/deviceAttestation (cycle-free)', () => {
    // A broken require path is swallowed into an unattached request by
    // readStoredDeviceUUID's catch, so the path itself must be pinned here.
    const getter = consts.match(/require\('\.\/utils\/deviceAttestation'\)/)
    expect(getter).not.toBeNull()
    expect(consts).toContain('getStoredDeviceUUID')
  })
})
