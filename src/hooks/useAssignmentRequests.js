import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'

// Messages for the codes raised by create/resolve_assignment_request (migration 031)
const ERROR_MESSAGES = {
  REQUEST_ORDER_NOT_ACTIVE: 'Zlecenie nie jest już aktywne.',
  REQUEST_NOT_ASSIGNED: 'Kierowca nie jest już zapisany na to zlecenie.',
  REQUEST_INVALID_TARGET: 'Wybierz osobę, której chcesz przekazać zlecenie.',
  REQUEST_TARGET_ASSIGNED: 'Ta osoba jest już zapisana na to zlecenie.',
  REQUEST_ALREADY_PENDING: 'Prośba dla tego zlecenia już czeka na decyzję.',
  REQUEST_ALREADY_RESOLVED: 'Ktoś już rozpatrzył tę prośbę.',
  REQUEST_REASON_TOO_LONG: 'Powód może mieć najwyżej 200 znaków.',
  REQUEST_NOT_FOUND: 'Prośba nie istnieje.'
}

export function requestErrorMessage(error) {
  const code = Object.keys(ERROR_MESSAGES).find(c => error?.message?.includes(c))
  return code ? ERROR_MESSAGES[code] : 'Nie udało się wysłać prośby. Spróbuj ponownie.'
}

// The current driver's pending requests, keyed by order id
export function useAssignmentRequests(userId) {
  const [pendingByOrder, setPendingByOrder] = useState({})

  const fetchPending = useCallback(async () => {
    if (!userId) return
    const { data, error } = await supabase
      .from('assignment_requests')
      .select('id, order_id, type')
      .eq('requester_id', userId)
      .eq('status', 'pending')
    if (error) {
      console.error('Error fetching assignment requests:', error)
      return
    }
    const map = {}
    for (const r of data || []) map[r.order_id] = r
    setPendingByOrder(map)
  }, [userId])

  useEffect(() => {
    if (!userId) return undefined
    // Deferred so the effect body itself never sets state
    const initial = setTimeout(fetchPending, 0)

    const channel = supabase
      .channel(`assignment-requests-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'assignment_requests', filter: `requester_id=eq.${userId}` },
        () => fetchPending()
      )
      .subscribe()

    return () => {
      clearTimeout(initial)
      supabase.removeChannel(channel)
    }
  }, [userId, fetchPending])

  const createRequest = useCallback(async ({ orderId, type, targetUserId = null, reason = '' }) => {
    const { error } = await supabase.rpc('create_assignment_request', {
      p_order_id: orderId,
      p_type: type,
      p_target_user_id: type === 'transfer' ? targetUserId : null,
      p_reason: reason.trim() || null
    })
    if (error) {
      console.error('Error creating assignment request:', error)
      return { error: { message: requestErrorMessage(error) } }
    }
    fetchPending()
    return { error: null }
  }, [fetchPending])

  return { pendingByOrder, createRequest }
}
