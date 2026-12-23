import { describe, it, expect } from 'vitest'
import { buildSearchFilter, parseDateRange } from '../lib/orderSearch'

describe('parseDateRange', () => {
  it('rozpoznaje pełną datę w formacie polskim', () => {
    expect(parseDateRange('06.09.2026')).toEqual({ from: '2026-09-06', to: '2026-09-06' })
    expect(parseDateRange('6-9-2026')).toEqual({ from: '2026-09-06', to: '2026-09-06' })
  })

  it('rozpoznaje datę ISO', () => {
    expect(parseDateRange('2026-09-06')).toEqual({ from: '2026-09-06', to: '2026-09-06' })
  })

  it('rozpoznaje miesiąc', () => {
    expect(parseDateRange('09.2026')).toEqual({ from: '2026-09-01', to: '2026-09-30' })
    expect(parseDateRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })

  it('rozpoznaje rok', () => {
    expect(parseDateRange('2026')).toEqual({ from: '2026-01-01', to: '2026-12-31' })
  })

  it('odrzuca bzdury i zwykły tekst', () => {
    expect(parseDateRange('Kraków')).toBeNull()
    expect(parseDateRange('KK7959H')).toBeNull()
    expect(parseDateRange('32.13.2026')).toBeNull()
    expect(parseDateRange('')).toBeNull()
  })
})

describe('buildSearchFilter', () => {
  it('szuka po rejestracji, adresie i notatce', () => {
    expect(buildSearchFilter('KK7959H')).toBe(
      'plate.ilike.%KK7959H%,location.ilike.%KK7959H%,notes_text.ilike.%KK7959H%'
    )
  })

  it('dokłada warunek daty gdy tekst wygląda na datę', () => {
    expect(buildSearchFilter('06.09.2026')).toContain('and(date.gte.2026-09-06,date.lte.2026-09-06)')
  })

  it('zwraca null dla pustego zapytania', () => {
    expect(buildSearchFilter('')).toBeNull()
    expect(buildSearchFilter('   ')).toBeNull()
  })

  it('usuwa znaki łamiące składnię filtra PostgREST', () => {
    const filter = buildSearchFilter('Kraków, ul. Karmelicka (parking)')
    expect(filter).not.toContain('(')
    expect(filter).not.toContain(')')
    // przecinki rozdzielają warunki — w wartości nie mogą wystąpić
    expect(filter.split(',')).toHaveLength(3)
  })
})
