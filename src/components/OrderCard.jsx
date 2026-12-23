import { useState, useEffect, useRef, memo, useCallback, useMemo } from 'react'
import { AssignmentHistory } from './AssignmentHistory'
import { RequestChangeModal } from './RequestChangeModal'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { useScrollLock } from '../hooks/useScrollLock'
import { findVehicleByPlate } from '../lib/vehicleService'
import { getMapsUrl } from '../lib/mapsLink'
import { NotesText } from './NotesText'

function MapPinIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"
      />
    </svg>
  )
}

function isIOS() {
  return /iP(hone|ad|od)/.test(navigator.userAgent) ||
    // iPadOS 13+ raportuje się jako MacIntel z ekranem dotykowym
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

// Pobranie pliku (fallback) — trafia do aplikacji Pliki, skąd można wydrukować
function downloadDocument(url, filename) {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

// Otwiera / drukuje dokument OC.
// iOS w trybie PWA (standalone) pokazuje PDF tylko jako podgląd bez opcji druku — dlatego
// używamy Web Share z plikiem, co otwiera systemowy arkusz z opcją Drukuj / AirPrint.
// Desktop / Android: zwykłe otwarcie w nowej karcie (druk z przeglądarki).
async function openDocument(url, filename) {
  if (isIOS()) {
    try {
      const res = await fetch(url)
      const blob = await res.blob()
      const file = new File([blob], filename, { type: 'application/pdf' })
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] })
        return
      }
      downloadDocument(url, filename)
      return
    } catch (err) {
      if (err?.name === 'AbortError') return // użytkownik zamknął arkusz udostępniania
      downloadDocument(url, filename)
      return
    }
  }
  window.open(url, '_blank', 'noopener')
}

