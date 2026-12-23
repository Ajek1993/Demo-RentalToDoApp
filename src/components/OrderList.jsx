import { useState, useMemo, useCallback, useRef, useEffect } from 'react'
import { useOrders } from '../hooks/useOrders'
import { supabase } from '../lib/supabase'
import { OrderCard } from './OrderCard'
import { OrderForm } from './OrderForm'
import { useAssignmentRequests } from '../hooks/useAssignmentRequests'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { useScrollLock } from '../hooks/useScrollLock'

function toLocalDateStr(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function groupOrdersByDate(orders) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayStr = toLocalDateStr(today)

  const tomorrow = new Date(today)
  tomorrow.setDate(today.getDate() + 1)
  const tomorrowStr = toLocalDateStr(tomorrow)

  const dayAfterTomorrow = new Date(today)
  dayAfterTomorrow.setDate(today.getDate() + 2)
  const dayAfterTomorrowStr = toLocalDateStr(dayAfterTomorrow)

  // Koniec bieżącego tygodnia = najbliższa niedziela (tydzień pon–nie)
  const dow = today.getDay() // 0=Nie, 1=Pon, …, 6=Sob
  const daysUntilSunday = dow === 0 ? 0 : 7 - dow
  const endOfThisWeek = new Date(today)
  endOfThisWeek.setDate(today.getDate() + daysUntilSunday)
  const endOfThisWeekStr = toLocalDateStr(endOfThisWeek)

  // Przyszły tydzień: pon po endOfThisWeek … +6 dni
  const startOfNextWeek = new Date(endOfThisWeek)
  startOfNextWeek.setDate(endOfThisWeek.getDate() + 1)
  const endOfNextWeek = new Date(startOfNextWeek)
  endOfNextWeek.setDate(startOfNextWeek.getDate() + 6)
  const endOfNextWeekStr = toLocalDateStr(endOfNextWeek)

  const groups = {
    overdue:          { label: 'Przeterminowane',   orders: [] },
    today:            { label: 'Dzisiaj',            orders: [] },
    tomorrow:         { label: 'Jutro',              orders: [] },
    dayAfterTomorrow: { label: 'Pojutrze',           orders: [] },
    thisWeek:         { label: 'Ten tydzień',        orders: [] },
    nextWeek:         { label: 'Przyszły tydzień',   orders: [] },
    later:            { label: 'Później',            orders: [] },
  }

  for (const order of orders) {
    const d = order.date
    if (!d || d < todayStr)            groups.overdue.orders.push(order)
    else if (d === todayStr)            groups.today.orders.push(order)
    else if (d === tomorrowStr)         groups.tomorrow.orders.push(order)
    else if (d === dayAfterTomorrowStr) groups.dayAfterTomorrow.orders.push(order)
    else if (d <= endOfThisWeekStr)     groups.thisWeek.orders.push(order)
    else if (d <= endOfNextWeekStr)     groups.nextWeek.orders.push(order)
    else                                groups.later.orders.push(order)
  }

  // Sortuj wewnątrz grup: date ASC, time ASC
  const sortFn = (a, b) => {
    if (a.date !== b.date) return (a.date || '').localeCompare(b.date || '')
    return (a.time || '').localeCompare(b.time || '')
  }
  for (const g of Object.values(groups)) g.orders.sort(sortFn)

  return groups
}

