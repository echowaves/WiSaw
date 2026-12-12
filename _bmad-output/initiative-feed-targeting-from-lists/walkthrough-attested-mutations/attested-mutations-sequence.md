# Mechanism: one gated mutation, app → gate → resolver (feat/attested-mutations)

Sequence diagram. NEW = added by this branch; unchanged = pre-existing code the flow passes through.

```mermaid
sequenceDiagram
    participant S as Screen (unchanged)
    participant DL as deviceUUIDLink (NEW)<br/>src/utils/gatedMutationLink.js
    participant RL as recoveryLink (NEW)<br/>src/utils/attestationRecovery.js
    participant AS as AppSync (unchanged)<br/>schema-validated
    participant DP as dispatcher (CHANGED)<br/>WiSaw.cdk lambda-fns/index.ts:413
    participant GT as assertMutationAttested (NEW)<br/>attestation/_gate.ts
    participant DB as DeviceAttestations (unchanged)
    participant R as gated resolver (UNCHANGED)

    S->>DL: mutate createPhoto(...)<br/>deviceUUID in SecureStore
    DL->>DL: name in 30-gated allowlist?<br/>inject $deviceUUID + bind arg<br/>set variables.deviceUUID
    DL->>RL: operation (proof bound)
    RL->>AS: POST (authLink already added X-Api-Key)
    AS->>AS: validate args against schema<br/>(old app here: unknown-arg or<br/>proofless → validation error / rejection)
    AS->>DP: resolve event
    DP->>DP: fieldName in mutationHandlers<br/>AND not in 6 exempt?
    DP->>GT: await (arguments.uuid,<br/>arguments.deviceUUID)
    GT->>GT: shape-fail → same error,<br/>before any SQL
    GT->>DB: SELECT 1 WHERE uuid,<br/>deviceUUIDHash (live row)
    alt row exists
        DB-->>GT: 1 row
        GT-->>DP: pass
        DP->>R: resolver(...getArgs(arguments))<br/>signatures untouched
        R-->>S: data
    else no live row
        DB-->>GT: 0 rows
        GT-->>DP: throw "Device attestation required"
        DP-->>AS: GraphQL error (traceWrap rethrows)
        AS-->>RL: rejected result
        RL->>RL: episode: one toast (A/B/C)<br/>+ one bounded auto-relaunch
        RL-->>S: error propagates (never swallowed)
    end
```

Notes the code shows nowhere in one place:
- The queue path skips recoveryLink's toast for createPhoto only — photoUploadService recognizes the rejection first (variant C, item stays queued).
- The guard's row check is the shipped resetSecret gate's query, generalized; exempt six resolve without the guard by design.
