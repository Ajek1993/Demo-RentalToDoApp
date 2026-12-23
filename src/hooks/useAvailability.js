import { useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'

// Messages for the codes raised by create_availability_unlock_request (migration 033)
const UNLOCK_ERROR_MESSAGES = {
  UNLOCK_REASON_TOO_LONG: 'Powód może mieć najwyżej 200 znaków.',
  UNLOCK_DATE_PAST: 'Nie można prosić o odblokowanie dnia z przeszłości.',
  UNLOCK_DAY_NOT_LOCKED: 'Ten dzień nie jest zapisany — możesz go po prostu uzupełnić.',
  UNLOCK_ALREADY_PENDING: 'Prośba o ten dzień już czeka na decyzję.'
}

export function unlockErrorMessage(error) {
  const code = Object.keys(UNLOCK_ERROR_MESSAGES).find(c => error?.message?.includes(c))
  return code ? UNLOCK_ERROR_MESSAGES[code] : 'Nie udało się wysłać prośby. Spróbuj ponownie.'
}

export function useAvailability() {
  const [loading, setLoading] = useState(false)

  // Pobierz dyspozycyjność jednego usera na cały tydzień (7 dat)
  const fetchMyWeek = useCallback(async (dates) => {
    try {
      setLoading(true)
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return {}

      const { data, error } = await supabase
        .from('availability')
        .select('*')
        .eq('user_id', user.id)
        .in('date', dates)
        .order('start_time', { ascending: true })

      if (error) throw error

      // Grupuj po dacie
      const byDate = {}
      for (const d of dates) {
        byDate[d] = []
      }
      for (const row of (data || [])) {
        if (!byDate[row.date]) byDate[row.date] = []
        byDate[row.date].push(row)
      }
      return byDate
    } catch (error) {
      console.error('Error fetching availability:', error)
      return {}
    } finally {
      setLoading(false)
    }
  }, [])

  // Save a day once: the server refuses a day that already has rows
  const saveDaySlots = useCallback(async (date, slots) => {
    // slots: [{ is_full_day, is_unavailable, start_time, end_time }]
    try {
      const rows = slots.map(s => ({
        is_full_day: s.is_full_day || false,
        is_unavailable: s.is_unavailable || false,
        start_time: (s.is_full_day || s.is_unavailable) ? null : s.start_time,
        end_time: (s.is_full_day || s.is_unavailable) ? null : s.end_time
      }))

      const { error } = await supabase.rpc('save_availability_day', {
        p_date: date,
        p_slots: rows
      })

      if (error) throw error
      return { error: null, locked: false }
    } catch (error) {
      console.error('Error saving availability:', error)
      return { error, locked: Boolean(error.message?.includes('AVAILABILITY_DAY_LOCKED')) }
    }
  }, [])

  // Admin only: remove a user's entry for a day so they can fill it in again
  const unlockDay = useCallback(async (userId, date) => {
    try {
      const { error } = await supabase.rpc('unlock_availability_day', {
        p_user_id: userId,
        p_date: date
      })

      if (error) throw error
      return { error: null }
    } catch (error) {
      console.error('Error unlocking availability:', error)
      return { error }
    }
  }, [])

  // The current user's pending unlock requests for the given dates: Set of 'YYYY-MM-DD'
  const fetchMyPendingUnlocks = useCallback(async (dates) => {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return new Set()

      const { data, error } = await supabase
        .from('availability_unlock_requests')
        .select('date')
        .eq('user_id', user.id)
        .eq('status', 'pending')
        .in('date', dates)

      if (error) throw error
      return new Set((data || []).map(r => r.date))
    } catch (error) {
      console.error('Error fetching unlock requests:', error)
      return new Set()
    }
  }, [])

  // Driver: ask an admin to unlock a saved day (migration 033)
  const requestUnlock = useCallback(async (date, reason = '') => {
    const { error } = await supabase.rpc('create_availability_unlock_request', {
      p_date: date,
      p_reason: reason.trim() || null
    })
    if (error) {
      console.error('Error requesting unlock:', error)
      return { error: { message: unlockErrorMessage(error) } }
    }
    return { error: null }
  }, [])

  // Pobierz dyspozycyjność WSZYSTKICH userów na dany dzień (do podglądu w OrderForm)
  const fetchDateAvailability = useCallback(async (date) => {
    try {
      if (!date) return []

      const { data, error } = await supabase
        .from('availability')
        .select(`
          *,
          profile:profiles!availability_user_id_fkey(id, name)
        `)
        .eq('date', date)
        .order('start_time', { ascending: true })

      if (error) throw error

      // Grupuj po userze
      const byUser = {}
      for (const row of (data || [])) {
        const uid = row.user_id
        if (!byUser[uid]) {
          byUser[uid] = {
            userId: uid,
            name: row.profile?.name || 'Nieznany',
            slots: []
          }
        }
        byUser[uid].slots.push(row)
      }

      // Konwertuj na tablicę posortowaną po nazwie
      return Object.values(byUser).sort((a, b) => a.name.localeCompare(b.name))
    } catch (error) {
      console.error('Error fetching date availability:', error)
      return []
    }
  }, [])

  return {
    loading,
    fetchMyWeek,
    saveDaySlots,
    unlockDay,
    fetchMyPendingUnlocks,
    requestUnlock,
    fetchDateAvailability
  }
}