export function OrderList({
  currentUser,
  isAdmin,
  searchQuery,
  setSearchQuery,
  showOnlyMine,
  setShowOnlyMine,
  dateFrom,
  setDateFrom,
  dateTo,
  setDateTo,
  showFilters,
  setShowFilters,
  showSearch,
  setShowSearch,
  highlightOrderId,
  onHighlightConsumed
}) {
  const { orders, loading, myAssignedOrderIds, completedCount, completedHasMore, completedLoading, loadMoreCompleted, applyCompletedFilter, createOrder, updateOrder, deleteOrder, completeOrder, restoreOrder, permanentlyDeleteOrder, assignToOrder, unassignFromOrder, fetchAssignments, fetchOrderEdits } = useOrders()
  const isOnline = useOnlineStatus()
  const [allUsers, setAllUsers] = useState([])
  const [activeTab, setActiveTab] = useState('active')
  const [tabSwitching, setTabSwitching] = useState(false)
  const [showModal, setShowModal] = useState(false)
  const [modalMinimized, setModalMinimized] = useState(false)
  const { pendingByOrder, createRequest } = useAssignmentRequests(isAdmin ? null : currentUser?.id)
  const [editingOrder, setEditingOrder] = useState(null)
  // true: editingOrder is only the source of a duplicate, the form creates a new order
  const [isDuplicating, setIsDuplicating] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [orderToDelete, setOrderToDelete] = useState(null)
  const [deleteAssignments, setDeleteAssignments] = useState([])
  const [showCompleteConfirm, setShowCompleteConfirm] = useState(false)
  const [orderToComplete, setOrderToComplete] = useState(null)
  const [completeAssignments, setCompleteAssignments] = useState([])
  const [collapsedGroups, setCollapsedGroups] = useState(
    new Set(['overdue', 'tomorrow', 'dayAfterTomorrow', 'thisWeek', 'nextWeek', 'later'])
  )
  const searchInputRef = useRef(null)
  const mouseDownOnOverlay = useRef(false)

  useScrollLock((showModal && !modalMinimized) || showDeleteConfirm || showCompleteConfirm)

  useEffect(() => {
    supabase.from('profiles').select('id, name').order('name')
      .then(({ data }) => setAllUsers(data || []))
  }, [])

  useEffect(() => {
    if (showSearch && searchInputRef.current) {
      searchInputRef.current.focus()
    }
  }, [showSearch])

  // Zakładka "Zakończone" jest stronicowana, więc szukajka i filtry muszą trafić
  // do bazy — inaczej przeszukiwałyby tylko załadowaną stronę. Debounce, żeby nie
  // strzelać zapytaniem po każdej literze.
  useEffect(() => {
    if (activeTab !== 'completed') return
    const timer = setTimeout(() => {
      applyCompletedFilter({
        query: searchQuery,
        dateFrom,
        dateTo,
        onlyMine: showOnlyMine
      })
    }, searchQuery ? 350 : 0)
    return () => clearTimeout(timer)
  }, [activeTab, searchQuery, dateFrom, dateTo, showOnlyMine, applyCompletedFilter])

  const handleTabChange = useCallback((tab) => {
    if (tab === activeTab) return
    setTabSwitching(true)
    setActiveTab(tab)
    setTimeout(() => setTabSwitching(false), 500)
  }, [activeTab])

  const toggleGroup = useCallback((groupKey) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev)
      if (next.has(groupKey)) {
        next.delete(groupKey)
      } else {
        next.add(groupKey)
      }
      return next
    })
  }, [])

  const filteredOrders = useMemo(() => {
    let result = orders.filter(order => order.status === activeTab)

    // Zakończone przychodzą już przefiltrowane i posortowane z bazy (paginacja).
    // Powtórne filtrowanie lokalne gubiłoby wyniki spoza załadowanej strony.
    if (activeTab === 'completed') return result

    if (showOnlyMine) {
      result = result.filter(order => myAssignedOrderIds.has(order.id))
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase()
      result = result.filter(order => {
        const displayDate = order.date
          ? order.date.split('-').reverse().join('.')
          : ''
        return (
          (order.plate || '').toLowerCase().includes(q) ||
          (order.location || '').toLowerCase().includes(q) ||
          (order.notes || '').toLowerCase().includes(q) ||
          displayDate.includes(q)
        )
      })
    }
    if (dateFrom) {
      result = result.filter(order => order.date >= dateFrom)
    }
    if (dateTo) {
      result = result.filter(order => order.date <= dateTo)
    }
    const sortDir = activeTab === 'active' ? 1 : -1
    result.sort((a, b) => {
      if (a.date !== b.date) return sortDir * (a.date || '').localeCompare(b.date || '')
      return sortDir * (a.time || '').localeCompare(b.time || '')
    })
    return result
  }, [orders, activeTab, showOnlyMine, myAssignedOrderIds, searchQuery, dateFrom, dateTo])

  // Czy zakładka "Zakończone" jest zawężona (szukajka / zakres dat / moje)
  const hasCompletedFilter = Boolean(searchQuery.trim() || dateFrom || dateTo || showOnlyMine)

  const dateGroups = useMemo(() => {
    if (activeTab !== 'active') return null
    return groupOrdersByDate(filteredOrders)
  }, [filteredOrders, activeTab])

  // Deep link (bell, push): bring the card into view. Date groups other than
  // "Dzisiaj" start collapsed, so a card for tomorrow is not in the DOM until its
  // group opens. Each pass fixes one obstacle (tab, filters, collapsed group);
  // the state change re-runs the effect until the card exists and gets scrolled to.
  useEffect(() => {
    if (!highlightOrderId || loading || tabSwitching) return
    const el = document.getElementById(`order-card-${highlightOrderId}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      onHighlightConsumed?.()
      return
    }

    const target = orders.find(o => o.id === highlightOrderId)
    // Not loaded (yet) — wait for the next orders update
    if (!target) return

    /* eslint-disable react-hooks/set-state-in-effect */
    if (target.status !== activeTab) {
      setActiveTab(target.status)
      return
    }

    if (!filteredOrders.some(o => o.id === target.id)) {
      if (showOnlyMine) setShowOnlyMine(false)
      if (searchQuery) setSearchQuery('')
      if (dateFrom) setDateFrom('')
      if (dateTo) setDateTo('')
      return
    }

    if (dateGroups) {
      const groupKey = Object.keys(dateGroups).find(k => dateGroups[k].orders.some(o => o.id === target.id))
      if (groupKey && collapsedGroups.has(groupKey)) {
        setCollapsedGroups(prev => {
          const next = new Set(prev)
          next.delete(groupKey)
          return next
        })
      }
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [highlightOrderId, loading, tabSwitching, orders, activeTab, filteredOrders, dateGroups, collapsedGroups,
    showOnlyMine, setShowOnlyMine, searchQuery, setSearchQuery, dateFrom, setDateFrom, dateTo, setDateTo,
    onHighlightConsumed])

  const handleAddOrder = () => {
    setEditingOrder(null)
    setIsDuplicating(false)
    setModalMinimized(false)
    setShowModal(true)
  }

  const handleEditOrder = (order) => {
    setEditingOrder(order)
    setIsDuplicating(false)
    setModalMinimized(false)
    setShowModal(true)
  }

  const handleDuplicateOrder = (order) => {
    setEditingOrder(order)
    setIsDuplicating(true)
    setModalMinimized(false)
    setShowModal(true)
  }

  const handleCloseModal = () => {
    setShowModal(false)
    setModalMinimized(false)
    setEditingOrder(null)
    setIsDuplicating(false)
  }

  const handleMinimizeModal = () => {
    setShowModal(false)
    setModalMinimized(true)
  }

  const handleResumeDraft = () => {
    setModalMinimized(false)
    setShowModal(true)
  }

  const formTitle = !editingOrder ? 'Nowe zlecenie' : isDuplicating ? 'Duplikuj zlecenie' : 'Edytuj zlecenie'

  const handleSubmitOrder = async (formData) => {
    if (editingOrder && !isDuplicating) {
      await updateOrder(editingOrder.id, formData, editingOrder)
    } else {
      await createOrder(formData)
    }
    handleCloseModal()
  }

  const handleCompleteOrder = async (id) => {
    const { data: assignments } = await fetchAssignments(id)
    setOrderToComplete(id)
    setCompleteAssignments(assignments || [])
    setShowCompleteConfirm(true)
  }

  const handleConfirmComplete = async () => {
    if (orderToComplete) {
      await completeOrder(orderToComplete)
      setShowCompleteConfirm(false)
      setOrderToComplete(null)
      setCompleteAssignments([])
    }
  }

  const handleCancelComplete = () => {
    setShowCompleteConfirm(false)
    setOrderToComplete(null)
    setCompleteAssignments([])
  }

  const handleDeleteOrder = async (id) => {
    const { data: assignments } = await fetchAssignments(id)

    // Zawsze pokazuj modal potwierdzenia
    setOrderToDelete(id)
    setDeleteAssignments(assignments || [])
    setShowDeleteConfirm(true)
  }

  const handleConfirmDelete = async () => {
    if (orderToDelete) {
      await deleteOrder(orderToDelete)
      setShowDeleteConfirm(false)
      setOrderToDelete(null)
      setDeleteAssignments([])
    }
  }

  const handleCancelDelete = () => {
    setShowDeleteConfirm(false)
    setOrderToDelete(null)
    setDeleteAssignments([])
  }

  const handleRestoreOrder = async (id) => {
    await restoreOrder(id)
  }

  const handlePermanentlyDeleteOrder = async (id) => {
    await permanentlyDeleteOrder(id)
  }

  if (loading) {
    return (
      <div className="loading-container">
        <div className="spinner"></div>
        <p>Ładowanie zleceń...</p>
      </div>
    )
  }

  return (
    <div className="order-list-container">
      <div className="tabs" role="tablist" aria-label="Status zleceń">
        <button
          className={`tab ${activeTab === 'active' ? 'active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'active'}
          id="tab-active"
          onClick={() => handleTabChange('active')}
        >
          Aktywne ({orders.filter(o => o.status === 'active').length})
        </button>
        <button
          className={`tab ${activeTab === 'completed' ? 'active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'completed'}
          id="tab-completed"
          onClick={() => handleTabChange('completed')}
        >
          Zakończone ({completedCount})
        </button>
        <button
          className={`tab ${activeTab === 'deleted' ? 'active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'deleted'}
          id="tab-deleted"
          onClick={() => handleTabChange('deleted')}
        >
          Usunięte ({orders.filter(o => o.status === 'deleted').length})
        </button>
      </div>

      {/* Mobile only: toolbar with search & filters */}
      <div className="toolbar toolbar-mobile">
            <button
              className={`toolbar-icon-btn ${showFilters ? 'active' : ''} ${(showOnlyMine || dateFrom || dateTo) ? 'has-active-filter' : ''}`}
              onClick={() => setShowFilters(prev => !prev)}
              title="Filtry"
              aria-label="Pokaż filtry"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
            </button>
            {showSearch ? (
              <div className="search-wrapper search-expanded">
                <label htmlFor="order-search" className="sr-only">Szukaj zleceń</label>
                <input
                  id="order-search"
                  ref={searchInputRef}
                  type="text"
                  className="search-input"
                  placeholder="Szukaj..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onBlur={() => {
                    if (!searchQuery) setShowSearch(false)
                  }}
                />
                <button
                  className="search-clear"
                  onClick={() => { setSearchQuery(''); setShowSearch(false) }}
                  aria-label="Zamknij wyszukiwanie"
                >
                  ✕
                </button>
              </div>
            ) : (
              <button
                className={`toolbar-icon-btn ${searchQuery ? 'has-active-filter' : ''}`}
                onClick={() => setShowSearch(true)}
                title="Szukaj"
                style={{ marginLeft: 'auto' }}
                aria-label="Szukaj zleceń"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              </button>
            )}
          </div>

          {/* Mobile only: filter panel */}
          {showFilters && (
            <div className="filter-panel filter-panel-mobile">
              <button
                className={`filter-chip ${showOnlyMine ? 'active' : ''}`}
                aria-pressed={showOnlyMine}
                onClick={() => setShowOnlyMine(prev => !prev)}
              >
                Moje
              </button>
              <label htmlFor="filter-date-from" className="date-range-label">Od</label>
              <input
                id="filter-date-from"
                type="date"
                className="date-range-input"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
              <label htmlFor="filter-date-to" className="date-range-label">Do</label>
              <input
                id="filter-date-to"
                type="date"
                className="date-range-input"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
              {(dateFrom || dateTo) && (
                <button
                  className="filter-chip"
                  onClick={() => { setDateFrom(''); setDateTo('') }}
                  aria-label="Wyczyść filtr dat"
                >
                  ✕
                </button>
              )}
            </div>
          )}

          <div className="orders-container">
            {tabSwitching || (activeTab === 'completed' && completedLoading && filteredOrders.length === 0) ? (
              <div className="loading-container">
                <div className="spinner"></div>
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="empty-state">
                <p>
                  {activeTab === 'active' && (showOnlyMine ? 'Brak przypisanych do Ciebie zleceń' : 'Brak aktywnych zleceń')}
                  {activeTab === 'completed' && (hasCompletedFilter
                    ? 'Brak zakończonych zleceń pasujących do wyszukiwania'
                    : 'Brak zakończonych zleceń')}
                  {activeTab === 'deleted' && 'Brak usuniętych zleceń'}
                </p>
              </div>
            ) : dateGroups ? (
              Object.entries(dateGroups).map(([key, group]) => {
                if (group.orders.length === 0) return null
                const isCollapsed = collapsedGroups.has(key)
                return (
                  <section className={`date-group date-group-${key}`} key={key} aria-label={group.label}>
                    <button className={`date-group-header ${!isCollapsed ? 'expanded' : ''}`} aria-expanded={!isCollapsed} aria-controls={`date-group-body-${key}`} onClick={() => toggleGroup(key)}>
                      <span className={`chevron ${isCollapsed ? '' : 'open'}`}>›</span>
                      <span className="date-group-label">{group.label}</span>
                      <span className="date-group-count">{group.orders.length}</span>
                    </button>
                    {!isCollapsed && (
                      <div id={`date-group-body-${key}`} className="date-group-body">
                        {group.orders.map(order => (
                          <OrderCard
                            key={order.id}
                            order={order}
                            currentUserId={currentUser?.id}
                            isAdmin={isAdmin}
                            onEdit={handleEditOrder}
                            onDuplicate={isAdmin ? handleDuplicateOrder : undefined}
                            onComplete={handleCompleteOrder}
                            onDelete={handleDeleteOrder}
                            onRestore={handleRestoreOrder}
                            onPermanentlyDelete={handlePermanentlyDeleteOrder}
                            onAssign={assignToOrder}
                            onUnassign={unassignFromOrder}
                            fetchAssignments={fetchAssignments}
                            fetchOrderEdits={fetchOrderEdits}
                            allUsers={allUsers}
                            pendingRequest={pendingByOrder[order.id]}
                            onCreateRequest={isAdmin ? undefined : createRequest}
                            autoOpen={highlightOrderId === order.id}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                )
              })
            ) : (
              filteredOrders.map(order => (
                <OrderCard
                  key={order.id}
                  order={order}
                  currentUserId={currentUser?.id}
                  isAdmin={isAdmin}
                  onEdit={handleEditOrder}
                  onDuplicate={isAdmin ? handleDuplicateOrder : undefined}
                  onComplete={handleCompleteOrder}
                  onDelete={handleDeleteOrder}
                  onRestore={handleRestoreOrder}
                  onPermanentlyDelete={handlePermanentlyDeleteOrder}
                  onAssign={assignToOrder}
                  onUnassign={unassignFromOrder}
                  fetchAssignments={fetchAssignments}
                  fetchOrderEdits={fetchOrderEdits}
                  allUsers={allUsers}
                  pendingRequest={pendingByOrder[order.id]}
                  onCreateRequest={isAdmin ? undefined : createRequest}
                  autoOpen={highlightOrderId === order.id}
                />
              ))
            )}

            {/* Zakończone ładują się porcjami po 50 — reszta historii jest w bazie
                i dostępna przez wyszukiwarkę oraz filtr dat */}
            {activeTab === 'completed' && filteredOrders.length > 0 && (
              <div className="load-more-row">
                {completedHasMore ? (
                  <button
                    className="btn-load-more"
                    onClick={loadMoreCompleted}
                    disabled={completedLoading || !isOnline}
                  >
                    {completedLoading ? 'Ładowanie…' : 'Pokaż starsze'}
                  </button>
                ) : (
                  <span className="load-more-info">
                    {hasCompletedFilter
                      ? `Znaleziono: ${filteredOrders.length}`
                      : 'To wszystkie zakończone zlecenia'}
                  </span>
                )}
              </div>
            )}
          </div>

          <button className="fab" onClick={handleAddOrder} title="Dodaj zlecenie" aria-label="Dodaj nowe zlecenie" disabled={!isOnline}>
        +
      </button>

      {(showModal || modalMinimized) && (
        <div
          className="modal-overlay"
          style={modalMinimized ? { display: 'none' } : undefined}
          onMouseDown={(e) => { mouseDownOnOverlay.current = e.target === e.currentTarget }}
          onClick={(e) => { if (e.target === e.currentTarget && mouseDownOnOverlay.current) handleMinimizeModal() }}
        >
          <div className="modal-content" role="dialog" aria-modal="true" aria-label={formTitle} onClick={(e) => e.stopPropagation()}>
            <button className="modal-close-btn" onClick={handleCloseModal} aria-label="Zamknij formularz">✕</button>
            <h2>{formTitle}</h2>
            <OrderForm
              key={editingOrder ? `${isDuplicating ? 'dup' : 'edit'}-${editingOrder.id}` : 'new'}
              onSubmit={handleSubmitOrder}
              initialData={editingOrder}
              isDuplicate={isDuplicating}
              onCancel={handleCloseModal}
              isAdmin={isAdmin}
            />
          </div>
        </div>
      )}

      {modalMinimized && (
        <div className="draft-resume-banner" onClick={handleResumeDraft}>
          <span>📝 {!editingOrder ? 'Nowe zlecenie' : isDuplicating ? `Duplikujesz ${editingOrder.plate}` : `Edytujesz ${editingOrder.plate}`} – kliknij, aby kontynuować</span>
          <button
            className="draft-discard-btn"
            onClick={(e) => { e.stopPropagation(); handleCloseModal() }}
            aria-label="Odrzuć szkic"
          >
            ✕
          </button>
        </div>
      )}

      {showDeleteConfirm && (
        <div
          className="modal-overlay"
          onMouseDown={(e) => { mouseDownOnOverlay.current = e.target === e.currentTarget }}
          onClick={(e) => { if (e.target === e.currentTarget && mouseDownOnOverlay.current) handleCancelDelete() }}
        >
          <div className="modal-content" role="dialog" aria-modal="true" aria-label="Potwierdzenie usunięcia" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close-btn" onClick={handleCancelDelete} aria-label="Zamknij">✕</button>
            <h2>Potwierdzenie usunięcia</h2>
            <p>
              {deleteAssignments.length > 0 ? (
                <>
                  To zlecenie jest przypisane do:{' '}
                  <strong>
                    {deleteAssignments[0]?.user_profile?.name || 'Nieznany'}
                  </strong>
                  . Czy na pewno chcesz je usunąć?
                </>
              ) : (
                'Czy na pewno chcesz usunąć to zlecenie?'
              )}
            </p>
            <div className="modal-actions">
              <button onClick={handleCancelDelete} className="btn-secondary">
                Anuluj
              </button>
              <button onClick={handleConfirmDelete} className="btn-danger">
                {deleteAssignments.length > 0 ? 'Usuń mimo to' : 'Usuń'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCompleteConfirm && (
        <div
          className="modal-overlay"
          onMouseDown={(e) => { mouseDownOnOverlay.current = e.target === e.currentTarget }}
          onClick={(e) => { if (e.target === e.currentTarget && mouseDownOnOverlay.current) handleCancelComplete() }}
        >
          <div className="modal-content" role="dialog" aria-modal="true" aria-label="Potwierdzenie zakończenia" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close-btn" onClick={handleCancelComplete} aria-label="Zamknij">✕</button>
            <h2>Potwierdzenie zakończenia</h2>
            <p>
              {completeAssignments.filter(a => !a.unassigned_at).length > 0 ? (
                <>
                  Zlecenie zostanie przypisane do:{' '}
                  <strong>
                    {completeAssignments.filter(a => !a.unassigned_at)[0]?.user_profile?.name || 'Nieznany'}
                  </strong>
                  . Czy na pewno chcesz zakończyć?
                </>
              ) : (
                'Brak przypisanych osób - kurs nie zostanie utworzony. Kontynuować?'
              )}
            </p>
            <div className="modal-actions">
              <button onClick={handleCancelComplete} className="btn-secondary">
                Anuluj
              </button>
              <button onClick={handleConfirmComplete} className="btn-success">
                Zakończ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
