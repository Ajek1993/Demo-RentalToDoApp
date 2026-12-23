/**
 * Postal codes for course pricing: looks up a Polish postal code typed in the
 * address and estimates the road distance from the branch.
 *
 * The data is a static file built by scripts/build-postal-codes.mjs from the
 * GeoNames postal code dump (CC BY 4.0). It is loaded once, on first use.
 */

import { OFFICE_POSTAL_CODE, ROAD_FACTOR } from './pricingRules'

const DATA_URL = '/postal-codes.csv'
const CODE_PATTERN = /^\d{2}-\d{3}$/
const CODE_IN_TEXT_PATTERN = /\d{2}\s*-\s*\d{3}/g

let cache = null
let loadingPromise = null

/**
 * Finds postal codes typed in a text, without duplicates, in order of appearance.
 *
 * The shape alone is not enough: a candidate is a code only when it stands on
 * its own. A digit or hyphen right before it belongs to something longer
 * ("634-5678"), as does a digit, hyphen or slash right after it ("12-345-67",
 * "20-300/24" - a case number that is also a real code).
 *
 * @param {string} text
 * @returns {string[]}
 */
export function extractPostalCodes(text) {
  if (!text) return []

  const value = String(text)
  const codes = []

  for (const match of value.matchAll(CODE_IN_TEXT_PATTERN)) {
    const end = match.index + match[0].length
    const before = match.index > 0 ? value.charAt(match.index - 1) : ''
    const after = end < value.length ? value.charAt(end) : ''

    if (/[\d-]/.test(before) || /[\d/-]/.test(after)) continue

    const code = match[0].replace(/\s+/g, '')
    if (!codes.includes(code)) codes.push(code)
  }

  return codes
}

/**
 * Parses the data file: one line per code, semicolon separated, "#" lines skipped.
 * @param {string} text
 * @returns {Map<string, { lat: number, lng: number, place: string, inKrakow: boolean }>}
 */
function parsePostalCodes(text) {
  const byCode = new Map()

  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue

    const [code, lat, lng, place, zone] = line.split(';')
    const latitude = Number.parseFloat(lat)
    const longitude = Number.parseFloat(lng)
    if (!CODE_PATTERN.test(code) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue

    byCode.set(code, {
      lat: latitude,
      lng: longitude,
      place: (place || '').trim(),
      inKrakow: zone === 'K'
    })
  }

  return byCode
}

/**
 * Loads the postal code data. Returns null when it cannot be loaded; a failure
 * is not cached, so the next lookup tries again.
 *
 * @returns {Promise<{ byCode: Map, office: { lat: number, lng: number } } | null>}
 */
export async function loadPostalCodes() {
  if (cache) return cache
  if (loadingPromise) return loadingPromise

  loadingPromise = (async () => {
    try {
      const response = await fetch(DATA_URL)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)

      const byCode = parsePostalCodes(await response.text())
      const office = byCode.get(OFFICE_POSTAL_CODE)
      // Without the branch there is nothing to measure from
      if (!office) throw new Error(`postal code of the branch (${OFFICE_POSTAL_CODE}) is missing`)

      cache = { byCode, office }
      return cache
    } catch (error) {
      console.error('Failed to load postal codes:', error)
      return null
    } finally {
      loadingPromise = null
    }
  })()

  return loadingPromise
}

/**
 * Great-circle distance between two points.
 * @param {number} lat1
 * @param {number} lng1
 * @param {number} lat2
 * @param {number} lng2
 * @returns {number} kilometres
 */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const EARTH_RADIUS_KM = 6371
  const toRadians = degrees => (degrees * Math.PI) / 180

  const dLat = toRadians(lat2 - lat1)
  const dLng = toRadians(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a))
}

/**
 * Turns a straight-line distance into the road distance used for pricing.
 * @param {number} straightKm
 * @returns {number} whole kilometres
 */
export function estimateRoadDistanceKm(straightKm) {
  return Math.round(straightKm * ROAD_FACTOR)
}

/**
 * Reads the postal code of a location text and estimates the distance from the branch.
 *
 * Returns null when the text has no postal code. When the code is not in the
 * data, the result carries the code with `unknown: true` and no distance.
 *
 * @param {string} text - location, e.g. "wydanie ul. Karmelicka 20, 31-128 Kraków"
 * @returns {Promise<{ code: string, place: string, inKrakow: boolean, distanceKm: number|null, unknown: boolean } | null>}
 */
export async function detectPostalCodeInLocation(text) {
  const codes = extractPostalCodes(text)
  if (codes.length === 0) return null

  const data = await loadPostalCodes()
  const code = data ? codes.find(candidate => data.byCode.has(candidate)) : undefined

  if (!code) {
    return { code: codes[0], place: '', inKrakow: false, distanceKm: null, unknown: true }
  }

  const entry = data.byCode.get(code)
  const straightKm = haversineKm(data.office.lat, data.office.lng, entry.lat, entry.lng)

  return {
    code,
    place: entry.place,
    inKrakow: entry.inKrakow,
    distanceKm: estimateRoadDistanceKm(straightKm),
    unknown: false
  }
}

/**
 * Clears the cache (tests).
 */
export function clearPostalCodesCache() {
  cache = null
  loadingPromise = null
}
