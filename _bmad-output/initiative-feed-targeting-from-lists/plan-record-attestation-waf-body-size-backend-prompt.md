# Backend prompt — WAF body-size exclusion so `recordDeviceAttestation` can land (WiSaw.cdk)

Copy everything below the line into a session opened in `/Users/dmitry/hacks/wisaw/WiSaw.cdk`
(branch `feat/attested-mutations` — the currently checked-out attestation epic branch; this is
a prod blocker found during its rollout). It is the backend half of the 2026-12-14 attestation
prod diagnosis; the app-repo record is
`WiSaw/_bmad-output/initiative-feed-targeting-from-lists/plan-attestation-native-failure-recovery.md`
(client half shipped there as commit `f1888589`: native-failure re-mint + error-code logging).
This prompt is the only sanctioned way backend work lands — the app workspace never edits this repo.

---

You are working in the WiSaw.cdk backend repo. Implement the following as one BMad
`bmad-build` change (`route: oneshot` is fine), keeping this repo's BMad records current
(`_bmad-output/` and the AGENTS.md `bmad:context` block). Maximum cyclomatic complexity 8.
Run `npm test` (mocha, `tests/*.js`) before finishing — the existing suite must stay green.
Do NOT run `cdk deploy` — deploys are manual, by the user.

## Context — the diagnosis (evidence, do not re-litigate)

Prod launch attestation is blocked at the WAF. Observed chain (2026-12-14, prod):

1. `getAttestationChallenge` succeeds — `AttestationChallenges` rows appear, always
   **unconsumed** (the resolver's first act, `consumeChallenge`, never ran for any attempt).
2. The client's native App Attest step succeeds (no `ERR_APP_INTEGRITY_*` errors in the
   client log for the affected runs).
3. `recordDeviceAttestation` answers with a **bare HTTP 403, no GraphQL body** — the request
   never reaches AppSync's resolver.
4. Elimination: AppSync API-key auth is fine (the challenge passes from the same client with
   the same `x-api-key`); IP-based WAF rules are excluded (`createPhoto` reaches the resolver
   from the same IP and User-Agent moments after the 403). The WAF web ACL
   (`lib/resources/waf.ts`, attached to the AppSync API ARN) is the only 403 source in the path.
5. curl A/B from the user's machine against the prod endpoint, same IP and key, differing only
   in body size: a synthetic `recordDeviceAttestation` with a small body → **200** (GraphQL
   "unknown nonce" error, harmless); with a ~12 KB body → **403**. The differentiator is body
   size → `AWSManagedRulesCommonRuleSet#SizeRestrictions_BODY` (hard 8192-byte cap; managed
   rule groups do not allow raising an individual rule's threshold).

The real request that gets blocked is `recordDeviceAttestation`: its `attestation` argument is
the base64-encoded App Attest proof (CBOR including Apple's attestation certificate chain),
which pushes the JSON envelope over 8 KB. This is the only legitimately large request body the
app sends, and the proof must travel verbatim (the wire contract base64-encodes every proof —
`decodeAttestationBytes` in `lambda-fns/controllers/attestation/_attestation.ts`).

Design decision (already made — do not reopen): **exclude `SizeRestrictions_BODY` from the
CommonRuleSet statement in `lib/resources/waf.ts`** rather than restructuring the wire
contract or removing the whole rule group.

## Work item

In `lib/resources/waf.ts`, the `${deployEnv()}-aws-common-rule-set` rule (priority 20): add an
`excludedRules` entry to its `managedRuleGroupStatement` (this file uses the L1 `wafv2.CfnWebACL`,
so CloudFormation property names in camelCase):

```ts
statement: {
  managedRuleGroupStatement: {
    vendorName: 'AWS',
    name: 'AWSManagedRulesCommonRuleSet',
    excludedRules: [{ name: 'SizeRestrictions_BODY' }]
  }
}
```

Leave everything else untouched: the rate-limit rule, the IP-reputation group, and the rest of
the CommonRuleSet (XSS/RFI/SQLi body inspection stays active). Add a code comment at the
exclusion recording WHY, so it is not "fixed" away later — cover: the `recordDeviceAttestation`
proof body is the app's only >8 KB request; the API is JSON-only POST to /graphql; every
resolver uses parameterized SQL; AppSync enforces its own request-size limit; content-inspection
rules remain.

Risk note to carry into the record: excluding body-SIZE inspection does not widen the injection
surface (content rules remain); DoS exposure stays bounded by AppSync's own limits plus the
per-IP rate-limit rule. The change applies to every `deployEnv()` (same code path), which is
correct — dev deploys carry the same attestation traffic.

## Records

- Add a short incident/diagnosis note to `_bmad-output/` following the
  `incident-2026-12-11-launch-attestation-prod-outage.md` precedent (suggested:
  `incident-2026-12-14-waf-blocks-record-attestation.md`): symptom, the elimination chain and
  curl A/B above, the fix, and the verification checklist below. Cross-reference the app-repo
  plan named at the top of this prompt.
- Update the AGENTS.md `bmad:context` block if it describes the WAF/attestation posture.

## Verification (post-deploy, performed by the user — include the checklist in the record)

1. Re-run the curl A/B against prod: BOTH bodies now answer 200 (the big one with a GraphQL
   "unknown, expired, or already-used attestation nonce" error body — harmless, the fake nonce
   consumes nothing).
2. Relaunch the app (TestFlight/distributed build preferred): the client log should show
   `Device attestation recorded for platform ios` instead of `Device attestation deferred to
   next launch: ...`; `DeviceAttestations` gains a row with `environment = production`; the
   queued photo then flows through the mutation gate.
3. Known follow-on constraint (NOT part of this change): development-signed builds attest in
   Apple's DEVELOPMENT environment, and prod `verifyAppleAttestation` rejects those unless
   `APP_ATTEST_ALLOW_DEVELOPMENT=true` (not set in any CDK config — deliberate per the
   2026-12-11 incident record). If the user wants the dev-build loop to work against prod,
   that env var is a separate, user-owned decision — do not set it as part of this change.