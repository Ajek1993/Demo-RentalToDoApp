import { describe, it, expect, vi } from 'vitest'
import { fetchAllRows } from '../lib/fetchAllRows'

// Udaje serwer PostgREST z limitem "Max rows" — .range() nigdy nie zwróci
// więcej wierszy niż serverMaxRows, nawet jeśli poprosimy o większy zakres.
function fakeTable(rows, serverMaxRows = 1000) {
  const range = vi.fn(async (from, to) => ({
    data: rows.slice(from, Math.min(to + 1, from + serverMaxRows)),
    error: null
  }))
  return { buildQuery: () => ({ range }), range }
}

describe('fetchAllRows', () => {
  it('zwraca wszystkie wiersze mimo limitu Max rows na serwerze', async () => {
    const rows = Array.from({ length: 2350 }, (_, i) => ({ id: i }))
    const { buildQuery } = fakeTable(rows, 1000)

    const { data, error } = await fetchAllRows(buildQuery)

    expect(error).toBeNull()
    expect(data).toHaveLength(2350)
    expect(data[0].id).toBe(0)
    expect(data.at(-1).id).toBe(2349)
  })

  it('działa gdy serwerowy limit jest mniejszy niż rozmiar strony', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => ({ id: i }))
    const { buildQuery } = fakeTable(rows, 300)

    const { data } = await fetchAllRows(buildQuery, { pageSize: 1000 })

    expect(data).toHaveLength(1200)
  })

  it('robi jedno zapytanie o dane gdy tabela mieści się na stronie', async () => {
    const rows = [{ id: 1 }, { id: 2 }]
    const { buildQuery, range } = fakeTable(rows)

    const { data } = await fetchAllRows(buildQuery)

    expect(data).toHaveLength(2)
    // pierwsza strona z danymi + jedna pusta kończąca pętlę
    expect(range).toHaveBeenCalledTimes(2)
  })

  it('zwraca błąd i dotychczasowe dane gdy zapytanie zawiedzie', async () => {
    const range = vi.fn(async () => ({ data: null, error: { message: 'boom' } }))

    const { data, error } = await fetchAllRows(() => ({ range }))

    expect(error).toEqual({ message: 'boom' })
    expect(data).toEqual([])
  })

  it('nie pobiera w nieskończoność (limit maxRows)', async () => {
    const rows = Array.from({ length: 5000 }, (_, i) => ({ id: i }))
    const { buildQuery } = fakeTable(rows, 1000)

    const { data } = await fetchAllRows(buildQuery, { pageSize: 1000, maxRows: 2000 })

    expect(data).toHaveLength(2000)
  })
})
