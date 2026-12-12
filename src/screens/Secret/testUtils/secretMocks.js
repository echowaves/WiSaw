/* eslint-env jest */

// The module-level mock block shared by the Secret screen's attestation tests
// (resetSecret.test.js, secretAttestation.test.js). Requiring this module from a
// test file registers all the jest.mock factories below (they hoist through the
// require) and returns the capture the tests assert on:
//
//   const { deleted } = require('../testUtils/secretMocks')
//
// Individual implementations can then be overridden per test with
// SecureStore.deleteItemAsync.mockImplementation(...) etc.

const deleted = []

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
jest.mock('expo-secure-store', () => ({
  deleteItemAsync: jest.fn(async (key) => { deleted.push(key) }),
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {})
}))
jest.mock('../../../utils/showToast', () => ({
  showSuccessToast: jest.fn(),
  showErrorToast: jest.fn(),
  showInfoToast: jest.fn()
}))
jest.mock('@apollo/client', () => ({ gql: (strings) => strings }))
// The uuid package is ESM; jest here loads CommonJS. getUUID only needs a fresh id.
jest.mock('uuid', () => ({ v4: jest.fn(() => '9a8b7c6d-5e4f-4a3b-8c7d-6e5f4a3b2c1d') }))
// The reducer pulls the attestation helpers from here; the real module imports
// native ESM deps jest cannot load, so this mock pins the exports under test:
// the device's own deviceUUID, the can-attest precondition, the record clear
// (delegating to the mocked SecureStore, so deleted-record assertions still hold),
// and the immediate re-attestation trigger (attestAtLaunch — asserted by the
// IMM pins in plan-immediate-reattestation-after-secret-ops).
jest.mock('../../../utils/deviceAttestation', () => ({
  getStoredDeviceUUID: jest.fn(async () => 'device-uuid'),
  currentPlatform: jest.fn(() => 'ios'),
  attestAtLaunch: jest.fn(async () => {}),
  getAttestationContext: jest.fn(async () => ({ platform: 'ios', deviceUUID: 'device-uuid' })),
  clearStoredRecord: jest.fn(async () => {
    const SecureStore = require('expo-secure-store')
    const CONST = require('../../../consts')
    await SecureStore.deleteItemAsync(CONST.ATTESTATION_RECORD_KEY)
  })
}))

module.exports = { deleted }
