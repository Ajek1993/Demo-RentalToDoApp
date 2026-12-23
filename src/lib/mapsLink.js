import { findFixedLocation } from './fixedLocations'

const MAPS_SEARCH_URL = 'https://www.google.com/maps/search/?api=1&query='

const POSTAL_CODE = /(^|\D)\d{2}-\d{3}(?!\d)/
// Street name followed by a house number, e.g. "Długa 12", "ul. Karmelicka 20/3", "Lipowa 27A".
// A number followed by "km" is a distance hint for pricing, not a house number.
const STREET_WITH_NUMBER = /\p{L}{3,}\.?\s+\d{1,4}[a-z]?(\/\d{1,4}[a-z]?)?(?!\s*km)(?=$|[\s,;])/iu

/**
 * Strips app-specific markers from the stored location so only the address is left.
 * "wydanie Długa 12 Kraków OC" -> "Długa 12 Kraków"
 */
export function cleanLocationForMaps(location) {
  return (location || '')
    .trim()
    .replace(/^(wydanie|odbiór|odbior|transfer)\s+/i, '')
    .replace(/(^|\s)OC(?=\s|$)/g, ' ')
    .replace(/\d+\s*km\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** True when the text is precise enough to point a map at (street + number, or a postal code). */
export function isExactAddress(text) {
  if (!text) return false
  return POSTAL_CODE.test(text) || STREET_WITH_NUMBER.test(text)
}

/**
 * Returns the address the map should open for an order location, or null when the
 * location is too vague (e.g. "Balice", "Lotnisko").
 * Fixed handover points (Moto Nord, Salon Aurora...) resolve to their full address.
 */
export function resolveMapsAddress(location) {
  const fixed = findFixedLocation(location)
  if (fixed) return fixed.address

  const cleaned = cleanLocationForMaps(location)
  return isExactAddress(cleaned) ? cleaned : null
}

/** Google Maps URL for an order location, or null when there is no exact address. */
export function getMapsUrl(location) {
  const address = resolveMapsAddress(location)
  return address ? MAPS_SEARCH_URL + encodeURIComponent(address) : null
}
