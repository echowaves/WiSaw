# Research brief

## Repositories and commits (read these alone, via git at the commit)

Two repositories are in scope for this brief. Cite every claim with the path relative to THAT repository's root and the short commit of THAT repository.

- **WiSaw** — repository root: the current working directory. Commit `7266cfbfaafd76a2e55701518603ea41a4c09a0e` (`7266cfbf`), branch `feat/device-bound-capture`.
- **WiSaw.cdk** — repository root: `../WiSaw.cdk` (relative to the working directory). Commit `c58493cdc4637945007a6f555f53c9793d2e0b50` (`c58493c`), branch `feat/device-bound-capture`.

## Budgets and validation

- File budget per analyzer: 15 files.
- History traces per historian: 10.
- Validation level: `normal`.

## Paths excluded from every search (relative to each repository root)

- `_bmad-output/`
- `_bmad/`
- `docs/`
- `.agents/`
- `.claude/`
- `.clinerules/`

In WiSaw.cdk additionally: `cdk.out/`, `coverage/`.

## Questions

1. **(how does X work, WiSaw)** How does the app mint, store, register, and use its per-device signing credential through capture, queueing, and upload?

2. **(what touches X, WiSaw)** Which code paths send the device uuid or a signed capture record to the server, which omit them, and what happens on each failure mode (missing secret, unregistered device, identity reset)?

3. **(how is it tested, both)** How are the device-credential and capture-record flows tested today?

4. **(how does X work, WiSaw.cdk)** How does the backend store the device secret, rebuild and verify the capture record, and enforce (or not enforce) it on `createPhoto`?

5. **(what touches X, WiSaw.cdk)** Which resolvers, tables, and migrations depend on the device uuid as key, primary key, or identity — including anything beyond capture verification that would be affected if the uuid stopped being the anchor?

6. **(why is X this way, both, historian)** Why is the device uuid client-chosen and the secret stored as plaintext TEXT, and why was hardware attestation deferred when device-bound capture landed? Follow the cited lines (the DeviceSecrets migration, `registerDeviceSecret`, `captureRecord.ts`, the app's `deviceCredential.js`) through git history.