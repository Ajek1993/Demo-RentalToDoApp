import { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import toast from 'react-hot-toast'
import { calculatePriceAsync } from '../lib/priceCalculator'
import { fetchAllRows } from '../lib/fetchAllRows'
import { buildSearchFilter } from '../lib/orderSearch'
import { showDemoDelivery } from '../lib/demo-notices'
import { withDecryptedNotes, withDecryptedChanges } from '../lib/orderNotes'

// Ile zakończonych zleceń ładujemy na raz ("Pokaż starsze" dokłada kolejną porcję)
const COMPLETED_PAGE_SIZE = 50

// Ile zleceń naraz pytamy o przypisania (krótki URL, mały wynik)
const ASSIGNMENT_CHUNK = 50

// notes_text — odszyfrowana notatka (computed field w bazie, patrz lib/orderNotes.js)
const ORDER_SELECT = `
  *,
  notes_text,
  created_by_profile:profiles!orders_created_by_fkey(id, name),
  assignments_count:assignments(count),
  edits_count:order_edits(count)
`

// Zapytanie o zakończone zlecenia: filtry (szukajka, zakres dat, "moje") liczone
// przez bazę, więc obejmują CAŁĄ historię, a nie tylko załadowaną stronę.
function buildCompletedQuery(filter = {}, userId = null) {
  const onlyMine = Boolean(filter.onlyMine && userId)

  // Filtr "moje" przez złączenie wewnętrzne — inaczej trzeba by wysyłać setki id w URL
  const select = onlyMine
    ? `${ORDER_SELECT}, mine:assignments!inner(user_id)`
    : ORDER_SELECT

  let query = supabase.from('orders').select(select).eq('status', 'completed')

  if (onlyMine) {
    query = query.eq('mine.user_id', userId).is('mine.unassigned_at', null)
  }
  if (filter.dateFrom) query = query.gte('date', filter.dateFrom)
  if (filter.dateTo) query = query.lte('date', filter.dateTo)

  const search = buildSearchFilter(filter.query)
  if (search) query = query.or(search)

  // Najnowsze na górze; id jako ostatni klucz daje stabilny podział na strony
  return query
    .order('date', { ascending: false })
    .order('time', { ascending: false, nullsFirst: false })
    .order('id', { ascending: false })
}

const EMPTY_COMPLETED_FILTER = { query: '', dateFrom: '', dateTo: '', onlyMine: false }

export function useOrders() {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [myAssignedOrderIds, setMyAssignedOrderIds] = useState(new Set())
  const [completedCount, setCompletedCount] = useState(0)
  const [completedHasMore, setCompletedHasMore] = useState(false)
  const [completedLoading, setCompletedLoading] = useState(false)
  const channelRef = useRef(null)
  const currentUserIdRef = useRef(null)
  // Ile zakończonych zleceń jest już załadowanych i z jakim filtrem — w refach,
  // bo czyta je fetchOrders wołane z realtime i po każdej mutacji
  const completedLoadedRef = useRef(0)
  const completedFilterRef = useRef(EMPTY_COMPLETED_FILTER)
  const completedLoadingRef = useRef(false)

  // Pobierz ID aktualnego użytkownika
  useEffect(() => {
    async function getUserId() {
      const { data: { user } } = await supabase.auth.getUser()
      currentUserIdRef.current = user?.id
      if (user?.id) {
        fetchMyAssignments(user.id)
      }
    }
    getUserId()
  }, [])

  const fetchMyAssignments = useCallback(async (userId) => {
    const uid = userId || currentUserIdRef.current
    if (!uid) return
    try {
      // Paginacja — bez niej limit "Max rows" (domyślnie 1000) obciąłby listę
      // i filtr "moje zlecenia" gubiłby najnowsze przypisania.
      const { data, error } = await fetchAllRows(() =>
        supabase
          .from('assignments')
          .select('order_id')
          .eq('user_id', uid)
          .is('unassigned_at', null)
          .order('id', { ascending: true })
      )

      if (error) throw error
      setMyAssignedOrderIds(new Set((data || []).map(a => a.order_id)))
    } catch (error) {
      console.error('Error fetching my assignments:', error)
    }
  }, [])

  useEffect(() => {
    fetchOrders()
    setupRealtimeSubscription()

    // Realtime może zgubić zdarzenia gdy PWA jest w tle (websocket pada po wybudzeniu),
    // więc po powrocie aplikacji na pierwszy plan odświeżamy dane
    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        fetchOrders({ silent: true })
        fetchMyAssignments()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Pełny wiersz zlecenia dla zdarzenia realtime. Gdy zapytanie się nie uda,
  // zostaje payload bez notatki (lepsze niż zgubienie zmiany na liście).
  async function fetchOrderRow(row) {
    const { data } = await supabase
      .from('orders')
      .select(`*, notes_text, created_by_profile:profiles!orders_created_by_fkey(id, name)`)
      .eq('id', row.id)
      .single()

    return withDecryptedNotes(data || row)
  }

  async function setupRealtimeSubscription() {
    // Pobierz mapę user_id -> name dla toastów
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, name')

    const profileMap = {}
    profiles?.forEach(p => {
      profileMap[p.id] = p.name
    })

    const channel = supabase
      .channel('orders-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        async (payload) => {
          const { eventType, new: newRow, old: oldRow } = payload

          if (eventType === 'INSERT') {
            // Payload realtime niesie tylko zaszyfrowaną notatkę — dociągamy wiersz
            // z odszyfrowaną notatką i profilem twórcy jednym zapytaniem
            const orderWithProfile = await fetchOrderRow(newRow)

            // Deduplikacja — createOrder wykonuje też fetchOrders({ silent }),
            // więc zlecenie mogło już trafić na listę. Bez tego pojawiałoby się podwójnie.
            setOrders(prev =>
              prev.some(order => order.id === orderWithProfile.id)
                ? prev
                : [orderWithProfile, ...prev]
            )

            // Nie pokazuj toast dla własnych akcji
            if (newRow.created_by !== currentUserIdRef.current) {
              toast.success(`Nowe zlecenie: ${newRow.plate}`, {
                icon: '🆕'
              })
            }
          } else if (eventType === 'UPDATE') {
            const orderWithProfile = await fetchOrderRow(newRow)

            setOrders(prev =>
              prev.map(order =>
                order.id === newRow.id
                  ? {
                      ...orderWithProfile,
                      active_assignments: order.active_assignments,
                      assignments_count: order.assignments_count,
                      edits_count: order.edits_count
                    }
                  : order
              )
            )

            // Toast przy zmianie statusu (nie dla własnych akcji)
            if (newRow.created_by !== currentUserIdRef.current) {
              if (newRow.status === 'completed' && oldRow.status !== 'completed') {
                toast.success(`Zlecenie zakończone: ${newRow.plate}`, {
                  icon: '✅'
                })
              } else if (newRow.status === 'deleted' && oldRow.status !== 'deleted') {
                toast(`Zlecenie usunięte: ${newRow.plate}`, {
                  icon: '🗑️'
                })
              } else if (newRow.status === 'active' && oldRow.status === 'deleted') {
                toast.success(`Zlecenie przywrócone: ${newRow.plate}`, {
                  icon: '↩️'
                })
              }
            }
          } else if (eventType === 'DELETE') {
            setOrders(prev => prev.filter(order => order.id !== oldRow.id))
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'assignments' },
        async (payload) => {
          const { eventType, new: newRow, old: oldRow } = payload

          if (eventType === 'INSERT') {
            // Pobierz dane przypisania z profilami
            const { data: assignment } = await supabase
              .from('assignments')
              .select(`
                *,
                user_profile:profiles!assignments_user_id_fkey(id, name),
                assigned_by_profile:profiles!assignments_assigned_by_fkey(id, name)
              `)
              .eq('id', newRow.id)
              .single()

            if (assignment) {
              // Toast o nowym przypisaniu
              if (newRow.user_id !== currentUserIdRef.current &&
                  newRow.assigned_by !== currentUserIdRef.current) {
                const userName = assignment.user_profile?.name || 'Ktoś'
                // Pobierz plate zlecenia
                const { data: order } = await supabase
                  .from('orders')
                  .select('plate')
                  .eq('id', newRow.order_id)
                  .single()

                if (order) {
                  if (assignment.user_id !== assignment.assigned_by && assignment.assigned_by_profile) {
                    const assignerName = assignment.assigned_by_profile.name || 'Ktoś'
                    const assigneeName = assignment.user_profile?.name || 'Kogoś'
                    toast.success(`${assignerName} przypisał ${assigneeName} do ${order.plate}`, { icon: '👤' })
                  } else {
                    toast.success(`${userName} przypisał się do ${order.plate}`, { icon: '👤' })
                  }
                }
              }
            }

            // Odśwież moje przypisania oraz badge zlecenia (centralnie, bez kanału per karta)
            fetchMyAssignments()
            refreshActiveAssignments(newRow.order_id)
          } else if (eventType === 'UPDATE') {
            // Przypisanie zostało zaktualizowane (np. wypisanie)
            if (newRow.unassigned_at && !oldRow.unassigned_at) {
              // Ktoś się wypisał
              if (newRow.user_id !== currentUserIdRef.current) {
                const { data: assignment } = await supabase
                  .from('assignments')
                  .select(`
                    *,
                    user_profile:profiles!assignments_user_id_fkey(id, name)
                  `)
                  .eq('id', newRow.id)
                  .single()

                if (assignment?.user_profile) {
                  const { data: order } = await supabase
                    .from('orders')
                    .select('plate')
                    .eq('id', newRow.order_id)
                    .single()

                  if (order) {
                    toast(`${assignment.user_profile.name} wypisał się z ${order.plate}`, {
                      icon: '👋'
                    })
                  }
                }
              }
            }

            // Odśwież moje przypisania oraz badge zlecenia (centralnie, bez kanału per karta)
            fetchMyAssignments()
            refreshActiveAssignments(newRow.order_id)
          }
        }
      )
      .subscribe()

    channelRef.current = channel
  }

  // Aktywne przypisania TYLKO dla zleceń, które są na ekranie. Wcześniej pobieraliśmy
  // je dla całej bazy — a zakończone zlecenia nie zamykają przypisań, więc ten zbiór
  // rósł bez końca (i to on przekroczył limit "Max rows").
  const attachActiveAssignments = useCallback(async (ordersArr) => {
    const list = ordersArr || []
    const normalize = order => ({
      ...withDecryptedNotes(order),
      active_assignments: [],
      // Osadzone liczniki PostgREST zwracają [{ count }] — normalizujemy do liczby.
      // Sterują widocznością ikony historii bez pobierania pełnych danych per karta.
      assignments_count: order.assignments_count?.[0]?.count ?? 0,
      edits_count: order.edits_count?.[0]?.count ?? 0
    })

    if (list.length === 0) return []

    const ids = list.map(o => o.id)
    const chunks = []
    for (let i = 0; i < ids.length; i += ASSIGNMENT_CHUNK) {
      chunks.push(ids.slice(i, i + ASSIGNMENT_CHUNK))
    }

    const results = await Promise.all(
      chunks.map(chunk =>
        fetchAllRows(() =>
          supabase
            .from('assignments')
            .select(`
              order_id,
              user_id,
              assigned_at,
              unassigned_at,
              user_profile:profiles!assignments_user_id_fkey(id, name)
            `)
            .in('order_id', chunk)
            .is('unassigned_at', null)
            .order('assigned_at', { ascending: true })
            .order('id', { ascending: true })
        )
      )
    )

    const assignmentsByOrder = {}
    for (const { data } of results) {
      for (const a of data || []) {
        if (!assignmentsByOrder[a.order_id]) assignmentsByOrder[a.order_id] = []
        assignmentsByOrder[a.order_id].push(a)
      }
    }

    return list.map(order => ({
      ...normalize(order),
      active_assignments: assignmentsByOrder[order.id] || []
    }))
  }, [])

  // Licznik na zakładce "Zakończone" — pełna liczba w bazie, nie długość załadowanej strony
  const refreshCompletedCount = useCallback(async () => {
    const { count, error } = await supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'completed')

    if (!error) setCompletedCount(count ?? 0)
  }, [])

  // Punktowe odświeżenie aktywnych przypisań jednego zlecenia (badge na karcie).
  // Wołane z centralnej subskrypcji realtime oraz po akcjach przypisz/wypisz —
  // dzięki temu karty nie potrzebują własnych kanałów ani zapytań na starcie.
  const refreshActiveAssignments = useCallback(async (orderId) => {
    if (!orderId) return
    const { data, error } = await supabase
      .from('assignments')
      .select(`
        order_id,
        user_id,
        assigned_at,
        unassigned_at,
        user_profile:profiles!assignments_user_id_fkey(id, name)
      `)
      .eq('order_id', orderId)
      .is('unassigned_at', null)
      .order('assigned_at', { ascending: true })

    if (error) return
    setOrders(prev =>
      prev.map(o => (o.id === orderId ? { ...o, active_assignments: data || [] } : o))
    )
  }, [])

  // Zakończonych zleceń są setki, więc ładujemy je stronami. Aktywne i usunięte
  // (kilkadziesiąt sztuk) trzymamy w całości — po nich filtrujemy lokalnie.
  const fetchOrders = useCallback(async ({ silent = false } = {}) => {
    try {
      if (!silent) setLoading(true)

      // Aktywne + usunięte: zawsze komplet (stronicowane na wypadek dużej liczby)
      const { data: liveData, error } = await fetchAllRows(() =>
        supabase
          .from('orders')
          .select(ORDER_SELECT)
          .in('status', ['active', 'deleted'])
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
      )

      if (error) throw error

      // Zakończone: odśwież tyle, ile użytkownik do tej pory doładował (min. 1 strona)
      const loaded = Math.max(completedLoadedRef.current, COMPLETED_PAGE_SIZE)
      const { data: completedData, error: completedError } =
        await buildCompletedQuery(completedFilterRef.current, currentUserIdRef.current)
          .range(0, loaded - 1)

      if (completedError) throw completedError

      const merged = [...(liveData || []), ...(completedData || [])]
      const ordersWithAssignments = await attachActiveAssignments(merged)

      completedLoadedRef.current = completedData?.length ?? 0
      setCompletedHasMore((completedData?.length ?? 0) >= loaded)
      setOrders(ordersWithAssignments)
      refreshCompletedCount()
    } catch (error) {
      console.error('Error fetching orders:', error)
    } finally {
      if (!silent) setLoading(false)
    }
  }, [attachActiveAssignments, refreshCompletedCount])

  // Doładowanie kolejnej strony zakończonych zleceń ("Pokaż starsze")
  const loadMoreCompleted = useCallback(async () => {
    if (completedLoadingRef.current) return
    completedLoadingRef.current = true
    setCompletedLoading(true)
    try {
      const from = completedLoadedRef.current
      const { data, error } = await buildCompletedQuery(completedFilterRef.current, currentUserIdRef.current)
        .range(from, from + COMPLETED_PAGE_SIZE - 1)

      if (error) throw error

      const page = await attachActiveAssignments(data || [])
      completedLoadedRef.current = from + page.length
      setCompletedHasMore(page.length === COMPLETED_PAGE_SIZE)
      setOrders(prev => {
        const known = new Set(prev.map(o => o.id))
        return [...prev, ...page.filter(o => !known.has(o.id))]
      })
    } catch (error) {
      console.error('Error loading more completed orders:', error)
    } finally {
      completedLoadingRef.current = false
      setCompletedLoading(false)
    }
  }, [attachActiveAssignments])

  // Wyszukiwanie i filtry dla zakończonych idą do bazy (nie po załadowanej stronie),
  // więc znajdą też zlecenie sprzed roku. Każda zmiana filtra wraca na 1. stronę.
  const applyCompletedFilter = useCallback(async (filter) => {
    // Przełączenie zakładki bez zmiany filtra nie wymaga ponownego zapytania
    const prev = completedFilterRef.current
    const unchanged =
      completedLoadedRef.current > 0 &&
      (prev.query || '') === (filter.query || '') &&
      (prev.dateFrom || '') === (filter.dateFrom || '') &&
      (prev.dateTo || '') === (filter.dateTo || '') &&
      Boolean(prev.onlyMine) === Boolean(filter.onlyMine)
    if (unchanged) return

    completedFilterRef.current = filter
    completedLoadingRef.current = true
    setCompletedLoading(true)
    try {
      const { data, error } = await buildCompletedQuery(filter, currentUserIdRef.current)
        .range(0, COMPLETED_PAGE_SIZE - 1)

      if (error) throw error

      const page = await attachActiveAssignments(data || [])
      completedLoadedRef.current = page.length
      setCompletedHasMore(page.length === COMPLETED_PAGE_SIZE)
      setOrders(prev => [...prev.filter(o => o.status !== 'completed'), ...page])
    } catch (error) {
      console.error('Error filtering completed orders:', error)
    } finally {
      completedLoadingRef.current = false
      setCompletedLoading(false)
    }
  }, [attachActiveAssignments])

  const createOrder = useCallback(async ({ plate, date, time, location, notes, insurance_company, is_one_way, is_assistance, notify_whatsapp, notify_push }) => {
    try {
      const { data: { user } } = await supabase.auth.getUser()

      const { data, error } = await supabase
        .from('orders')
        .insert([{
          plate: plate.toUpperCase().trim(),
          date,
          time: time || null,
          location,
          notes,
          insurance_company: insurance_company || null,
          is_one_way: is_one_way || false,
          is_assistance: is_assistance || false,
          notify_whatsapp: notify_whatsapp || false,
          notify_push: notify_push ?? true,
          status: 'active',
          created_by: user.id
        }])
        .select()
        .single()

      if (error) throw error

      showDemoDelivery({ notify_push, notify_whatsapp })

      // Wymuś odświeżenie — realtime bywa zawodny (utracony websocket w tle PWA)
      fetchOrders({ silent: true })
      return { data, error: null }
    } catch (error) {
      console.error('Error creating order:', error)
      return { data: null, error }
    }
  }, [fetchOrders])

  const updateOrder = useCallback(async (id, updates, oldOrder) => {
    try {
      // Zamień pusty string time na null (PostgreSQL nie akceptuje pustego stringa dla typu time)
      const sanitizedUpdates = {
        ...updates,
        time: updates.time || null
      }

      // Trigger szyfrujący traktuje NULL jako "nie zmieniaj notatki",
      // więc wyczyszczenie notatki musi przyjść jako pusty string
      if ('notes' in sanitizedUpdates) {
        sanitizedUpdates.notes = sanitizedUpdates.notes ?? ''
      }

      // Konwertuj plate na UPPERCASE
      if (sanitizedUpdates.plate) {
        sanitizedUpdates.plate = sanitizedUpdates.plate.toUpperCase().trim()
      }

      const { data, error } = await supabase
        .from('orders')
        .update(sanitizedUpdates)
        .eq('id', id)
        .select()
        .single()

      if (error) throw error

      // Zapisz diff do order_edits
      if (oldOrder) {
        const trackFields = ['plate', 'date', 'time', 'location', 'notes', 'insurance_company', 'is_one_way', 'is_assistance']
        const changes = {}
        for (const field of trackFields) {
          const oldVal = oldOrder[field] ?? ''
          const newVal = sanitizedUpdates[field] ?? ''
          if (String(oldVal) !== String(newVal)) {
            changes[field] = [String(oldVal), String(newVal)]
          }
        }
        if (Object.keys(changes).length > 0) {
          const { data: { user } } = await supabase.auth.getUser()
          await supabase.from('order_edits').insert({
            order_id: id,
            edited_by: user.id,
            changes
          })
        }
      }

      // Synchronizacja z kursem — przez RPC (SECURITY DEFINER). Bezpośrednie
      // zapytanie nie działało dla cudzych kursów: RLS ukrywał je przy SELECT
      // i blokował UPDATE, więc edycja zlecenia po cichu nie aktualizowała kwoty.
      // Funkcja aktualizuje kurs tylko gdy istnieje — nigdy nie tworzy nowego.
      const isOneWay = updates.is_one_way ?? data.is_one_way ?? false
      const priceResult = await calculatePriceAsync(
        updates.location || data.location,
        updates.insurance_company || data.insurance_company,
        { isOneWay }
      )

      const { error: kursSyncError } = await supabase.rpc('sync_kurs_for_order', {
        p_order_id: id,
        p_data: updates.date || data.date,
        p_nr_rej: (updates.plate || data.plate)?.toUpperCase()?.trim() || null,
        p_adres: updates.location || data.location,
        p_kwota: priceResult.price
        // marka: funkcja ustawia ją z katalogu `vehicles` tylko przy zmianie rejestracji lub gdy jest pusta
      })

      if (kursSyncError) {
        console.error('Error syncing kurs:', kursSyncError)
      }

      // Wymuś odświeżenie — realtime bywa zawodny (utracony websocket w tle PWA)
      fetchOrders({ silent: true })
      return { data, error: null }
    } catch (error) {
      console.error('Error updating order:', error)
      return { data: null, error }
    }
  }, [fetchOrders])

  const deleteOrder = useCallback(async (id) => {
    try {
      // Usuń kurs powiązany z tym zleceniem (jeśli istnieje)
      const { error: deleteKursError } = await supabase
        .rpc('delete_kurs_by_order_id', { p_order_id: id })

      if (deleteKursError) {
        console.error('Error deleting kurs:', deleteKursError)
      }

      const { data, error } = await supabase
        .from('orders')
        .update({ status: 'deleted' })
        .eq('id', id)
        .select()
        .single()

      if (error) throw error

      // Wymuś odświeżenie — realtime bywa zawodny (utracony websocket w tle PWA)
      fetchOrders({ silent: true })
      return { data, error: null }
    } catch (error) {
      console.error('Error deleting order:', error)
      return { data: null, error }
    }
  }, [fetchOrders])

  const completeOrder = useCallback(async (id) => {
    try {
      const { data, error } = await supabase
        .from('orders')
        .update({ status: 'completed' })
        .eq('id', id)
        .select()
        .single()

      if (error) throw error

      // Automatyczne tworzenie kursu dla PIERWSZEJ przypisanej osoby.
      // Przez RPC (SECURITY DEFINER), bo RLS "Kursy: insert own" pozwala wstawić
      // kurs tylko sobie — zlecenie może zakończyć ktokolwiek, a kurs i tak musi
      // trafić do pierwszego przypisanego. Wykonawcę wybiera funkcja w bazie.
      try {
        // Kwota liczona po stronie klienta (cennik, kod pocztowy z adresu, lista miast i mnożnik x1,5)
        const priceResult = await calculatePriceAsync(
          data.location,
          data.insurance_company,
          { isOneWay: data.is_one_way || false }
        )

        const { error: kursError } = await supabase.rpc('create_kurs_for_order', {
          p_order_id: id,
          p_kwota: priceResult.price
        })

        if (kursError) throw kursError
      } catch (kursError) {
        console.error('Error creating kurs:', kursError)
        toast.error('Zlecenie zakończone, ale nie udało się utworzyć kursu')
      }

      // Wymuś odświeżenie — realtime bywa zawodny (utracony websocket w tle PWA)
      fetchOrders({ silent: true })
      return { data, error: null }
    } catch (error) {
      console.error('Error completing order:', error)
      return { data: null, error }
    }
  }, [fetchOrders])

  const restoreOrder = useCallback(async (id) => {
    try {
      // Usuń kurs powiązany z tym zleceniem (używa funkcji SECURITY DEFINER)
      const { error: deleteError } = await supabase
        .rpc('delete_kurs_by_order_id', { p_order_id: id })

      if (deleteError) {
        console.error('Error deleting kurs:', deleteError)
      }

      const { data, error } = await supabase
        .from('orders')
        .update({ status: 'active' })
        .eq('id', id)
        .select()
        .single()

      if (error) throw error

      // Wymuś odświeżenie — realtime bywa zawodny (utracony websocket w tle PWA)
      fetchOrders({ silent: true })
      return { data, error: null }
    } catch (error) {
      console.error('Error restoring order:', error)
      return { data: null, error }
    }
  }, [fetchOrders])

  const permanentlyDeleteOrder = useCallback(async (id) => {
    try {
      // Usuń kurs powiązany z tym zleceniem (jeśli istnieje)
      const { error: deleteKursError } = await supabase
        .rpc('delete_kurs_by_order_id', { p_order_id: id })

      if (deleteKursError) {
        console.error('Error deleting kurs:', deleteKursError)
      }

      // Usuń przypisania
      const { error: assignmentsError } = await supabase
        .from('assignments')
        .delete()
        .eq('order_id', id)

      if (assignmentsError) {
        console.error('Error deleting assignments:', assignmentsError)
      }

      // Usuń historię edycji
      const { error: editsError } = await supabase
        .from('order_edits')
        .delete()
        .eq('order_id', id)

      if (editsError) {
        console.error('Error deleting order_edits:', editsError)
      }

      // Usuń zlecenie na stałe
      const { error } = await supabase
        .from('orders')
        .delete()
        .eq('id', id)

      if (error) throw error

      toast.success('Zlecenie usunięte na stałe', { icon: '🗑️' })

      // Wymuś odświeżenie — realtime bywa zawodny (utracony websocket w tle PWA)
      fetchOrders({ silent: true })
      return { data: null, error: null }
    } catch (error) {
      console.error('Error permanently deleting order:', error)
      toast.error(`Błąd usuwania: ${error.message}`)
      return { data: null, error }
    }
  }, [fetchOrders])

  const assignToOrder = useCallback(async (orderId, userId, assignedBy) => {
    try {
      const { data, error } = await supabase
        .from('assignments')
        .insert([{
          order_id: orderId,
          user_id: userId,
          assigned_by: assignedBy
        }])
        .select()
        .single()

      if (error) {
        if (error.code === '23505') {
          return { data: null, error: { message: 'Ta osoba jest już przypisana do tego zlecenia.' } }
        }
        throw error
      }

      // Wymuś odświeżenie przypisań — realtime bywa zawodny (utracony websocket w tle PWA)
      fetchMyAssignments()
      refreshActiveAssignments(orderId)
      return { data, error: null }
    } catch (error) {
      console.error('Error assigning to order:', error)
      return { data: null, error }
    }
  }, [fetchMyAssignments, refreshActiveAssignments])

  const unassignFromOrder = useCallback(async (orderId, userId, unassignedBy) => {
    try {
      const { data: { user } } = await supabase.auth.getUser()

      const { data, error } = await supabase
        .from('assignments')
        .update({
          unassigned_at: new Date().toISOString(),
          unassigned_by: unassignedBy || user.id
        })
        .eq('order_id', orderId)
        .eq('user_id', userId)
        .is('unassigned_at', null)

      if (error) throw error

      // Wymuś odświeżenie przypisań — realtime bywa zawodny (utracony websocket w tle PWA)
      fetchMyAssignments()
      refreshActiveAssignments(orderId)
      return { data, error: null }
    } catch (error) {
      console.error('Error unassigning from order:', error)
      return { data: null, error }
    }
  }, [fetchMyAssignments, refreshActiveAssignments])

  const fetchAssignments = useCallback(async (orderId) => {
    try {
      const { data, error } = await supabase
        .from('assignments')
        .select(`
          *,
          user_profile:profiles!assignments_user_id_fkey(id, name),
          assigned_by_profile:profiles!assignments_assigned_by_fkey(id, name),
          unassigned_by_profile:profiles!assignments_unassigned_by_fkey(id, name)
        `)
        .eq('order_id', orderId)
        .order('assigned_at', { ascending: true })
        .limit(20)

      if (error) throw error

      // Sortuj: najpierw aktywni (unassigned_at = null), potem wypisani
      const sorted = (data || []).sort((a, b) => {
        if (!a.unassigned_at && b.unassigned_at) return -1
        if (a.unassigned_at && !b.unassigned_at) return 1
        return new Date(a.assigned_at) - new Date(b.assigned_at)
      })

      return { data: sorted, error: null }
    } catch (error) {
      console.error('Error fetching assignments:', error)
      return { data: [], error }
    }
  }, [])

  const fetchOrderEdits = useCallback(async (orderId) => {
    try {
      const { data, error } = await supabase
        .from('order_edits')
        .select(`
          *,
          changes_text,
          edited_by_profile:profiles!order_edits_edited_by_fkey(id, name)
        `)
        .eq('order_id', orderId)
        .order('edited_at', { ascending: false })
        .limit(50)

      if (error) throw error
      return { data: (data || []).map(withDecryptedChanges), error: null }
    } catch (error) {
      console.error('Error fetching order edits:', error)
      return { data: [], error }
    }
  }, [])

  return {
    orders,
    loading,
    myAssignedOrderIds,
    // Zakładka "Zakończone": stronicowanie + filtrowanie po stronie bazy
    completedCount,
    completedHasMore,
    completedLoading,
    loadMoreCompleted,
    applyCompletedFilter,
    fetchOrders,
    createOrder,
    updateOrder,
    deleteOrder,
    completeOrder,
    restoreOrder,
    permanentlyDeleteOrder,
    assignToOrder,
    unassignFromOrder,
    fetchAssignments,
    fetchOrderEdits
  }
}
