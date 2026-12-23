// Polish phone numbers written in free text:
//   mobile:   600123456, 600 123 456, 600-123-456, +48 600 123 456, 0048600123456
//   landline: 12 345 67 89, 12-345-67-89
// Neighbouring letters or digits disqualify a match, so plates (KR123456789) and
// longer digit runs (account numbers) are not treated as phones.
const PHONE_PATTERN = /(?<![\p{L}\d+])(?:(?:\+|00)48[\s-]?)?(?:\d{3}[\s-]?\d{3}[\s-]?\d{3}|\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2})(?![\p{L}\d])/gu

/** Normalizes a matched number into a tel: URI with the Polish country code. */
export function toTelHref(raw) {
  const digits = raw.replace(/\D/g, '').replace(/^(00)?48(?=\d{9}$)/, '')
  return `tel:+48${digits}`
}

/**
 * Splits text into plain-text and phone parts, keeping the original characters.
 * @param {string} text
 * @returns {Array<{ type: 'text', value: string } | { type: 'phone', value: string, href: string }>}
 */
export function splitPhones(text) {
  if (!text) return []
  const parts = []
  let lastIndex = 0
  for (const match of text.matchAll(PHONE_PATTERN)) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', value: text.slice(lastIndex, match.index) })
    }
    parts.push({ type: 'phone', value: match[0], href: toTelHref(match[0]) })
    lastIndex = match.index + match[0].length
  }
  if (lastIndex < text.length) {
    parts.push({ type: 'text', value: text.slice(lastIndex) })
  }
  return parts
}
