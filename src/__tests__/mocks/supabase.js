import { vi } from 'vitest'

export const mockSupabaseAuth = {
  getUser: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
}

const CHAIN_METHODS = [
  'select', 'insert', 'update', 'delete', 'upsert',
  'eq', 'neq', 'is', 'in', 'gte', 'lte', 'not', 'or',
  'order', 'limit',
]

// Builder udający zapytanie PostgREST.
// - można go awaitować bezpośrednio (chain bez .range())
// - .range(from, ...) zwraca wynik dla pierwszej strony i pustą listę dla kolejnych,
//   dzięki czemu paginacja z fetchAllRows kończy się po jednej stronie
export function mockQueryBuilder(result = { data: [], error: null }) {
  const builder = {}
  CHAIN_METHODS.forEach(method => {
    builder[method] = vi.fn(() => builder)
  })
  builder.single = vi.fn().mockResolvedValue(result)
  builder.maybeSingle = vi.fn().mockResolvedValue(result)
  // .range() zawsze oddaje listę — zapytania stronicowane operują na tablicach
  builder.range = vi.fn(async (from = 0) => {
    if (from !== 0) return { data: [], error: null }
    return {
      data: Array.isArray(result.data) ? result.data : [],
      error: result.error ?? null,
    }
  })
  builder.then = (onFulfilled, onRejected) =>
    Promise.resolve(result).then(onFulfilled, onRejected)
  return builder
}

export const mockSupabaseFrom = vi.fn(() => mockQueryBuilder())

export const mockSupabase = {
  auth: mockSupabaseAuth,
  from: mockSupabaseFrom,
  rpc: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
}

export function resetMocks() {
  Object.values(mockSupabaseAuth).forEach(fn => fn.mockReset())
  mockSupabaseAuth.getSession.mockResolvedValue({ data: { session: null }, error: null })
  mockSupabaseAuth.onAuthStateChange.mockReturnValue({
    data: { subscription: { unsubscribe: vi.fn() } },
  })
  mockSupabaseFrom.mockReset()
  mockSupabaseFrom.mockImplementation(() => mockQueryBuilder())
  mockSupabase.channel.mockReset()
  mockSupabase.channel.mockImplementation(() => ({
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis(),
  }))
  mockSupabase.removeChannel.mockReset()
  mockSupabase.rpc.mockReset()
}
