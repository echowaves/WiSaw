/* eslint-env jest */

// The identity-persistence assertion block shared by the Secret screen's tests
// (secretAttestation.test.js). Both the register and the update paths must
// persist exactly the same identity shape and persist NO secret (decision
// 2026-12-10: nick+secret are human-held and never written to the store).

const CONST = require('../../../consts')
const SecureStore = require('expo-secure-store')

// Reset the mock store to the state a fresh test starts from: an empty `deleted`
// log and passive read/write/delete spies that individual tests override.
function resetIdentityStoreMocks (deleted) {
  deleted.length = 0
  SecureStore.deleteItemAsync.mockResolvedValue(undefined)
  SecureStore.getItemAsync.mockResolvedValue(null)
  SecureStore.setItemAsync.mockResolvedValue(undefined)
}

// The persisted identity is exactly uuid + nickName and never the secret; the
// attestation record's fate depends on the path under test, so `clearsRecord`
// asserts the record-delete when the path must clear it (register does, update
// does not touch it).
function expectPersistedIdentity (deleted, { uuid, nickName, clearsRecord = false }) {
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith(CONST.UUID_KEY, uuid)
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith(CONST.NICK_NAME_KEY, nickName)
  // The secret is NOT persisted (decision 2026-12-10): it remains human-held
  // and user-typed when the identity moves to a new device.
  expect(SecureStore.setItemAsync).not.toHaveBeenCalledWith(CONST.SECRET_KEY, expect.anything())
  if (clearsRecord) {
    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
  } else {
    expect(deleted).not.toContain(CONST.ATTESTATION_RECORD_KEY)
  }
}

module.exports = { resetIdentityStoreMocks, expectPersistedIdentity }
