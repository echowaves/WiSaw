# Draw: launch attestation handshake (whole change)

Sequence diagram of the only new flow this change adds (Stage B). Stage A is deletion:
the old upload-time signing path (queue-time HMAC → `createPhoto` capture args →
`DeviceSecrets`) no longer exists in either repo, so nothing of it is drawn.

Wire-encoding note: every proof travels base64 on the wire — iOS's module already returns
base64; the Android JWT is base64url-encoded app-side (this was review-pass fix #1; a raw
JWT would be mangled by the server's base64 decode).

```mermaid
sequenceDiagram
    autonumber
    participant SS as SecureStore
    participant APP as deviceAttestation.js
    participant MOD as @expo/app-integrity
    participant API as AppSync GraphQL
    participant GC as getAttestationChallenge
    participant CH as AttestationChallenges
    participant RA as recordDeviceAttestation
    participant V as platform verifier
    participant DA as DeviceAttestations

    Note over APP,DA: every arrow is NEW (Stage B). Stage A removed the upload-time signing path.
    APP->>SS: read attestation record
    alt record exists for this platform
        APP-->>APP: skip — nothing sent (B-2)
    else no record
        APP->>API: sends getAttestationChallenge(uuid, platform)
        API->>GC: dispatches
        GC->>CH: inserts single-use nonce (10-min TTL), prunes expired
        GC-->>APP: returns nonce (the challenge)
        alt iOS
            APP->>MOD: generates enclave key if none stored (keyId kept in SecureStore)
            APP->>MOD: calls attestKeyAsync(keyId, nonce)
            MOD-->>APP: returns Apple attestation object (base64)
        else Android
            APP->>MOD: prepares token provider (cloud project number)
            APP->>MOD: calls requestIntegrityCheckAsync(base64 sha256 of nonce)
            MOD-->>APP: returns Play Integrity JWT, encoded base64url for the wire
        end
        APP->>API: sends recordDeviceAttestation(uuid, platform, nonce, attestation, keyId)
        API->>RA: dispatches
        RA->>CH: atomically consumes nonce (UPDATE WHERE consumedAt IS NULL), checks uuid+platform binding
        RA->>V: verifies — iOS via node-app-attest against Apple, Android via Google decodeIntegrityToken + verdict checks
        alt verification passes
            RA->>DA: upserts record (uuid, platform, keyId, publicKey, environment)
            RA-->>APP: returns true
            APP->>SS: stores platform+time marker — future launches skip
        else any failure (bad proof, network, unconfigured)
            RA-->>APP: throws reason text only
            APP->>SS: clears marker silently — whole flow retries at next launch
        end
    end
```

New in the review patch pass vs the first implementation: the base64url wire encoding
(step 15's Android branch), the persisted `publicKey`/`environment` (step 20), and the
Android pre-flight skip before step 9 (misconfigured builds no longer burn challenges).
