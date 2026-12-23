// Demo counterparts of the production database logic: triggers that fill the
// notification center and the stored procedures called through supabase.rpc().
// Error codes are the same as in production, so the UI shows the same messages.

const MAX_REASON_LENGTH = 200

function localToday() {
  const d = new Date()
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const shortTime = time => (time ? time.slice(0, 5) : null)
const cleanPlate = plate => (plate || '').trim().toUpperCase()

/**
 * @param {object} db
 * @param {(table: string) => object[]} db.getTable
 * @param {(table: string, rows: object[]) => object[]} db.insertRows
 * @param {(table: string, match: Function, changes: object|Function) => object[]} db.updateRows
 * @param {(table: string, match: Function) => object[]} db.deleteRows
 * @param {() => string|null} db.currentUserId
 */
export function createDemoLogic({ getTable, insertRows, updateRows, deleteRows, currentUserId }) {
  const findById = (table, id) => getTable(table).find(row => row.id === id)
  const nameOf = id => findById('profiles', id)?.name ?? null
  const isActiveAssignment = (orderId, userId) => a =>
    a.order_id === orderId && a.user_id === userId && !a.unassigned_at
  const isAssigned = (orderId, userId) => getTable('assignments').some(isActiveAssignment(orderId, userId))

  function notify(userIds, notification) {
    insertRows('notifications', [...new Set(userIds)].map(user_id => ({
      order_id: null,
      read_at: null,
      ...notification,
      user_id
    })))
  }

  const adminIdsExcept = userId =>
    getTable('profiles').filter(p => p.role === 'admin' && p.id !== userId).map(p => p.id)

  function requireUser() {
    const id = currentUserId()
    if (!id) throw new Error('Not authenticated')
    return id
  }

  function requireAdmin() {
    const id = requireUser()
    if (findById('profiles', id)?.role !== 'admin') throw new Error('Admin role required')
    return id
  }

  function cleanReason(reason, errorCode) {
    const text = (reason || '').trim() || null
    if (text && text.length > MAX_REASON_LENGTH) throw new Error(errorCode)
    return text
  }

  function openRequest(table, id) {
    const request = findById(table, id)
    if (!request) throw new Error('REQUEST_NOT_FOUND')
    if (request.status !== 'pending') throw new Error('REQUEST_ALREADY_RESOLVED')
    return request
  }

  function closeRequest(table, inboxType, id, adminId, approve) {
    const now = new Date().toISOString()
    updateRows(table, r => r.id === id, {
      status: approve ? 'approved' : 'rejected',
      resolved_by: adminId,
      resolved_at: now
    })
    // Other admins no longer need to act on it
    updateRows(
      'notifications',
      n => n.type === inboxType && n.payload?.request_id === id && !n.read_at,
      { read_at: now }
    )
  }

  const vehicleModel = plate => getTable('vehicles').find(v => v.plate === cleanPlate(plate))?.model ?? ''

  const triggers = {
    // New order -> everyone except the creator
    orders(order) {
      notify(
        getTable('profiles').filter(p => p.id !== order.created_by).map(p => p.id),
        {
          type: 'order_created',
          order_id: order.id,
          actor_id: order.created_by,
          payload: {
            plate: order.plate,
            date: order.date,
            time: shortTime(order.time),
            location: order.location
          }
        }
      )
    },

    // Order edit -> active assignees except the editor; the note itself is never quoted
    order_edits(edit) {
      const { notes, ...changes } = edit.changes || {}
      notify(
        getTable('assignments')
          .filter(a => a.order_id === edit.order_id && !a.unassigned_at && a.user_id !== edit.edited_by)
          .map(a => a.user_id),
        {
          type: 'order_edited',
          order_id: edit.order_id,
          actor_id: edit.edited_by,
          payload: {
            plate: findById('orders', edit.order_id)?.plate ?? null,
            changes,
            notes_changed: notes !== undefined
          }
        }
      )
    }
  }

  const procedures = {
    delete_kurs_by_order_id({ p_order_id }) {
      deleteRows('kursy', k => k.order_id === p_order_id)
      return null
    },

    // The course always goes to the first assigned person, whoever completes the order
    create_kurs_for_order({ p_order_id, p_kwota }) {
      requireUser()
      const order = findById('orders', p_order_id)
      if (!order) throw new Error(`Zlecenie ${p_order_id} nie istnieje`)
      if (order.status !== 'completed') return null

      const existing = getTable('kursy').find(k => k.order_id === p_order_id)
      if (existing) return existing.id

      const first = getTable('assignments')
        .filter(a => a.order_id === p_order_id && !a.unassigned_at)
        .sort((a, b) => a.assigned_at.localeCompare(b.assigned_at) || a.id.localeCompare(b.id))[0]
      if (!first) return null

      const [kurs] = insertRows('kursy', [{
        user_id: first.user_id,
        wykonawca_id: first.user_id,
        order_id: p_order_id,
        data: order.date,
        nr_rej: cleanPlate(order.plate),
        marka: vehicleModel(order.plate),
        adres: order.location ?? '',
        kwota: p_kwota ?? 0
      }])
      return kurs.id
    },

    // Updates an existing course only; never creates one
    sync_kurs_for_order({ p_order_id, p_data, p_nr_rej, p_adres, p_kwota }) {
      requireUser()
      const [kurs] = updateRows('kursy', k => k.order_id === p_order_id, k => {
        const plate = cleanPlate(p_nr_rej ?? k.nr_rej)
        return {
          data: p_data ?? k.data,
          nr_rej: plate,
          marka: plate !== k.nr_rej || !k.marka ? vehicleModel(plate) : k.marka,
          adres: p_adres ?? k.adres,
          kwota: p_kwota ?? k.kwota
        }
      })
      return kurs?.id ?? null
    },

    save_availability_day({ p_date, p_slots }) {
      const userId = requireUser()
      if (!p_date || !Array.isArray(p_slots) || p_slots.length === 0) {
        throw new Error('Date and at least one slot are required')
      }
      if (getTable('availability').some(a => a.user_id === userId && a.date === p_date)) {
        throw new Error('AVAILABILITY_DAY_LOCKED')
      }
      insertRows('availability', p_slots.map(s => {
        const wholeDay = Boolean(s.is_full_day || s.is_unavailable)
        return {
          user_id: userId,
          date: p_date,
          is_full_day: Boolean(s.is_full_day),
          is_unavailable: Boolean(s.is_unavailable),
          start_time: wholeDay ? null : s.start_time,
          end_time: wholeDay ? null : s.end_time
        }
      }))
      return null
    },

    unlock_availability_day({ p_user_id, p_date }) {
      requireAdmin()
      deleteRows('availability', a => a.user_id === p_user_id && a.date === p_date)
      return null
    },

    create_assignment_request({ p_order_id, p_type, p_target_user_id = null, p_reason = null }) {
      const userId = requireUser()
      if (!['unassign', 'transfer'].includes(p_type)) throw new Error('REQUEST_INVALID_TYPE')
      const reason = cleanReason(p_reason, 'REQUEST_REASON_TOO_LONG')

      const order = findById('orders', p_order_id)
      if (order?.status !== 'active') throw new Error('REQUEST_ORDER_NOT_ACTIVE')
      if (!isAssigned(p_order_id, userId)) throw new Error('REQUEST_NOT_ASSIGNED')

      if (p_type === 'transfer') {
        if (p_target_user_id === userId || !findById('profiles', p_target_user_id)) {
          throw new Error('REQUEST_INVALID_TARGET')
        }
        if (isAssigned(p_order_id, p_target_user_id)) throw new Error('REQUEST_TARGET_ASSIGNED')
      }

      if (getTable('assignment_requests').some(r =>
        r.order_id === p_order_id && r.requester_id === userId && r.status === 'pending'
      )) throw new Error('REQUEST_ALREADY_PENDING')

      const targetId = p_type === 'transfer' ? p_target_user_id : null
      const [request] = insertRows('assignment_requests', [{
        order_id: p_order_id,
        requester_id: userId,
        type: p_type,
        target_user_id: targetId,
        reason,
        status: 'pending'
      }])

      notify(adminIdsExcept(userId), {
        type: 'request_new',
        order_id: p_order_id,
        actor_id: userId,
        payload: {
          request_id: request.id,
          request_type: p_type,
          plate: order.plate,
          date: order.date,
          time: shortTime(order.time),
          requester_name: nameOf(userId),
          target_name: nameOf(targetId),
          reason
        }
      })
      return request.id
    },

    resolve_assignment_request({ p_request_id, p_approve }) {
      const adminId = requireAdmin()
      const request = openRequest('assignment_requests', p_request_id)
      const { order_id: orderId, requester_id: requesterId, target_user_id: targetId } = request
      const order = findById('orders', orderId)
      const isTransfer = request.type === 'transfer'

      if (p_approve) {
        if (order?.status !== 'active') throw new Error('REQUEST_ORDER_NOT_ACTIVE')
        if (!isAssigned(orderId, requesterId)) throw new Error('REQUEST_NOT_ASSIGNED')
        if (isTransfer && isAssigned(orderId, targetId)) throw new Error('REQUEST_TARGET_ASSIGNED')

        updateRows('assignments', isActiveAssignment(orderId, requesterId), {
          unassigned_at: new Date().toISOString(),
          unassigned_by: adminId
        })
        if (isTransfer) {
          insertRows('assignments', [{ order_id: orderId, user_id: targetId, assigned_by: adminId }])
        }
      }

      closeRequest('assignment_requests', 'request_new', p_request_id, adminId, p_approve)

      const resolved = role => ({
        type: 'request_resolved',
        order_id: orderId,
        actor_id: adminId,
        payload: {
          request_id: request.id,
          request_type: request.type,
          approved: p_approve,
          plate: order?.plate ?? null,
          date: order?.date ?? null,
          time: shortTime(order?.time),
          requester_name: nameOf(requesterId),
          target_name: nameOf(targetId),
          role
        }
      })
      notify([requesterId], resolved('requester'))
      if (p_approve && isTransfer) notify([targetId], resolved('target'))
      return null
    },

    create_availability_unlock_request({ p_date, p_reason = null }) {
      const userId = requireUser()
      const reason = cleanReason(p_reason, 'UNLOCK_REASON_TOO_LONG')
      if (!p_date || p_date < localToday()) throw new Error('UNLOCK_DATE_PAST')

      const sameDay = row => row.user_id === userId && row.date === p_date
      if (!getTable('availability').some(sameDay)) throw new Error('UNLOCK_DAY_NOT_LOCKED')
      if (getTable('availability_unlock_requests').some(r => sameDay(r) && r.status === 'pending')) {
        throw new Error('UNLOCK_ALREADY_PENDING')
      }

      const [request] = insertRows('availability_unlock_requests', [{
        user_id: userId,
        date: p_date,
        reason,
        status: 'pending'
      }])
      notify(adminIdsExcept(userId), {
        type: 'unlock_request_new',
        actor_id: userId,
        payload: { request_id: request.id, date: p_date, requester_name: nameOf(userId), reason }
      })
      return request.id
    },

    resolve_availability_unlock_request({ p_request_id, p_approve }) {
      const adminId = requireAdmin()
      const request = openRequest('availability_unlock_requests', p_request_id)

      if (p_approve) {
        deleteRows('availability', a => a.user_id === request.user_id && a.date === request.date)
      }
      closeRequest('availability_unlock_requests', 'unlock_request_new', p_request_id, adminId, p_approve)

      notify([request.user_id], {
        type: 'unlock_request_resolved',
        actor_id: adminId,
        payload: {
          request_id: request.id,
          date: request.date,
          approved: p_approve,
          requester_name: nameOf(request.user_id)
        }
      })
      return null
    }
  }

  return {
    // Runs after rows were inserted by the app (not by the procedures above)
    afterInsert(table, rows) {
      if (Object.hasOwn(triggers, table)) rows.forEach(triggers[table])
    },

    async rpc(name, params = {}) {
      if (!Object.hasOwn(procedures, name)) {
        return { data: null, error: { message: `Unknown RPC function: ${name}` } }
      }
      try {
        return { data: procedures[name](params), error: null }
      } catch (error) {
        return { data: null, error: { message: error.message } }
      }
    }
  }
}
