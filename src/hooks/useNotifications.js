import { useState, useEffect, useCallback, useMemo } from 'react'
import { supabase } from '../lib/supabase'

const LIMIT = 50

// Admin inbox rows that carry a request to approve or reject, and where it lives
const REQUEST_SOURCES = {
  request_new: { table: 'assignment_requests', rpc: 'resolve_assignment_request' },
  unlock_request_new: { table: 'availability_unlock_requests', rpc: 'resolve_availability_unlock_request' }
}

export function isRequestNotification(n) {
  return n.type in REQUEST_SOURCES
}

// Inbox for the bell in the header. Rows are created by database triggers
// (migrations 030/031/033); the client only reads them and marks them as read.
export function useNotifications(userId, { isAdmin = false } = {}) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  // Status of requests referenced by admin rows: { [requestId]: 'pending' | 'approved' | 'rejected' }
  const [requestStatus, setRequestStatus] = useState({})

  const fetchRequestStatus = useCallback(async (rows) => {
    if (!isAdmin) return
    const results = await Promise.all(Object.entries(REQUEST_SOURCES).map(async ([type, { table }]) => {
      const ids = [...new Set(
        rows.filter(n => n.type === type).map(n => n.payload?.request_id).filter(Boolean)
      )]
      if (ids.length === 0) return []
      const { data, error } = await supabase.from(table).select('id, status').in('id', ids)
      if (error) {
        console.error(`Error fetching ${table} status:`, error)
        return []
      }
      return data || []
    }))
    const found = results.flat()
    if (found.length === 0) return
    setRequestStatus(prev => {
      const next = { ...prev }
      for (const r of found) next[r.id] = r.status
      return next
    })
  }, [isAdmin])

  const fetchNotifications = useCallback(async () => {
    if (!userId) return
    const { data, error } = await supabase
      .from('notifications')
      .select('id, type, order_id, payload, read_at, created_at, actor:profiles!notifications_actor_id_fkey(name)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(LIMIT)
    setLoading(false)
    if (error) {
      console.error('Error fetching notifications:', error)
      return
    }
    setItems(data || [])
    fetchRequestStatus(data || [])
  }, [userId, fetchRequestStatus])

  useEffect(() => {
    if (!userId) return undefined
    // Deferred so the effect body itself never sets state
    const initial = setTimeout(fetchNotifications, 0)

    const channel = supabase
      .channel(`notifications-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        () => fetchNotifications()
      )

    if (isAdmin) {
      for (const { table } of Object.values(REQUEST_SOURCES)) {
        channel.on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table },
          ({ new: row }) => setRequestStatus(prev => (row.id in prev ? { ...prev, [row.id]: row.status } : prev))
        )
      }
    }

    channel.subscribe()

    // Realtime drops in a backgrounded PWA — refetch when the app comes back
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchNotifications()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      clearTimeout(initial)
      document.removeEventListener('visibilitychange', onVisible)
      supabase.removeChannel(channel)
    }
  }, [userId, isAdmin, fetchNotifications])

  const unreadCount = useMemo(() => items.filter(n => !n.read_at).length, [items])

  const markRead = useCallback(async (id) => {
    const now = new Date().toISOString()
    setItems(prev => prev.map(n => (n.id === id && !n.read_at ? { ...n, read_at: now } : n)))
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: now })
      .eq('id', id)
      .is('read_at', null)
    if (error) console.error('Error marking notification as read:', error)
  }, [])

  const markAllRead = useCallback(async () => {
    if (!userId) return
    const now = new Date().toISOString()
    setItems(prev => prev.map(n => (n.read_at ? n : { ...n, read_at: now })))
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: now })
      .eq('user_id', userId)
      .is('read_at', null)
    if (error) console.error('Error marking notifications as read:', error)
  }, [userId])

  const resolveRequest = useCallback(async (notification, approve) => {
    const requestId = notification.payload?.request_id
    const { error } = await supabase.rpc(REQUEST_SOURCES[notification.type].rpc, {
      p_request_id: requestId,
      p_approve: approve
    })
    if (error) {
      // A stale row (someone else resolved it) still needs the fresh status
      fetchNotifications()
      return { error }
    }
    setRequestStatus(prev => ({ ...prev, [requestId]: approve ? 'approved' : 'rejected' }))
    return { error: null }
  }, [fetchNotifications])

  return { items, loading, unreadCount, requestStatus, markRead, markAllRead, resolveRequest, refresh: fetchNotifications }
}
