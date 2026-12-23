import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useOrders } from '../hooks/useOrders'
import { mockSupabase, mockQueryBuilder, resetMocks } from './mocks/supabase'

// Fabryka mocka jest hoistowana ponad importy, więc moduł z mockami ładujemy
// dynamicznie — inaczej vitest wywala się na TDZ ("Cannot access ... before initialization").
vi.mock('../lib/supabase', async () => {
  const mocks = await import('./mocks/supabase')
  return { supabase: mocks.mockSupabase }
})

// Builder tabeli `orders` świadomy statusu: hook pobiera aktywne+usunięte jednym
// zapytaniem (.in('status', ...)) i zakończone osobnym (.eq('status','completed')).
function ordersBuilder({ live = [], completed = [], serverMaxRows = 1000 }) {
  let rows = live
  const builder = mockQueryBuilder({ data: live, error: null })
  const origEq = builder.eq
  builder.eq = vi.fn((column, value) => {
    if (column === 'status' && value === 'completed') rows = completed
    return origEq(column, value)
  })
  builder.range = vi.fn(async (from, to) => ({
    data: rows.slice(from, Math.min(to + 1, from + serverMaxRows)),
    error: null,
  }))
  // Zapytanie bez .range() dostaje tylko pierwszą stronę — po cichu, bez błędu
  builder.then = (onFulfilled, onRejected) =>
    Promise.resolve({ data: rows.slice(0, serverMaxRows), error: null }).then(onFulfilled, onRejected)
  return builder
}

describe('useOrders', () => {
  beforeEach(() => {
    resetMocks()
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-123' } },
    })
  })

  it('should initialize with loading state and empty orders', () => {
    mockSupabase.from.mockImplementation(() => mockQueryBuilder({ data: [], error: null }))

    const { result } = renderHook(() => useOrders())

    expect(result.current.loading).toBe(true)
    expect(Array.isArray(result.current.orders)).toBe(true)
  })

  it('should fetch orders successfully', async () => {
    const mockOrders = [
      {
        id: '1',
        plate: 'ABC123',
        date: '2026-02-26',
        location: 'Kraków',
        status: 'active',
        created_by: 'user-123',
      },
      {
        id: '2',
        plate: 'XYZ789',
        date: '2026-02-27',
        location: 'Warszawa',
        status: 'active',
        created_by: 'user-456',
      },
    ]

    mockSupabase.from.mockImplementation(table =>
      table === 'orders'
        ? ordersBuilder({ live: mockOrders })
        : mockQueryBuilder({ data: [], error: null })
    )

    const { result } = renderHook(() => useOrders())

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })

    expect(result.current.orders).toHaveLength(2)
  })

  it('should handle order fetch error', async () => {
    mockSupabase.from.mockImplementation(() =>
      mockQueryBuilder({ data: null, error: { message: 'Database error' } })
    )

    const { result } = renderHook(() => useOrders())

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })

    expect(result.current.orders).toHaveLength(0)
  })

  it('pobiera przypisania z paginacją, gdy jest ich więcej niż limit Max rows', async () => {
    // Zlecenie, którego przypisanie leży POZA pierwszą stroną (1000 wierszy).
    // Bez paginacji karta pokazywałaby "Nieprzydzielone" mimo wpisu w bazie.
    const orders = [{ id: 'order-nowe', status: 'active', plate: 'KK1234A' }]
    const assignments = [
      ...Array.from({ length: 1200 }, (_, i) => ({
        order_id: `stare-${i}`,
        user_id: `driver-${i}`,
        assigned_at: '2026-01-01T00:00:00Z',
        unassigned_at: null,
        user_profile: { id: `driver-${i}`, name: `Kierowca ${i}` },
      })),
      {
        order_id: 'order-nowe',
        user_id: 'user-123',
        assigned_at: '2026-09-06T10:00:00Z',
        unassigned_at: null,
        user_profile: { id: 'user-123', name: 'Maria Galus' },
      },
    ]

    // Serwer z limitem 1000 wierszy na zapytanie — tak działa Supabase (Max rows)
    mockSupabase.from.mockImplementation(table => {
      if (table === 'orders') return ordersBuilder({ live: orders })
      if (table === 'assignments') return ordersBuilder({ live: assignments })
      return ordersBuilder({})
    })

    const { result } = renderHook(() => useOrders())

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })

    await waitFor(() => {
      expect(result.current.orders[0]?.active_assignments).toHaveLength(1)
    })
    expect(result.current.orders[0].active_assignments[0].user_profile.name).toBe('Maria Galus')
  })

  it('ładuje zakończone zlecenia stronami i doładowuje kolejną porcję', async () => {
    const completed = Array.from({ length: 120 }, (_, i) => ({
      id: `done-${i}`,
      status: 'completed',
      plate: `KK${1000 + i}`,
      date: '2026-01-01',
    }))

    mockSupabase.from.mockImplementation(table =>
      table === 'orders'
        ? ordersBuilder({ live: [], completed })
        : mockQueryBuilder({ data: [], error: null })
    )

    const { result } = renderHook(() => useOrders())

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })

    // pierwsza strona = 50 pozycji, reszta czeka w bazie
    expect(result.current.orders).toHaveLength(50)
    expect(result.current.completedHasMore).toBe(true)

    await act(async () => {
      await result.current.loadMoreCompleted()
    })

    expect(result.current.orders).toHaveLength(100)
    expect(result.current.completedHasMore).toBe(true)
  })

  it('wyszukiwanie w zakończonych pyta bazę, a nie tylko załadowaną stronę', async () => {
    const completed = Array.from({ length: 120 }, (_, i) => ({
      id: `done-${i}`,
      status: 'completed',
      plate: `KK${1000 + i}`,
      date: '2026-01-01',
    }))
    // Zlecenie sprzed lat — leży daleko poza pierwszą stroną
    const stareZlecenie = {
      id: 'stare-2019',
      status: 'completed',
      plate: 'KK0001X',
      date: '2019-03-15',
    }

    let lastFilter = null
    mockSupabase.from.mockImplementation(table => {
      if (table !== 'orders') return mockQueryBuilder({ data: [], error: null })
      const builder = ordersBuilder({ live: [], completed })
      // Gdy zapytanie niesie filtr .or(...), serwer zwraca dopasowane zlecenie
      builder.or = vi.fn(filter => {
        lastFilter = filter
        builder.range = vi.fn(async () => ({ data: [stareZlecenie], error: null }))
        return builder
      })
      return builder
    })

    const { result } = renderHook(() => useOrders())

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })
    expect(result.current.orders).toHaveLength(50)

    await act(async () => {
      await result.current.applyCompletedFilter({ query: 'KK0001X', dateFrom: '', dateTo: '', onlyMine: false })
    })

    expect(lastFilter).toContain('plate.ilike.%KK0001X%')
    expect(result.current.orders).toHaveLength(1)
    expect(result.current.orders[0].id).toBe('stare-2019')
    expect(result.current.completedHasMore).toBe(false)
  })

  it('should create order with valid data', async () => {
    const newOrder = {
      plate: 'NEW123',
      date: '2026-02-28',
      time: '10:00',
      location: 'Gdańsk',
      notes: 'Test order',
    }

    mockSupabase.from.mockImplementation(table =>
      table === 'orders'
        ? mockQueryBuilder({ data: { id: '999', ...newOrder }, error: null })
        : mockQueryBuilder({ data: [], error: null })
    )

    const { result } = renderHook(() => useOrders())

    await act(async () => {
      await result.current.createOrder(newOrder)
    })

    expect(mockSupabase.from).toHaveBeenCalledWith('orders')
  })
})
