import { describe, it, expect, beforeEach } from 'vitest'
import { createDemoClient } from '../lib/supabase-mock'
import { initializeDemoDatabase } from '../lib/demo-data'
import { buildSearchFilter } from '../lib/orderSearch'

const ADMIN = 'demo-admin-id'
const JAN = 'demo-user-1'
const PIOTR = 'demo-user-2'
const MARIA = 'demo-user-3'

let db

const loginAs = id => sessionStorage.setItem('demo_auth_user', JSON.stringify({ id }))
const rows = async (table, filters = {}) => {
  let query = db.from(table).select('*')
  for (const [column, value] of Object.entries(filters)) query = query.eq(column, value)
  return (await query).data
}
const orderByPlate = async plate =>
  (await db.from('orders').select('*').eq('plate', plate).eq('status', 'active').single()).data

function futureDate(days) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

beforeEach(() => {
  sessionStorage.clear()
  initializeDemoDatabase()
  db = createDemoClient()
})

describe('queries', () => {
  it('embeds related rows and counts of child rows', async () => {
    const { data } = await db.from('orders').select(`
      *, notes_text,
      created_by_profile:profiles!orders_created_by_fkey(id, name),
      assignments_count:assignments(count),
      edits_count:order_edits(count)
    `).eq('plate', 'KR101DM').eq('status', 'active').single()

    expect(data.created_by_profile).toEqual({ id: ADMIN, name: 'Anna Nowak' })
    expect(data.assignments_count).toEqual([{ count: 3 }])
    expect(data.edits_count).toEqual([{ count: 1 }])
    expect(data.notes_text).toBe(data.notes)
  })

  it('names the author of an order edit', async () => {
    const { data } = await db.from('order_edits')
      .select('*, changes_text, edited_by_profile:profiles!order_edits_edited_by_fkey(id, name)')
      .eq('edited_by', MARIA)
    expect(data[0].edited_by_profile.name).toBe('Maria Wójcik')
    expect(data[0].changes_text).toEqual(data[0].changes)
  })

  it('searches plate, location, notes and date with one OR filter', async () => {
    const search = async text =>
      (await db.from('orders').select('*').eq('status', 'completed').or(buildSearchFilter(text))).data

    expect((await search('zakopane')).every(o => o.location.includes('Zakopane'))).toBe(true)
    expect((await search('zakopane')).length).toBeGreaterThan(0)
    expect((await search('schowku')).length).toBeGreaterThan(0)
    const day = futureDate(-3)
    expect((await search(day)).map(o => o.date)).toEqual([day])
    expect(await search('nothing like this')).toEqual([])
  })

  it('keeps only parents matching an inner join', async () => {
    const { data } = await db.from('orders')
      .select('*, mine:assignments!inner(user_id)')
      .eq('status', 'completed').eq('mine.user_id', JAN).is('mine.unassigned_at', null)
    expect(data).toHaveLength(16)
    expect(data.every(o => o.mine[0].user_id === JAN)).toBe(true)
  })

  it('pages an ordered result and counts without returning rows', async () => {
    const page = (from, to) => db.from('orders').select('*').eq('status', 'completed')
      .order('date', { ascending: false }).order('id').range(from, to)
    const first = (await page(0, 49)).data
    const second = (await page(50, 99)).data
    expect([first.length, second.length]).toEqual([50, 14])
    expect(first[49].date > second[0].date).toBe(true)

    const { count, data } = await db.from('orders')
      .select('id', { count: 'exact', head: true }).eq('status', 'completed')
    expect([count, data]).toEqual([64, null])
  })

  it('refuses a second active assignment of the same person', async () => {
    const order = await orderByPlate('KR101DM')
    const { error } = await db.from('assignments').insert({ order_id: order.id, user_id: JAN, assigned_by: JAN })
    expect(error.code).toBe('23505')
  })
})

