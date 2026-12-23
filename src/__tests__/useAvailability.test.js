import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useAvailability } from '../hooks/useAvailability'
import { mockSupabase, mockSupabaseFrom, mockQueryBuilder, resetMocks } from './mocks/supabase'

vi.mock('../lib/supabase', async () => {
  const mocks = await import('./mocks/supabase')
  return { supabase: mocks.mockSupabase }
})

describe('useAvailability', () => {
  beforeEach(() => {
    resetMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('saves a day through the RPC with normalized slots', async () => {
    mockSupabase.rpc.mockResolvedValue({ error: null })
    const { result } = renderHook(() => useAvailability())

    const response = await result.current.saveDaySlots('2026-11-09', [
      { is_full_day: true, start_time: '', end_time: '' },
      { start_time: '08:00', end_time: '12:00' },
    ])

    expect(response).toEqual({ error: null, locked: false })
    expect(mockSupabaseFrom).not.toHaveBeenCalled()
    expect(mockSupabase.rpc).toHaveBeenCalledWith('save_availability_day', {
      p_date: '2026-11-09',
      p_slots: [
        { is_full_day: true, is_unavailable: false, start_time: null, end_time: null },
        { is_full_day: false, is_unavailable: false, start_time: '08:00', end_time: '12:00' },
      ],
    })
  })

  it('reports a locked day', async () => {
    mockSupabase.rpc.mockResolvedValue({ error: { message: 'AVAILABILITY_DAY_LOCKED' } })
    const { result } = renderHook(() => useAvailability())

    const response = await result.current.saveDaySlots('2026-11-09', [{ is_unavailable: true }])

    expect(response.locked).toBe(true)
    expect(response.error).toBeTruthy()
  })

  it('does not treat other save errors as a lock', async () => {
    mockSupabase.rpc.mockResolvedValue({ error: { message: 'network' } })
    const { result } = renderHook(() => useAvailability())

    const response = await result.current.saveDaySlots('2026-11-09', [{ is_unavailable: true }])

    expect(response.locked).toBe(false)
    expect(response.error).toBeTruthy()
  })

  it('unlocks a day through the RPC', async () => {
    mockSupabase.rpc.mockResolvedValue({ error: null })
    const { result } = renderHook(() => useAvailability())

    const response = await result.current.unlockDay('user-1', '2026-11-09')

    expect(response).toEqual({ error: null })
    expect(mockSupabase.rpc).toHaveBeenCalledWith('unlock_availability_day', {
      p_user_id: 'user-1',
      p_date: '2026-11-09',
    })
  })

  it('returns the unlock error', async () => {
    mockSupabase.rpc.mockResolvedValue({ error: { message: 'Admin role required' } })
    const { result } = renderHook(() => useAvailability())

    const response = await result.current.unlockDay('user-1', '2026-11-09')

    expect(response.error).toEqual({ message: 'Admin role required' })
  })

  it('includes userId when grouping a date by person', async () => {
    mockSupabaseFrom.mockImplementation(() => mockQueryBuilder({
      data: [
        { user_id: 'user-1', profile: { name: 'Anna' }, is_full_day: true },
        { user_id: 'user-2', profile: { name: 'Bartek' }, is_unavailable: true },
      ],
      error: null,
    }))
    const { result } = renderHook(() => useAvailability())

    const people = await result.current.fetchDateAvailability('2026-11-09')

    expect(people.map(p => p.userId)).toEqual(['user-1', 'user-2'])
  })
})
