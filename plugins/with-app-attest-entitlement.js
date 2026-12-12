// App Attest requires the App Attest capability entitlement in the iOS bundle. No config
// plugin ships with @expo/app-integrity at SDK 58, and ios/ is prebuild output that must
// never be hand-edited — so the entitlement goes through this small plugin.
//
// The environment value is `props.environment` when given, else unconditionally
// 'development' (app.config.js registers the plugin without props — nothing reads a
// build profile). That is safe for every distribution channel: Apple's entitlement
// reference (com.apple.developer.devicecheck.appattest-environment) states that after
// distributing through TestFlight, the App Store, or the Enterprise Program the app
// ignores the entitlement and uses production. Only dev/sandbox builds (which pair
// with the server's APP_ATTEST_ALLOW_DEVELOPMENT toggle) use the development value.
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
