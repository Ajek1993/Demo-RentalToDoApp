import { useState, useEffect, useRef } from 'react'
import { toast } from 'react-hot-toast'
import { useNotifications, isRequestNotification } from '../hooks/useNotifications'
import { requestErrorMessage } from '../hooks/useAssignmentRequests'

const FIELD_LABELS = {
  plate: 'rejestracja',
  date: 'data',
  time: 'godzina',
  location: 'adres',
  insurance_company: 'OC',
  is_one_way: 'w jedną stronę',
  is_assistance: 'assistance'
}

function formatDate(value) {
  if (!value) return ''
  const [, m, d] = String(value).split('-')
  return d && m ? `${d}.${m}` : String(value)
}

const WEEKDAYS = ['Ndz', 'Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob']

// "Śr 04.12" for an availability day ('YYYY-MM-DD')
function formatDay(value) {
  if (!value) return ''
  const [y, m, d] = String(value).split('-').map(Number)
  const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()]
  return [weekday, formatDate(value)].filter(Boolean).join(' ')
}

function formatTime(value) {
  return value ? String(value).slice(0, 5) : ''
}

function formatWhen(payload) {
  return [formatDate(payload.date), formatTime(payload.time)].filter(Boolean).join(' ')
}

function formatAgo(iso) {
  const diffMin = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (diffMin < 1) return 'teraz'
  if (diffMin < 60) return `${diffMin} min temu`
  const diffH = Math.round(diffMin / 60)
  if (diffH < 24) return `${diffH} godz. temu`
  const d = new Date(iso)
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`
}

// "godzina 10:00→11:30, adres, notatka"
function describeChanges(payload) {
  const parts = Object.entries(payload.changes || {}).map(([field, pair]) => {
    const label = FIELD_LABELS[field] || field
    const [oldVal, newVal] = Array.isArray(pair) ? pair : []
    if (field === 'date') return `${label} ${formatDate(oldVal)}→${formatDate(newVal)}`
    if (field === 'time') return `${label} ${formatTime(oldVal) || '—'}→${formatTime(newVal) || '—'}`
    return label
  })
  if (payload.notes_changed) parts.push('notatka')
  return parts.join(', ') || 'zmiany w zleceniu'
}

function describe(n) {
  const p = n.payload || {}
  switch (n.type) {
    case 'order_created':
      return { icon: '+', tone: 'new', title: [p.plate, formatWhen(p)].filter(Boolean).join(' · '), detail: p.location }
    case 'order_edited':
      return { icon: '✎', tone: 'edit', title: p.plate, detail: describeChanges(p) }
    case 'request_new':
      return {
        icon: '⇄',
        tone: 'request',
        title: p.request_type === 'transfer'
          ? `${p.requester_name} → ${p.target_name} · ${p.plate}`
          : `${p.requester_name} prosi o wypisanie · ${p.plate}`,
        detail: [formatWhen(p), p.reason ? `„${p.reason}”` : ''].filter(Boolean).join(' · ')
      }
    case 'request_resolved':
      if (p.role === 'target') {
        return { icon: '⇄', tone: 'approved', title: `Przekazano Ci ${p.plate}`, detail: `od: ${p.requester_name} · ${formatWhen(p)}` }
      }
      return {
        icon: p.approved ? '✓' : '✕',
        tone: p.approved ? 'approved' : 'rejected',
        title: `${p.request_type === 'transfer' ? 'Przekazanie' : 'Wypisanie'} ${p.approved ? 'zaakceptowane' : 'odrzucone'} · ${p.plate}`,
        detail: p.request_type === 'transfer' && p.target_name ? `dla: ${p.target_name}` : formatWhen(p)
      }
    case 'unlock_request_new':
      return {
        icon: '🔓',
        tone: 'request',
        title: `${p.requester_name} prosi o odblokowanie dyspozycyjności`,
        detail: [formatDay(p.date), p.reason ? `„${p.reason}”` : ''].filter(Boolean).join(' · ')
      }
    case 'unlock_request_resolved':
      return {
        icon: p.approved ? '✓' : '✕',
        tone: p.approved ? 'approved' : 'rejected',
        title: `Odblokowanie dyspozycyjności ${p.approved ? 'zaakceptowane' : 'odrzucone'} · ${formatDay(p.date)}`,
        detail: p.approved ? 'Możesz uzupełnić ten dzień od nowa' : 'Wpis na ten dzień zostaje bez zmian'
      }
    default:
      return { icon: '•', tone: 'new', title: p.plate || 'Powiadomienie', detail: '' }
  }
}

const STATUS_TEXT = { approved: 'Zaakceptowano', rejected: 'Odrzucono' }

export function NotificationBell({ userId, isAdmin, isOnline, onOpenOrder, onOpenAvailability }) {
  const { items, loading, unreadCount, requestStatus, markRead, markAllRead, resolveRequest, refresh } =
    useNotifications(userId, { isAdmin })
  const [open, setOpen] = useState(false)
  const [busyRequest, setBusyRequest] = useState(null)
  const wrapperRef = useRef(null)
  const buttonRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onPointer = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const handleOpenItem = (n) => {
    markRead(n.id)
    if (n.order_id) {
      onOpenOrder(n.order_id)
      setOpen(false)
    } else if (n.type.startsWith('unlock_request') && onOpenAvailability) {
      onOpenAvailability()
      setOpen(false)
    }
  }

  const togglePanel = () => {
    // Realtime drops events, so a request someone else already resolved could
    // still offer Accept/Reject — refetch every time the panel opens
    if (!open) refresh()
    setOpen(v => !v)
  }

  const handleResolve = async (n, approve) => {
    const requestId = n.payload?.request_id
    setBusyRequest(requestId)
    const { error } = await resolveRequest(n, approve)
    setBusyRequest(null)
    if (error) {
      toast.error(requestErrorMessage(error))
      return
    }
    markRead(n.id)
    toast.success(approve ? 'Prośba zaakceptowana' : 'Prośba odrzucona')
  }

  const badge = unreadCount > 9 ? '9+' : String(unreadCount)

  return (
    <div className="notif-wrapper" ref={wrapperRef}>
      <button
        ref={buttonRef}
        onClick={togglePanel}
        className="btn-icon notif-trigger"
        title="Powiadomienia"
        aria-label={unreadCount ? `Powiadomienia, nieprzeczytane: ${unreadCount}` : 'Powiadomienia'}
        aria-expanded={open}
        aria-controls="notif-panel"
      >
        <span aria-hidden="true">🔔</span>
        {unreadCount > 0 && <span className="notif-badge" aria-hidden="true">{badge}</span>}
      </button>

      {open && (
        <div id="notif-panel" className="notif-panel" role="region" aria-label="Powiadomienia">
          <div className="notif-head">
            <h2 className="notif-heading">Powiadomienia</h2>
            {unreadCount > 0 && (
              <button className="notif-mark-all" onClick={markAllRead}>
                Oznacz wszystkie jako przeczytane
              </button>
            )}
          </div>

          {loading ? (
            <p className="notif-empty">Ładowanie…</p>
          ) : items.length === 0 ? (
            <p className="notif-empty">Brak powiadomień. Pojawią się tu nowe zlecenia i zmiany w Twoich zleceniach.</p>
          ) : (
            <ul className="notif-list">
              {items.map(n => {
                const d = describe(n)
                const requestId = n.payload?.request_id
                const status = isRequestNotification(n) ? (requestStatus[requestId] || 'pending') : null
                const canResolve = isAdmin && status === 'pending'
                return (
                  <li key={n.id} className="notif-item" data-unread={!n.read_at || undefined} data-tone={d.tone}>
                    <button className="notif-row" onClick={() => handleOpenItem(n)}>
                      <span className="notif-icon" aria-hidden="true">{d.icon}</span>
                      <span className="notif-text">
                        <span className="notif-title">{d.title}</span>
                        {d.detail && <span className="notif-detail">{d.detail}</span>}
                        <span className="notif-meta">
                          {[n.actor?.name, formatAgo(n.created_at)].filter(Boolean).join(', ')}
                        </span>
                      </span>
                    </button>
                    {canResolve && (
                      <div className="notif-actions">
                        <button
                          className="btn-compact btn-success"
                          onClick={() => handleResolve(n, true)}
                          disabled={!isOnline || busyRequest === requestId}
                        >
                          Akceptuj
                        </button>
                        <button
                          className="btn-compact btn-secondary"
                          onClick={() => handleResolve(n, false)}
                          disabled={!isOnline || busyRequest === requestId}
                        >
                          Odrzuć
                        </button>
                      </div>
                    )}
                    {status && status !== 'pending' && (
                      <span className="notif-status" data-status={status}>{STATUS_TEXT[status]}</span>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
