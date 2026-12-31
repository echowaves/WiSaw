/* eslint-env jest */
// Wiring contract for the 2026-12-31 renegotiation: the in-app mark is the
// transparent asset at BOTH call sites, unconditionally (spec REQ-02/03/04).
// Source-level assertion on purpose — the changed behavior IS the import
// wiring; there is no lighter runtime seam, and the treatment already
// flip-flopped once across PRs #71 and #77 with no CI to catch a reversal.
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..', '..', '..')
const callSites = ['app/(drawer)/_layout.tsx', 'src/screens/TandC/index.tsx']

test.each(callSites)('%s renders the transparent mark unconditionally', (file) => {
  const src = fs.readFileSync(path.join(root, file), 'utf8')
  expect(src).toMatch(/import logoMark from '(\.\.\/)+assets\/brand\/wisaw-mark-transparent\.png'/)
  expect(src).not.toMatch(/getLogoMark|wisaw-mark(-dark)?\.png'/)
})
