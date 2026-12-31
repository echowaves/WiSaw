/* eslint-env jest */
// The png imports resolve to Metro asset references, not JS modules, so the
// test replaces them with factory stubs (jest never loads the originals).
jest.mock('../../../assets/brand/wisaw-mark.png', () => 'logo-mark-light-stub')
jest.mock('../../../assets/brand/wisaw-mark-dark.png', () => 'logo-mark-dark-stub')

const { getLogoMark } = require('../logoMark')

describe('getLogoMark', () => {
  test('light mode selects the navy-tile badge', () => {
    expect(getLogoMark(false)).toBe('logo-mark-light-stub')
  })

  test('dark mode selects the bare transparent mark', () => {
    expect(getLogoMark(true)).toBe('logo-mark-dark-stub')
  })
})
