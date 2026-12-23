// Budowanie filtrów wyszukiwania zleceń po stronie serwera.
//
// Zakładka "Zakończone" jest stronicowana, więc wyszukiwanie NIE może działać
// tylko na załadowanej stronie — musi trafić do bazy i przeszukać wszystkie
// zlecenia. Ten moduł zamienia tekst z pola "Szukaj..." na filtr PostgREST.

// Znaki łamiące składnię or(...) w PostgREST — zamieniamy na spacje
const RESERVED = /[\\"(),]/g

const pad = n => String(n).padStart(2, '0')
const lastDayOfMonth = (year, month) => new Date(year, month, 0).getDate()

/**
 * Zamienia wpisany tekst na zakres dat, jeśli wygląda na datę.
 * Obsługiwane: 06.09.2026 / 6-9-2026 / 2026-09-06 (dzień),
 *              09.2026 / 2026-09 (miesiąc), 2026 (rok).
 * Zwraca { from, to } w formacie ISO albo null.
 */
export function parseDateRange(rawTerm) {
  const term = (rawTerm || '').trim()
  if (!term) return null

  // 2026-09-06
  let m = term.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) {
    const [, y, mo, d] = m
    if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null
    const iso = `${y}-${pad(mo)}-${pad(d)}`
    return { from: iso, to: iso }
  }

  // 06.09.2026 / 6/9/2026 / 6-9-2026
  m = term.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/)
  if (m) {
    const [, d, mo, y] = m
    if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null
    const iso = `${y}-${pad(mo)}-${pad(d)}`
    return { from: iso, to: iso }
  }

  // 09.2026 — cały miesiąc
  m = term.match(/^(\d{1,2})[./-](\d{4})$/)
  if (m) {
    const [, mo, y] = m
    if (+mo < 1 || +mo > 12) return null
    return { from: `${y}-${pad(mo)}-01`, to: `${y}-${pad(mo)}-${lastDayOfMonth(+y, +mo)}` }
  }

  // 2026-09 — cały miesiąc
  m = term.match(/^(\d{4})-(\d{1,2})$/)
  if (m) {
    const [, y, mo] = m
    if (+mo < 1 || +mo > 12) return null
    return { from: `${y}-${pad(mo)}-01`, to: `${y}-${pad(mo)}-${lastDayOfMonth(+y, +mo)}` }
  }

  // 2026 — cały rok
  m = term.match(/^(\d{4})$/)
  if (m) return { from: `${m[1]}-01-01`, to: `${m[1]}-12-31` }

  return null
}

/**
 * Filtr .or() dla PostgREST: szuka w numerze rejestracyjnym, adresie i notatce,
 * a gdy wpisany tekst wygląda na datę — również po dacie zlecenia.
 * Zwraca string do supabase .or(...) albo null gdy nie ma czego szukać.
 */
export function buildSearchFilter(rawTerm) {
  const term = (rawTerm || '').replace(RESERVED, ' ').trim()
  if (!term) return null

  const like = `%${term}%`
  const parts = [
    `plate.ilike.${like}`,
    `location.ilike.${like}`,
    `notes_text.ilike.${like}`
  ]

  const range = parseDateRange(term)
  if (range) parts.push(`and(date.gte.${range.from},date.lte.${range.to})`)

  return parts.join(',')
}
