import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { clearCitiesCache, detectCityInLocation, findCityDistance, loadCities } from '../lib/cityService'

const CSV = 'miasto,dystans_km\nTarnów,80\nWieliczka,15\nNiepołomice,20\n'

let fetchMock

function respondWith(text) {
  return { ok: true, status: 200, text: () => Promise.resolve(text) }
}

beforeEach(() => {
  clearCitiesCache()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('loadCities', () => {
  it('loads the list and normalises the names', async () => {
    fetchMock.mockResolvedValue(respondWith(CSV))

    expect(await findCityDistance('TARNÓW')).toBe(80)
    expect(await findCityDistance('wieliczka')).toBe(15)
  })

  it('keeps a successful load', async () => {
    fetchMock.mockResolvedValue(respondWith(CSV))

    await findCityDistance('Tarnów')
    await findCityDistance('Wieliczka')

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shares one request between parallel lookups', async () => {
    fetchMock.mockResolvedValue(respondWith(CSV))

    await Promise.all([loadCities(), loadCities(), findCityDistance('Tarnów')])

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not keep a failed download', async () => {
    // One failed download used to mean the default price for every later course
    fetchMock
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(() => Promise.resolve(respondWith(CSV)))

    expect((await loadCities()).size).toBe(0)
    expect(await findCityDistance('Tarnów')).toBe(80)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not keep an error response', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockImplementation(() => Promise.resolve(respondWith(CSV)))

    expect((await loadCities()).size).toBe(0)
    expect(await findCityDistance('Tarnów')).toBe(80)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not keep an empty list', async () => {
    fetchMock
      .mockResolvedValueOnce(respondWith('miasto,dystans_km\n'))
      .mockImplementation(() => Promise.resolve(respondWith(CSV)))

    expect((await loadCities()).size).toBe(0)
    expect((await loadCities()).size).toBe(3)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('detectCityInLocation on the shipped list', () => {
  // The real public/cities.csv: the fallback for addresses without a postal code
  // (the path is relative to the project root, where the npm scripts run Vitest)
  const realCsv = readFileSync('public/cities.csv', 'utf8')

  beforeEach(() => {
    fetchMock.mockResolvedValue(respondWith(realCsv))
  })

  it('finds a town, its display name and its distance', async () => {
    expect(await detectCityInLocation('wydanie Tarnów OC')).toEqual({
      city: 'tarnow',
      cityName: 'Tarnów',
      distanceKm: 80
    })
  })

  it('does not know Kraków, so every town it finds is outside the city', async () => {
    expect(await detectCityInLocation('wydanie Kraków')).toEqual({
      city: null,
      cityName: null,
      distanceKm: null
    })
  })
})