export const OrderCard = memo(function OrderCard({ order, currentUserId, isAdmin, onEdit, onDuplicate, onComplete, onDelete, onRestore, onPermanentlyDelete, onAssign, onUnassign, fetchAssignments, fetchOrderEdits, allUsers, pendingRequest, onCreateRequest, autoOpen = false }) {
  const isOnline = useOnlineStatus()
  // Pełna lista przypisań dla panelu historii (aktywni + wypisani) — ładowana leniwie.
  // Seed aktywnymi z danych hurtowych, by panel historii od razu coś pokazał.
  const [assignments, setAssignments] = useState(() => order.active_assignments ?? [])
  const [edits, setEdits] = useState([])
  const [showAssignDropdown, setShowAssignDropdown] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [showActionsModal, setShowActionsModal] = useState(false)
  const [showSidePanel, setShowSidePanel] = useState(false)
  const [sidePanelHistory, setSidePanelHistory] = useState(false)
  const [vehicleModel, setVehicleModel] = useState('')
  const [showAssignConfirm, setShowAssignConfirm] = useState(false)
  const [showUnassignOtherConfirm, setShowUnassignOtherConfirm] = useState(false)
  const [unassignOtherTarget, setUnassignOtherTarget] = useState(null)
  const [showPermanentDeleteConfirm, setShowPermanentDeleteConfirm] = useState(false)
  const [showRequestModal, setShowRequestModal] = useState(false)
  const mouseDownOnOverlay = useRef(false)
  const mapsUrl = useMemo(() => getMapsUrl(order.location), [order.location])

  useScrollLock(showActionsModal || showAssignConfirm || showUnassignOtherConfirm || showPermanentDeleteConfirm || showSidePanel)

  // Doładowanie pełnej historii (przypisania aktywni + wypisani oraz edycje) na żądanie.
  // Jedna karta naraz (po kliknięciu użytkownika) → brak burstu zapytań.
  const loadFullHistory = useCallback(async () => {
    const [aRes, eRes] = await Promise.all([
      fetchAssignments(order.id),
      fetchOrderEdits(order.id)
    ])
    // Nie nadpisuj dobrych danych pustą listą przy błędzie zapytania.
    if (!aRes.error) setAssignments(aRes.data)
    if (!eRes.error) setEdits(eRes.data)
  }, [order.id, fetchAssignments, fetchOrderEdits])

  // Deep link: auto-otwórz modal akcji, gdy autoOpen przełączy się na true.
  // Stan dostosowany w trakcie renderu (zamiast efektu) — bez dodatkowego renderu.
  // Na desktopie (>= 640px) modalu akcji nie ma (patrz handleCardClick),
  // więc tam tylko podświetlamy kartę, do której OrderList przewija widok.
  const [prevAutoOpen, setPrevAutoOpen] = useState(false)
  const [flash, setFlash] = useState(false)
  if (autoOpen !== prevAutoOpen) {
    setPrevAutoOpen(autoOpen)
    if (autoOpen) {
      if (window.innerWidth >= 640) setFlash(true)
      else setShowActionsModal(true)
    }
  }

  // Leniwe ładowanie pełnej historii dopiero po otwarciu panelu historii / bocznego —
  // w handlerze kliknięcia, nie w efekcie.
  const toggleHistory = () => {
    if (!showHistory) loadFullHistory()
    setShowHistory(!showHistory)
  }

  const toggleSidePanelHistory = () => {
    if (!sidePanelHistory) loadFullHistory()
    setSidePanelHistory(!sidePanelHistory)
  }

  // Model auta pobierany dopiero po otwarciu panelu bocznego, nie dla każdej karty.
  useEffect(() => {
    if (!showSidePanel) return
    let cancelled = false
    findVehicleByPlate(order.plate).then((model) => {
      if (!cancelled) setVehicleModel(model || '')
    })
    return () => { cancelled = true }
  }, [showSidePanel, order.plate])

  // Aktywne przypisania pochodzą z danych hurtowych (order.active_assignments), aktualizowanych
  // centralnie przez realtime w useOrders — karta nie tworzy własnego kanału ani nie odpala
  // zapytań na starcie (to eliminowało burst i migotanie przy przełączaniu zakładek).
  const activeAssignments = order.active_assignments ?? []

  // Czy jest jakakolwiek historia do pokazania (ikona 📜) — na podstawie liczników z zapytania
  // hurtowego, bez pobierania pełnych danych per karta.
  const hasHistory =
    activeAssignments.length > 0 ||
    (order.assignments_count ?? 0) > 0 ||
    (order.edits_count ?? 0) > 0

  const isCurrentUserAssigned = activeAssignments.some(a => a.user_id === currentUserId)

  const handleRequestAssignSelf = () => {
    // Sprawdź czy nie przekroczono limitu 10 osób
    if (activeAssignments.length >= 10) {
      alert('Maksymalna liczba przypisanych osób to 10')
      return
    }
    setShowAssignConfirm(true)
  }

  const handleConfirmAssignSelf = async () => {
    const result = await onAssign(order.id, currentUserId, currentUserId)
    if (result?.error) {
      alert(result.error.message || 'Błąd przypisania')
      setShowAssignConfirm(false)
      return
    }
    if (showHistory || sidePanelHistory) await loadFullHistory()
    setShowAssignConfirm(false)
    setShowActionsModal(false)
  }

  const handleUnassignSelf = async () => {
    const result = await onUnassign(order.id, currentUserId, currentUserId)
    if (result?.error) {
      alert(result.error.message || 'Błąd wypisania')
      return
    }
    if (showHistory || sidePanelHistory) await loadFullHistory()
  }

  const handleUnassignOther = (userId, userName) => {
    setUnassignOtherTarget({ userId, userName })
    setShowUnassignOtherConfirm(true)
  }

  const handleConfirmUnassignOther = async () => {
    if (unassignOtherTarget) {
      await onUnassign(order.id, unassignOtherTarget.userId, currentUserId)
      // Panel historii jest otwarty (stąd akcja) — odśwież pełną listę, by osoba
      // przeszła do sekcji "Wypisani".
      await loadFullHistory()
    }
    setShowUnassignOtherConfirm(false)
    setUnassignOtherTarget(null)
  }

  const handleCancelUnassignOther = () => {
    setShowUnassignOtherConfirm(false)
    setUnassignOtherTarget(null)
  }

  const handleAssignOther = async (userId) => {
    // Sprawdź czy nie przekroczono limitu 10 osób
    if (activeAssignments.length >= 10) {
      alert('Maksymalna liczba przypisanych osób to 10')
      return
    }
    const result = await onAssign(order.id, userId, currentUserId)
    if (result?.error) {
      alert(result.error.message || 'Błąd przypisania')
      return
    }
    if (showHistory || sidePanelHistory) await loadFullHistory()
    setShowAssignDropdown(false)
    setShowActionsModal(false)
  }

  const availableUsers = allUsers
    .filter(user => !activeAssignments.some(a => a.user_id === user.id))
    .sort((a, b) => {
      const surnameA = (a.name || '').split(' ').slice(1).join(' ') || a.name || ''
      const surnameB = (b.name || '').split(' ').slice(1).join(' ') || b.name || ''
      return surnameA.localeCompare(surnameB, 'pl')
    })

  const isMaxAssignmentsReached = activeAssignments.length >= 10

  const renderAssignmentButtons = (variant = 'card') => {
    if (order.status !== 'active') return null

    const wrapperClass = variant === 'modal' ? 'modal-assignment-actions' : 'assignment-actions-compact'

    return (
      <div className={wrapperClass}>
        {isCurrentUserAssigned ? (
          isAdmin ? (
            <button
              onClick={(e) => {
                e.stopPropagation()
                handleUnassignSelf()
              }}
              className="btn-compact btn-danger"
              disabled={!isOnline}
              title="Wypisz się z tego zlecenia (admin)"
            >
              Wypisz się
            </button>
          ) : pendingRequest ? (
            <button
              className="btn-compact btn-secondary"
              disabled
              title="Prośba czeka na decyzję administratora"
            >
              ⏳ Prośba wysłana
            </button>
          ) : onCreateRequest ? (
            <button
              onClick={(e) => {
                e.stopPropagation()
                setShowActionsModal(false)
                setShowRequestModal(true)
              }}
              className="btn-compact btn-secondary"
              disabled={!isOnline}
              title="Poproś o wypisanie lub przekazanie zlecenia"
              aria-haspopup="dialog"
            >
              ✓ Zapisano ▾
            </button>
          ) : (
            <button
              className="btn-compact btn-secondary"
              disabled
              title="Jesteś zapisany na to zlecenie"
            >
              ✓ Zapisano
            </button>
          )
        ) : (
          <button
            onClick={(e) => {
              e.stopPropagation()
              handleRequestAssignSelf()
            }}
            className="btn-compact btn-primary"
            disabled={isMaxAssignmentsReached || !isOnline}
          >
            Zapisz się
          </button>
        )}

        <div className="assign-other-dropdown">
          <button
            onClick={(e) => {
              e.stopPropagation()
              setShowAssignDropdown(!showAssignDropdown)
            }}
            className="btn-compact btn-secondary"
            disabled={availableUsers.length === 0 || isMaxAssignmentsReached || !isOnline}
            title={isMaxAssignmentsReached ? 'Osiągnięto maksymalną liczbę przypisanych (10)' : ''}
            aria-expanded={showAssignDropdown}
            aria-haspopup="true"
          >
            Przypisz
          </button>

          {showAssignDropdown && availableUsers.length > 0 && (
            <div className="dropdown-menu" role="menu" onClick={(e) => e.stopPropagation()}>
              {availableUsers.map(user => (
                <button
                  key={user.id}
                  onClick={(e) => {
                    e.stopPropagation()
                    handleAssignOther(user.id)
                  }}
                  className="dropdown-item"
                  role="menuitem"
                >
                  {user.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }

  const handleCardClick = (e) => {
    // Nie otwieraj modalu na desktop (>= 640px)
    if (window.innerWidth >= 640) {
      return
    }

    // Nie otwieraj modalu jeśli kliknięto w przycisk lub dropdown
    if (e.target.closest('button') || e.target.closest('a') || e.target.closest('.assign-other-dropdown')) {
      return
    }
    setShowActionsModal(true)
  }

  const handleActionClick = (action) => {
    setShowActionsModal(false)
    action()
  }

  const formatDate = (date) => {
    return new Date(date).toLocaleDateString('pl-PL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    })
  }

  const formatTime = (time) => {
    if (!time) return null
    return time.substring(0, 5)
  }

  const formatCreatedAt = (createdAt) => {
    const d = new Date(createdAt)
    const time = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
    const date = d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' })
    return `${time} dnia ${date}`
  }

  return (
    <>
      <article
        id={`order-card-${order.id}`}
        className={`order-card status-${order.status}${flash ? ' order-card-flash' : ''}`}
        onClick={handleCardClick}
        onAnimationEnd={(e) => {
          if (e.animationName === 'order-card-flash') setFlash(false)
        }}
      >
        <div className="order-top-row">
            {activeAssignments.length > 0 && activeAssignments[0] ? (
              <span className="first-assigned-badge">
                {activeAssignments[0].user_profile?.name || 'Nieznany'}
              </span>
            ) : (
              <span className="unassigned-badge">Nieprzydzielone</span>
            )}
            <div className="top-row-icons">
              {hasHistory && (
                <button
                  className="btn-history-icon"
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleHistory()
                  }}
                  title="Historia"
                  aria-label="Historia przypisań"
                >
                  📜
                  {activeAssignments.length > 0 && (
                    <span className="history-badge">{activeAssignments.length}</span>
                  )}
                </button>
              )}
              {order.insurance_company && (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    openDocument(`/insurance/${order.insurance_company}.pdf`, `OC-${order.insurance_company}.pdf`)
                  }}
                  className="btn-icon btn-print-oc"
                  title={`Drukuj OC - ${order.insurance_company}`}
                  aria-label={`Drukuj dokument OC ${order.insurance_company}`}
                >
                  🖨️
                </button>
              )}
              <button
                className="btn-notes-info"
                onClick={(e) => {
                  e.stopPropagation()
                  setShowSidePanel(!showSidePanel)
                }}
                title="Informacje o zleceniu"
                aria-label="Pokaż informacje o zleceniu"
              >
                i
              </button>
            </div>
          </div>

        <div className="order-main-row">
        <div className="order-info">
          <span className="order-date">{formatDate(order.date)}</span>
          {order.time && (
            <>
              <span className="order-time">{formatTime(order.time)}</span>
              <span className="order-separator">•</span>
            </>
          )}
          <span className="order-plate">{order.plate}</span>
          {order.insurance_company && (
            <span className="insurance-badge">{order.insurance_company}</span>
          )}
          {order.is_assistance && (
            <span className="assistance-badge" title="Assistance">ASS</span>
          )}
          <span className="order-separator">•</span>
          <span className="order-location">{order.location}</span>
          {mapsUrl && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="maps-link"
              title="Otwórz w Mapach Google"
              aria-label={`Otwórz w Mapach Google: ${order.location}`}
              onClick={(e) => e.stopPropagation()}
            >
              <MapPinIcon />
            </a>
          )}
        </div>

        <div className="order-actions">
          {order.status === 'active' && renderAssignmentButtons()}
          {order.status === 'active' && (
            <>
              <button onClick={() => onComplete(order.id)} className="btn-complete btn-success" disabled={!isOnline}>
                Zakończ
              </button>
              <button onClick={() => onEdit(order)} className="btn-icon btn-secondary" title="Edytuj" aria-label="Edytuj zlecenie" disabled={!isOnline}>
                ✏️
              </button>
              {onDuplicate && (
                <button onClick={() => onDuplicate(order)} className="btn-icon btn-duplicate" title="Duplikuj" aria-label="Duplikuj zlecenie" disabled={!isOnline}>
                  ⧉
                </button>
              )}
              <button onClick={() => onDelete(order.id)} className="btn-icon btn-danger" title="Usuń" aria-label="Usuń zlecenie" disabled={!isOnline}>
                ✕
              </button>
            </>
          )}

          {order.status === 'completed' && (
            <>
              {onDuplicate && (
                <button onClick={() => onDuplicate(order)} className="btn-icon btn-duplicate" title="Duplikuj" aria-label="Duplikuj zlecenie" disabled={!isOnline}>
                  ⧉
                </button>
              )}
              <button onClick={() => onRestore(order.id)} className="btn-icon btn-primary" title="Przywróć" aria-label="Przywróć zlecenie" disabled={!isOnline}>
                ↶
              </button>
              <button onClick={() => onDelete(order.id)} className="btn-icon btn-danger" title="Usuń" aria-label="Usuń zlecenie" disabled={!isOnline}>
                ✕
              </button>
            </>
          )}

          {order.status === 'deleted' && (
            <>
              <button onClick={() => onRestore(order.id)} className="btn-icon btn-primary" title="Przywróć" aria-label="Przywróć zlecenie" disabled={!isOnline}>
                ↶
              </button>
              {isAdmin && (
                <button onClick={() => setShowPermanentDeleteConfirm(true)} className="btn-icon btn-danger" title="Usuń na stałe" aria-label="Usuń zlecenie na stałe" disabled={!isOnline}>
                  🗑️
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {showSidePanel && (
        <div className="side-panel-overlay" onClick={() => setShowSidePanel(false)}>
          <div className="side-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Informacje o zleceniu">
            <div className="side-panel-header">
              <div className="side-panel-title">
                <div>{order.plate} — {formatDate(order.date)}</div>
                <div className="side-panel-subtitle">
                  {order.location}
                  {vehicleModel && ` · ${vehicleModel}`}
                </div>
              </div>
              <button className="side-panel-close" onClick={() => setShowSidePanel(false)} aria-label="Zamknij">✕</button>
            </div>
            <div className="side-panel-body">
              {order.notes && (
                <div className="side-panel-notes">
                  <h4>Notatki</h4>
                  <p><NotesText text={order.notes} /></p>
                </div>
              )}
              {hasHistory && (
                <div className="side-panel-history">
                  <button
                    className="side-panel-history-toggle"
                    onClick={toggleSidePanelHistory}
                    aria-expanded={sidePanelHistory}
                  >
                    📜 Historia przypisań
                    <span className="side-panel-chevron">{sidePanelHistory ? '▲' : '▼'}</span>
                  </button>
                  {sidePanelHistory && (
                    <AssignmentHistory
                      assignments={assignments}
                      currentUserId={currentUserId}
                      edits={edits}
                      onUnassignOther={isAdmin && order.status === 'active' ? handleUnassignOther : undefined}
                      orderId={order.id}
                      isOnline={isOnline}
                    />
                  )}
                </div>
              )}
            </div>
            {order.created_by_profile && (
              <div className="side-panel-footer">
                Dodane przez {order.created_by_profile.name} o {formatCreatedAt(order.created_at)}
              </div>
            )}
          </div>
        </div>
      )}

      {order.status === 'active' && (
        <div className="assignment-section" onClick={(e) => e.stopPropagation()}>
          {renderAssignmentButtons()}
        </div>
      )}

      {showHistory && hasHistory && (
        <div className="assignment-history-section" onClick={(e) => e.stopPropagation()}>
          <AssignmentHistory
            assignments={assignments}
            currentUserId={currentUserId}
            edits={edits}
            onUnassignOther={isAdmin && order.status === 'active' ? handleUnassignOther : undefined}
            orderId={order.id}
            isOnline={isOnline}
          />
        </div>
      )}
    </article>

    {showActionsModal && (
      <div
        className="modal-overlay"
        onMouseDown={(e) => { mouseDownOnOverlay.current = e.target === e.currentTarget }}
        onClick={(e) => { if (e.target === e.currentTarget && mouseDownOnOverlay.current) setShowActionsModal(false) }}
      >
        <div className="modal-content modal-actions-menu" role="dialog" aria-modal="true" aria-label="Akcje zlecenia" onClick={(e) => e.stopPropagation()}>
          <button className="modal-close-btn" onClick={() => setShowActionsModal(false)} aria-label="Zamknij">✕</button>
          <div className="modal-assignment-header">
            <div className="modal-header-top-row">
              <span className="modal-date-time">
                {formatDate(order.date)}
                {order.time && ` ${formatTime(order.time)}`}
                {' — '}
                {order.plate}
              </span>
            </div>
            <div className="modal-header-location">
              {order.location}
            </div>
            {mapsUrl && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="modal-maps-link"
              >
                <MapPinIcon /> Nawiguj w Mapach Google
              </a>
            )}
          </div>

          <div className="modal-assignment-buttons">
            {renderAssignmentButtons('modal')}
          </div>

          <div className="modal-actions-list">
            {order.status === 'active' && (
              <>
                <button
                  onClick={() => handleActionClick(() => onComplete(order.id))}
                  className="modal-action-item btn-success"
                  disabled={!isOnline}
                >
                  ✓ Zakończ zlecenie
                </button>
                <button
                  onClick={() => handleActionClick(() => onEdit(order))}
                  className="modal-action-item btn-secondary"
                  disabled={!isOnline}
                >
                  ✏️ Edytuj
                </button>
                {onDuplicate && (
                  <button
                    onClick={() => handleActionClick(() => onDuplicate(order))}
                    className="modal-action-item btn-secondary"
                    disabled={!isOnline}
                  >
                    ⧉ Duplikuj
                  </button>
                )}
                <button
                  onClick={() => handleActionClick(() => onDelete(order.id))}
                  className="modal-action-item btn-danger"
                  disabled={!isOnline}
                >
                  ✕ Usuń
                </button>
              </>
            )}
            {order.insurance_company && (
              <button
                onClick={() => handleActionClick(() => openDocument(`/insurance/${order.insurance_company}.pdf`, `OC-${order.insurance_company}.pdf`))}
                className="modal-action-item btn-print-oc-modal"
              >
                🖨️ Drukuj OC ({order.insurance_company})
              </button>
            )}

            {order.status === 'completed' && (
              <>
                {onDuplicate && (
                  <button
                    onClick={() => handleActionClick(() => onDuplicate(order))}
                    className="modal-action-item btn-secondary"
                    disabled={!isOnline}
                  >
                    ⧉ Duplikuj
                  </button>
                )}
                <button
                  onClick={() => handleActionClick(() => onRestore(order.id))}
                  className="modal-action-item btn-primary"
                  disabled={!isOnline}
                >
                  ↶ Przywróć do aktywnych
                </button>
                <button
                  onClick={() => handleActionClick(() => onDelete(order.id))}
                  className="modal-action-item btn-danger"
                  disabled={!isOnline}
                >
                  ✕ Usuń
                </button>
              </>
            )}

            {order.status === 'deleted' && (
              <>
                <button
                  onClick={() => handleActionClick(() => onRestore(order.id))}
                  className="modal-action-item btn-primary"
                  disabled={!isOnline}
                >
                  ↶ Przywróć do aktywnych
                </button>
                {isAdmin && (
                  <button
                    onClick={() => {
                      setShowActionsModal(false)
                      setShowPermanentDeleteConfirm(true)
                    }}
                    className="modal-action-item btn-danger"
                    disabled={!isOnline}
                  >
                    🗑️ Usuń na stałe
                  </button>
                )}
              </>
            )}

            <button
              onClick={() => setShowActionsModal(false)}
              className="modal-action-item btn-secondary"
            >
              Anuluj
            </button>
            {order.notes && (
              <p className="modal-order-notes"><NotesText text={order.notes} /></p>
            )}
            {order.created_by_profile && (
              <p className="modal-creator-info">
                Dodane przez {order.created_by_profile.name} o {formatCreatedAt(order.created_at)}
              </p>
            )}
          </div>
        </div>
      </div>
    )}

    {showAssignConfirm && (
      <div
        className="modal-overlay"
        onMouseDown={(e) => { mouseDownOnOverlay.current = e.target === e.currentTarget }}
        onClick={(e) => { if (e.target === e.currentTarget && mouseDownOnOverlay.current) setShowAssignConfirm(false) }}
      >
        <div className="modal-content" role="dialog" aria-modal="true" aria-label="Potwierdzenie zapisania" onClick={(e) => e.stopPropagation()}>
          <button className="modal-close-btn" onClick={() => setShowAssignConfirm(false)} aria-label="Zamknij">✕</button>
          <h2>Potwierdzenie zapisania</h2>
          <p>Czy na pewno chcesz zapisać się na zlecenie <strong>{order.plate}</strong> ({formatDate(order.date)})?</p>
          <p style={{ color: '#dc2626', fontSize: '0.9em' }}>Po zapisaniu wypisać się lub przekazać zlecenie możesz tylko za zgodą administratora.</p>
          <div className="modal-actions">
            <button onClick={() => setShowAssignConfirm(false)} className="btn-secondary">
              Anuluj
            </button>
            <button onClick={handleConfirmAssignSelf} className="btn-primary">
              Zapisz się
            </button>
          </div>
        </div>
      </div>
    )}

    {showUnassignOtherConfirm && unassignOtherTarget && (
      <div
        className="modal-overlay"
        onMouseDown={(e) => { mouseDownOnOverlay.current = e.target === e.currentTarget }}
        onClick={(e) => { if (e.target === e.currentTarget && mouseDownOnOverlay.current) handleCancelUnassignOther() }}
      >
        <div className="modal-content" role="dialog" aria-modal="true" aria-label="Potwierdzenie wypisania osoby" onClick={(e) => e.stopPropagation()}>
          <button className="modal-close-btn" onClick={handleCancelUnassignOther} aria-label="Zamknij">✕</button>
          <h2>Wypisanie z zlecenia</h2>
          <p>Czy na pewno chcesz wypisać <strong>{unassignOtherTarget.userName}</strong> z tego zlecenia?</p>
          <div className="modal-actions">
            <button onClick={handleCancelUnassignOther} className="btn-secondary">
              Anuluj
            </button>
            <button onClick={handleConfirmUnassignOther} className="btn-danger">
              Wypisz
            </button>
          </div>
        </div>
      </div>
    )}

    {showPermanentDeleteConfirm && (
      <div
        className="modal-overlay"
        onMouseDown={(e) => { mouseDownOnOverlay.current = e.target === e.currentTarget }}
        onClick={(e) => { if (e.target === e.currentTarget && mouseDownOnOverlay.current) setShowPermanentDeleteConfirm(false) }}
      >
        <div className="modal-content" role="dialog" aria-modal="true" aria-label="Trwałe usunięcie zlecenia" onClick={(e) => e.stopPropagation()}>
          <button className="modal-close-btn" onClick={() => setShowPermanentDeleteConfirm(false)} aria-label="Zamknij">✕</button>
          <h2>Trwałe usunięcie</h2>
          <p>Czy na pewno chcesz <strong>na stałe</strong> usunąć zlecenie <strong>{order.plate}</strong>?</p>
          <p style={{ color: '#dc2626', fontSize: '0.9em' }}>Ta operacja jest nieodwracalna - zlecenie i cała jego historia zostaną usunięte z bazy danych.</p>
          <div className="modal-actions">
            <button onClick={() => setShowPermanentDeleteConfirm(false)} className="btn-secondary">
              Anuluj
            </button>
            <button
              onClick={() => {
                onPermanentlyDelete(order.id)
                setShowPermanentDeleteConfirm(false)
              }}
              className="btn-danger"
            >
              Usuń na stałe
            </button>
          </div>
        </div>
      </div>
    )}
    {showRequestModal && (
      <RequestChangeModal
        order={order}
        colleagues={availableUsers}
        onSubmit={({ type, targetUserId, reason }) =>
          onCreateRequest({ orderId: order.id, type, targetUserId, reason })}
        onClose={() => setShowRequestModal(false)}
      />
    )}
    </>
  )
})
