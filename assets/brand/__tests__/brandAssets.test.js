/* eslint-env jest */
const fs = require('fs')
const path = require('path')

// Byte-level contract for the committed brand marks (guards REQ-01 / INV-3 of
// _bmad-output/spec-theme-aware-brand-mark.md): IHDR colour-type must stay 06
// (TrueColorAlpha) — ImageMagick silently quantises flat art under its PNG8
// colour threshold, which this asset already hit once — and both marks stay
// 256x256. Pure fs: the generator itself needs an ImageMagick binary and its
// output bytes drift across builds, so the test reads the committed files.
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const IHDR_DIM_OFFSET = 16 // big-endian uint32 width, then height
const IHDR_COLOR_TYPE_OFFSET = 25

const readIhdr = (file) => {
  const buf = fs.readFileSync(path.join(__dirname, '..', file))
  return {
    signature: buf.slice(0, 8).equals(PNG_SIGNATURE),
    width: buf.readUInt32BE(IHDR_DIM_OFFSET),
    height: buf.readUInt32BE(IHDR_DIM_OFFSET + 4),
    colorType: buf[IHDR_COLOR_TYPE_OFFSET]
  }
}

describe('brand mark PNG contract', () => {
  test.each(['wisaw-mark.png', 'wisaw-mark-transparent.png'])(
    '%s is 256x256 TrueColorAlpha',
    (file) => {
      const ihdr = readIhdr(file)
      expect(ihdr.signature).toBe(true)
      expect(ihdr.width).toBe(256)
      expect(ihdr.height).toBe(256)
      expect(ihdr.colorType).toBe(0x06)
    }
  )
})
