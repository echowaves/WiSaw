// App Attest requires the App Attest capability entitlement in the iOS bundle. No config
// plugin ships with @expo/app-integrity at SDK 58, and ios/ is prebuild output that must
// never be hand-edited — so the entitlement goes through this small plugin.
//
// The environment value is `props.environment` when given, else unconditionally
// 'development' (app.config.js registers the plugin without props — nothing reads a
// build profile). Dev/sandbox builds attest against Apple's sandbox servers; the
// assumption that distribution builds are forced to production by App Store
// provisioning regardless is UNVERIFIED for TestFlight — deferred-work.md tracks the
// Apple-docs check and a TestFlight canary. The server toggles
// APP_ATTEST_ALLOW_DEVELOPMENT to match the build's environment.
const { withEntitlementsPlist } = require('@expo/config-plugins')

const ENTITLEMENT_KEY = 'com.apple.developer.devicecheck.appattest-environment'

module.exports = function withAppAttestEntitlement (config, props = {}) {
  return withEntitlementsPlist(config, (cfg) => {
    if (!cfg.modResults[ENTITLEMENT_KEY]) {
      cfg.modResults[ENTITLEMENT_KEY] = props.environment ?? 'development'
    }
    return cfg
  })
}