describe('notifications', () => {
  it('tells everyone but the author about a new order', async () => {
    const { data: order } = await db.from('orders')
      .insert({ plate: 'KR999DM', date: '2030-01-01', time: '10:00', location: 'Balice', created_by: ADMIN })
      .select().single()
    const sent = await rows('notifications', { order_id: order.id })
    expect(sent).toHaveLength(4)
    expect(sent.some(n => n.user_id === ADMIN)).toBe(false)
  })

  it('tells assigned drivers about an edit without quoting the note', async () => {
    const order = await orderByPlate('KR101DM')
    await db.from('order_edits').insert({
      order_id: order.id, edited_by: ADMIN, changes: { time: ['08:00', '09:00'], notes: ['a', 'secret'] }
    })
    const sent = await rows('notifications', { order_id: order.id, type: 'order_edited' })
    expect(sent.map(n => n.user_id).sort()).toEqual([JAN, PIOTR])
    expect(sent[0].payload).toEqual({
      plate: 'KR101DM', changes: { time: ['08:00', '09:00'] }, notes_changed: true
    })
  })

  it('delivers realtime events only to the filtered recipient', async () => {
    // Let events of the previous tests go out first
    await new Promise(resolve => setTimeout(resolve, 80))
    const received = []
    for (const id of [JAN, PIOTR]) {
      db.channel(id).on('postgres_changes',
        { event: '*', table: 'notifications', filter: `user_id=eq.${id}` },
        ({ new: row }) => received.push([id, row.user_id])
      ).subscribe()
    }
    await db.from('notifications').update({ read_at: 'now' }).eq('user_id', JAN)
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(received.length).toBeGreaterThan(0)
    expect(received.every(([channel, user]) => channel === JAN && user === JAN)).toBe(true)
  })
})

describe('assignment requests', () => {
  it('hands the order over once an admin approves', async () => {
    const order = await orderByPlate('KR438DM')
    loginAs(JAN)
    const params = { p_order_id: order.id, p_type: 'transfer', p_target_user_id: PIOTR, p_reason: ' urlop ' }
    const { data: id } = await db.rpc('create_assignment_request', params)
    expect((await db.rpc('create_assignment_request', params)).error.message).toBe('REQUEST_ALREADY_PENDING')
    expect((await db.rpc('resolve_assignment_request', { p_request_id: id, p_approve: true })).error).not.toBeNull()

    loginAs(ADMIN)
    expect((await db.rpc('resolve_assignment_request', { p_request_id: id, p_approve: true })).error).toBeNull()

    const { data: active } = await db.from('assignments').select('*').eq('order_id', order.id).is('unassigned_at', null)
    expect(active.map(a => a.user_id)).toEqual([PIOTR])
    const answers = await rows('notifications', { type: 'request_resolved' })
    expect(answers.map(n => [n.user_id, n.payload.role])).toEqual([[JAN, 'requester'], [PIOTR, 'target']])
    expect((await db.rpc('resolve_assignment_request', { p_request_id: id, p_approve: false })).error.message)
      .toBe('REQUEST_ALREADY_RESOLVED')
  })

  it('leaves the assignment alone when rejected', async () => {
    const [request] = await rows('assignment_requests')
    await db.rpc('resolve_assignment_request', { p_request_id: request.id, p_approve: false })
    const { data: active } = await db.from('assignments').select('*').eq('order_id', request.order_id).is('unassigned_at', null)
    expect(active.map(a => a.user_id)).toEqual([MARIA])
  })
})

describe('availability', () => {
  it('locks a saved day until an admin approves the unlock request', async () => {
    const day = futureDate(3)
    const save = () => db.rpc('save_availability_day', { p_date: day, p_slots: [{ is_full_day: true }] })
    loginAs(JAN)
    expect((await db.rpc('create_availability_unlock_request', { p_date: day })).error.message).toBe('UNLOCK_DAY_NOT_LOCKED')
    expect((await save()).error).toBeNull()
    expect((await save()).error.message).toBe('AVAILABILITY_DAY_LOCKED')
    const { data: id } = await db.rpc('create_availability_unlock_request', { p_date: day })

    loginAs(ADMIN)
    await db.rpc('resolve_availability_unlock_request', { p_request_id: id, p_approve: true })
    expect(await rows('availability', { user_id: JAN, date: day })).toEqual([])

    loginAs(JAN)
    expect((await save()).error).toBeNull()
  })
})

describe('courses', () => {
  it('follow the order from completion to deletion', async () => {
    const order = await orderByPlate('KR101DM')
    await db.from('orders').update({ status: 'completed' }).eq('id', order.id)
    await db.rpc('create_kurs_for_order', { p_order_id: order.id, p_kwota: 50 })
    await db.rpc('create_kurs_for_order', { p_order_id: order.id, p_kwota: 50 })

    let courses = await rows('kursy', { order_id: order.id })
    expect(courses).toHaveLength(1)
    expect(courses[0]).toMatchObject({ wykonawca_id: JAN, marka: 'Toyota Corolla', kwota: 50 })

    await db.rpc('sync_kurs_for_order', { p_order_id: order.id, p_nr_rej: 'kr214dm', p_kwota: 60 })
    courses = await rows('kursy', { order_id: order.id })
    expect(courses[0]).toMatchObject({ nr_rej: 'KR214DM', marka: 'Skoda Octavia', kwota: 60 })

    await db.rpc('delete_kurs_by_order_id', { p_order_id: order.id })
    expect(await rows('kursy', { order_id: order.id })).toEqual([])
  })
})
