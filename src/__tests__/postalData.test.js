import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { clearPostalCodesCache, detectPostalCodeInLocation, loadPostalCodes } from '../lib/postalCodeService'

// Checks the committed data file itself: it is what the app ships with.
// The path is relative to the project root, where the npm scripts run Vitest.
const csv = readFileSync('public/postal-codes.csv', 'utf8')

beforeEach(() => {
  clearPostalCodesCache()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, text: () => Promise.resolve(csv) }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('public/postal-codes.csv', () => {
  it('is LF text that names its source and licence', () => {
    expect(csv).not.toContain('\r')
    expect(csv.startsWith('# Source: GeoNames')).toBe(true)
    expect(csv).toContain('creativecommons.org/licenses/by/4.0')
  })

  it('covers the whole country', async () => {
    const data = await loadPostalCodes()

    expect(data.byCode.size).toBeGreaterThanOrEqual(20000)
    expect(data.office).not.toBeNull()
  })

  it.each(['30-001', '31-042', '30-433'])('has %s inside Kraków', async code => {
    expect((await detectPostalCodeInLocation(code)).inKrakow).toBe(true)
  })

  it.each(['30-053', '30-082', '30-083', '32-083', '32-015', '33-100'])('has %s outside Kraków', async code => {
    expect((await detectPostalCodeInLocation(code)).inKrakow).toBe(false)
  })

  it.each([
    ['30-001', 0],
    ['30-433', 10],
    ['32-015', 33],
    ['32-083', 14],
    ['33-100', 95],
    ['34-100', 45],
    ['35-001', 177]
  ])('estimates %s at %i km from the branch', async (code, distanceKm) => {
    expect((await detectPostalCodeInLocation(code)).distanceKm).toBe(distanceKm)
  })

  it('names 33-100 after Tarnów, not after one of its villages', async () => {
    expect((await detectPostalCodeInLocation('33-100')).place).toBe('Tarnów')
  })

  it.each([['00-001'], ['31-219']])('does not know %s', async code => {
    expect((await detectPostalCodeInLocation(code)).unknown).toBe(true)
  })
})
