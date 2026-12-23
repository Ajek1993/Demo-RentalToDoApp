import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  clearPostalCodesCache,
  detectPostalCodeInLocation,
  estimateRoadDistanceKm,
  extractPostalCodes,
  haversineKm,
  loadPostalCodes
} from '../lib/postalCodeService'

const OFFICE_LINE = '30-001;50.0759;19.9410;Kraków;K'
const DATA = [
  '# Source: GeoNames',
  'kod;szer;dl;miejscowosc;strefa',
  OFFICE_LINE,
  '30-433;50.0140;19.9110;Kraków;K',
  '30-053;49.9897;19.8522;Kraków;',
  '32-015;49.9807;20.2989;Kłaj;',
  '33-100;50.0699;21.0529;Tarnów;',
  'broken;line;here',
  ''
].join('\n')

let fetchMock

function respondWith(text) {
  return { ok: true, status: 200, text: () => Promise.resolve(text) }
}

beforeEach(() => {
  clearPostalCodesCache()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('extractPostalCodes', () => {
  it.each([
    ['wydanie ul. Karmelicka 20, 31-128 Kraków', ['31-128']],
    ['PZU 32-020Wieliczka', ['32-020']],
    ['Kraków 30 - 433', ['30-433']],
    ['odbiór z 30-001, podstawienie 32-083', ['30-001', '32-083']],
    ['30-001,32-083', ['30-001', '32-083']],
    ['31-128 i jeszcze raz 31-128', ['31-128']]
  ])('finds the code in "%s"', (text, expected) => {
    expect(extractPostalCodes(text)).toEqual(expected)
  })

  it.each([
    ['odbiór 634-5678'],
    ['zadanie na 28-11-2026'],
    ['termin 2026-11-28'],
    ['tel. 12-345-67'],
    ['nr sprawy 20-300/24'],
    ['wydanie Balice'],
    [''],
    [null],
    [undefined]
  ])('finds no code in "%s"', text => {
    expect(extractPostalCodes(text)).toEqual([])
  })
})

describe('distance helpers', () => {
  it('measures the straight line between two points', () => {
    const krakow = [50.0615, 19.937]
    const warszawa = [52.2297, 21.0122]

    expect(haversineKm(...krakow, ...krakow)).toBe(0)
    expect(haversineKm(...krakow, ...warszawa)).toBeGreaterThan(248)
    expect(haversineKm(...krakow, ...warszawa)).toBeLessThan(256)
  })

  it('estimates the road distance and rounds to whole kilometres', () => {
    expect(estimateRoadDistanceKm(100)).toBe(120)
    // The 40 km threshold: 40.4 km rounds down, 40.5 km rounds up
    expect(estimateRoadDistanceKm(33.6666667)).toBe(40)
    expect(estimateRoadDistanceKm(33.75)).toBe(41)
  })
})

describe('detectPostalCodeInLocation', () => {
  it('returns null without loading anything when the text has no code', async () => {
    expect(await detectPostalCodeInLocation('wydanie Balice')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('describes a known code with its distance from the branch', async () => {
    fetchMock.mockResolvedValue(respondWith(DATA))

    expect(await detectPostalCodeInLocation('wydanie Kłaj 32-015')).toEqual({
      code: '32-015',
      place: 'Kłaj',
      inKrakow: false,
      distanceKm: 33,
      unknown: false
    })
  })

  it('tells Kraków from outside', async () => {
    fetchMock.mockResolvedValue(respondWith(DATA))

    expect((await detectPostalCodeInLocation('30-001')).inKrakow).toBe(true)
    expect((await detectPostalCodeInLocation('30-053')).inKrakow).toBe(false)
    expect((await detectPostalCodeInLocation('33-100')).distanceKm).toBe(95)
  })

  it('reports a code missing from the data as unknown', async () => {
    fetchMock.mockResolvedValue(respondWith(DATA))

    expect(await detectPostalCodeInLocation('wydanie Warszawa 31-219')).toEqual({
      code: '31-219',
      place: '',
      inKrakow: false,
      distanceKm: null,
      unknown: true
    })
  })

  it('uses the first code that is in the data', async () => {
    fetchMock.mockResolvedValue(respondWith(DATA))

    const result = await detectPostalCodeInLocation('odbiór z 31-219, podstawienie 32-015')

    expect(result.code).toBe('32-015')
    expect(result.unknown).toBe(false)
  })

  it('reads the file when it has Windows line endings', async () => {
    fetchMock.mockResolvedValue(respondWith(DATA.replace(/\n/g, '\r\n')))

    expect((await detectPostalCodeInLocation('32-015')).distanceKm).toBe(33)
  })
})

describe('loadPostalCodes', () => {
  it('loads the data once', async () => {
    fetchMock.mockResolvedValue(respondWith(DATA))

    await detectPostalCodeInLocation('32-015')
    await detectPostalCodeInLocation('33-100')

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shares one request between parallel lookups', async () => {
    fetchMock.mockResolvedValue(respondWith(DATA))

    await Promise.all([loadPostalCodes(), loadPostalCodes(), detectPostalCodeInLocation('32-015')])

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not keep a failed download', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockImplementation(() => Promise.resolve(respondWith(DATA)))

    expect((await detectPostalCodeInLocation('32-015')).unknown).toBe(true)
    expect((await detectPostalCodeInLocation('32-015')).unknown).toBe(true)
    expect((await detectPostalCodeInLocation('32-015')).distanceKm).toBe(33)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('treats the data as unavailable without the branch', async () => {
    fetchMock.mockResolvedValue(respondWith(DATA.replace(`${OFFICE_LINE}\n`, '')))

    expect(await loadPostalCodes()).toBeNull()
    expect((await detectPostalCodeInLocation('30-001')).unknown).toBe(true)
  })

  it('treats an empty file as unavailable', async () => {
    fetchMock.mockResolvedValue(respondWith(''))

    expect(await loadPostalCodes()).toBeNull()
  })
})
