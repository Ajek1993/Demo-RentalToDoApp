/**
 * Fixed handover points (service partners) used for OC releases and pickups.
 * The partners are made up for the demo; addresses point at public squares and roundabouts.
 *
 * - `label`    is inserted into the order location by the quick-pick chips in the form.
 *              Keep it containing a keyword from pricingRules.js so pricing still works.
 * - `keywords` identify the point inside a free-text location (case-insensitive, whole words).
 *              The list is checked top to bottom and the first match wins, so more specific
 *              entries ("Aurora Wschód") must come before generic ones ("Aurora").
 * - `address`  is the full address used for the Google Maps link.
 */
export const FIXED_LOCATIONS = [
  {
    id: 'moto_nord',
    label: 'Moto Nord',
    keywords: ['nord'],
    address: 'Rondo Barei, Kraków'
  },
  {
    id: 'auto_vistula',
    label: 'Auto Vistula',
    keywords: ['vistula'],
    address: 'Rondo Grunwaldzkie, Kraków'
  },
  {
    id: 'salon_aurora_wschod',
    label: 'Salon Aurora Wschód',
    keywords: ['aurora wschód', 'aurora wschod'],
    address: 'Plac Centralny, Kraków'
  },
  {
    id: 'salon_aurora',
    label: 'Salon Aurora',
    keywords: ['aurora'],
    address: 'Rondo Mogilskie, Kraków'
  },
  {
    id: 'auto_horyzont',
    label: 'Auto Horyzont',
    keywords: ['horyzont'],
    address: 'Rondo Matecznego, Kraków'
  },
  {
    id: 'meridian_cars',
    label: 'Meridian Cars',
    keywords: ['meridian'],
    address: 'Rondo Czyżyńskie, Kraków'
  },
  {
    id: 'moto_plaza',
    label: 'Moto Plaza',
    keywords: ['plaza'],
    address: 'Rynek, 32-050 Skawina'
  }
]

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// \b does not understand Polish letters, so whole-word boundaries are built from \p{L}
function containsWord(text, keyword) {
  const pattern = new RegExp(`(^|[^\\p{L}\\d])${escapeRegExp(keyword)}(?=$|[^\\p{L}\\d])`, 'iu')
  return pattern.test(text)
}

/**
 * Finds the fixed handover point mentioned in a location string.
 * @param {string} location - e.g. "wydanie Moto Nord OC"
 * @returns {object|null} entry from FIXED_LOCATIONS
 */
export function findFixedLocation(location) {
  if (!location) return null
  return FIXED_LOCATIONS.find(entry =>
    entry.keywords.some(keyword => containsWord(location, keyword))
  ) || null
}
