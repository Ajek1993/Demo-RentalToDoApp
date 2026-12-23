// Mock Supabase Client for Demo Mode
// Compatible with @supabase/supabase-js API

import { createDemoLogic } from './demo-rpc.js'

// ============================================
// STORAGE HELPER
// ============================================

function getTable(name) {
  const data = sessionStorage.getItem(`demo_db_${name}`)
  if (!data) return []
  return JSON.parse(data)
}

function setTable(name, data) {
  sessionStorage.setItem(`demo_db_${name}`, JSON.stringify(data))
}

function generateId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0
    const v = c === 'x' ? r : (r & 0x3 | 0x8)
    return v.toString(16)
  })
}

function now() {
  return new Date().toISOString()
}

// ============================================
// AUTH NAMESPACE
// ============================================

class AuthMock {
  constructor() {
    this.listeners = []
  }

  getUser() {
    const userStr = sessionStorage.getItem('demo_auth_user')
    if (!userStr) {
      return { data: { user: null }, error: null }
    }
    const user = JSON.parse(userStr)
    return { data: { user }, error: null }
  }

  getSession() {
    const userResult = this.getUser()
    const session = userResult.data.user
      ? {
          user: userResult.data.user,
          access_token: 'demo-token',
          refresh_token: 'demo-refresh',
          expires_in: 3600,
          token_type: 'bearer',
        }
      : null
    return { data: { session }, error: null }
  }

  async signInWithPassword({ email }) {
    // Demo accepts any password, but email must match demo user
    const demoUser = this.getUser().data.user
    if (!demoUser) {
      const defaultUser = {
        id: 'demo-admin-id',
        email: 'admin@rentalapp.demo',
        user_metadata: { name: 'Anna Nowak' },
        aud: 'authenticated',
        created_at: now(),
      }
      sessionStorage.setItem('demo_auth_user', JSON.stringify(defaultUser))
      this.notifyListeners('SIGNED_IN', defaultUser)
      return { data: { user: defaultUser }, error: null }
    }

    if (email === demoUser.email || email === 'admin@rentalapp.demo') {
      this.notifyListeners('SIGNED_IN', demoUser)
      return { data: { user: demoUser }, error: null }
    }

    return {
      data: { user: null },
      error: { message: 'Invalid login credentials' },
    }
  }

  async signOut() {
    sessionStorage.removeItem('demo_auth_user')
    this.notifyListeners('SIGNED_OUT', null)
    return { error: null }
  }

  onAuthStateChange(callback) {
    this.listeners.push(callback)

    // Immediately call with initial session
    const { data: { session } } = this.getSession()
    callback('INITIAL_SESSION', session)

    return {
      data: {
        subscription: {
          unsubscribe: () => {
            this.listeners = this.listeners.filter(cb => cb !== callback)
          },
        },
      },
    }
  }

  notifyListeners(event, session) {
    this.listeners.forEach(callback => callback(event, session))
  }

  async updateUser(attributes) {
    const userResult = this.getUser()
    let user = userResult.data.user

    if (!user) {
      return { data: { user: null }, error: { message: 'No user logged in' } }
    }

    user = {
      ...user,
      user_metadata: {
        ...user.user_metadata,
        ...attributes.data,
      },
    }

    sessionStorage.setItem('demo_auth_user', JSON.stringify(user))

    // Update profile if name changed
    if (attributes.data?.name) {
      const profiles = getTable('profiles')
      const profile = profiles.find(p => p.id === user.id)
      if (profile) {
        profile.name = attributes.data.name
        setTable('profiles', profiles)
      }
    }

    this.notifyListeners('USER_UPDATED', { user })

    return { data: { user }, error: null }
  }

  async resetPasswordForEmail() {
    // No-op success
    return { data: {}, error: null }
  }
}

// ============================================
// TABLE WRITES
// ============================================

// Columns the production database computes when a row is read (it decrypts notes there)
function withComputedColumns(tableName, row) {
  if (tableName === 'orders') return { ...row, notes_text: row.notes ?? '' }
  if (tableName === 'order_edits') return { ...row, changes_text: row.changes ?? {} }
  return row
}

function withDefaults(tableName, row) {
  const newRow = { id: generateId(), ...row }
  if (tableName === 'assignments') {
    newRow.assigned_at ??= now()
    newRow.unassigned_at ??= null
    newRow.unassigned_by ??= null
  } else if (tableName === 'order_edits') {
    newRow.edited_at ??= now()
  } else {
    newRow.created_at ??= now()
  }
  return newRow
}

function insertRows(tableName, rows) {
  const inserted = rows.map(row => withDefaults(tableName, row))
  setTable(tableName, [...getTable(tableName), ...inserted])
  emitRealtimeEvent(tableName, 'INSERT', inserted)
  return inserted
}

function updateRows(tableName, matches, changes) {
  const oldRows = []
  const updated = []
  const rows = getTable(tableName).map(row => {
    if (!matches(row)) return row
    const newRow = { ...row, ...(typeof changes === 'function' ? changes(row) : changes) }
    oldRows.push(row)
    updated.push(newRow)
    return newRow
  })
  setTable(tableName, rows)
  emitRealtimeEvent(tableName, 'UPDATE', updated, oldRows)
  return updated
}

function deleteRows(tableName, matches) {
  const rows = getTable(tableName)
  const deleted = rows.filter(matches)
  setTable(tableName, rows.filter(row => !matches(row)))
  emitRealtimeEvent(tableName, 'DELETE', deleted)
  return deleted
}

const demoLogic = createDemoLogic({
  getTable,
  insertRows,
  updateRows,
  deleteRows,
  currentUserId: () => JSON.parse(sessionStorage.getItem('demo_auth_user') || 'null')?.id ?? null,
})

// ============================================
// FILTERS
// ============================================

// Splits "a.eq.1,and(b.gte.2,b.lte.3)" on commas outside parentheses
function splitTopLevel(text) {
  const parts = []
  let depth = 0
  let current = ''
  for (const char of text) {
    if (char === '(') depth++
    if (char === ')') depth--
    if (char === ',' && depth === 0) {
      parts.push(current)
      current = ''
    } else {
      current += char
    }
  }
  parts.push(current)
  return parts.map(part => part.trim()).filter(Boolean)
}

// SQL LIKE pattern: only % is used by the app, everything else is literal
function matchesLike(value, pattern) {
  const text = String(value ?? '').toLowerCase()
  const pieces = pattern.toLowerCase().split('%')
  const first = pieces[0]
  const last = pieces[pieces.length - 1]
  if (pieces.length === 1) return text === first
  if (!text.startsWith(first)) return false

  let position = first.length
  for (const piece of pieces.slice(1, -1)) {
    const found = text.indexOf(piece, position)
    if (found === -1) return false
    position = found + piece.length
  }
  return text.length - last.length >= position && text.endsWith(last)
}

function matchesFilter(row, { type, column, value }) {
  const actual = row[column]
  const isEmpty = actual === null || actual === undefined
  switch (type) {
    case 'eq':
      return actual === value
    case 'neq':
      return !isEmpty && actual !== value
    case 'is':
      return value === null ? isEmpty : actual === value
    case 'in':
      return value.includes(actual)
    case 'gte':
      return !isEmpty && actual >= value
    case 'lte':
      return !isEmpty && actual <= value
    case 'ilike':
      return matchesLike(actual, value)
    default:
      throw new Error(`Unsupported filter: ${type}`)
  }
}

// One condition of .or(): "plate.ilike.%KR%" or "and(date.gte.X,date.lte.Y)"
function parseCondition(condition) {
  if (condition.startsWith('and(') && condition.endsWith(')')) {
    const nested = splitTopLevel(condition.slice(4, -1)).map(parseCondition)
    return row => nested.every(matches => matches(row))
  }
  const [column, type, ...rest] = condition.split('.')
  const raw = rest.join('.')
  const value = raw === 'null' ? null : raw
  return row => matchesFilter(row, { type, column, value })
}

// NULLs sort last ascending and first descending unless nullsFirst says otherwise, as in Postgres
function compareRows(a, b, orderings) {
  for (const { column, ascending, nullsFirst } of orderings) {
    const aVal = a[column] ?? null
    const bVal = b[column] ?? null
    if (aVal === bVal) continue
    if (aVal === null) return nullsFirst ? -1 : 1
    if (bVal === null) return nullsFirst ? 1 : -1
    const comparison = aVal > bVal ? 1 : -1
    return ascending ? comparison : -comparison
  }
  return 0
}

// ============================================
// JOINS
// ============================================

// Reads embedded resources out of a select string:
//   author:profiles!orders_created_by_fkey(id, name)   one related row
//   edits_count:order_edits(count)                     [{ count }] of child rows
//   mine:assignments!inner(user_id)                    child rows; parents without any are dropped
function parseEmbeds(columns) {
  return splitTopLevel(columns || '')
    .map(part => /^(?:(\w+):)?(\w+)(?:!(\w+))?\(([^)]*)\)$/.exec(part.replace(/\s+/g, ' ')))
    .filter(Boolean)
    .map(([, alias, table, hint, cols]) => ({
      alias: alias || table,
      table,
      hint,
      columns: cols.split(',').map(c => c.trim()),
    }))
}

function pickColumns(row, columns) {
  if (columns.includes('*')) return row
  return Object.fromEntries(columns.map(column => [column, row[column]]))
}

// ============================================
// QUERY BUILDER
// ============================================

class QueryBuilder {
  constructor(tableName) {
    this.tableName = tableName
    this.filters = []
    this.orFilters = []
    this.orderings = []
    this.singleMode = null // 'single' | 'maybeSingle' | null
    this.columns = null
    this.countMode = false
    this.headOnly = false
    this.limitVal = null
    this.rangeVal = null
    this.insertData = null
    this.updateData = null
    this.deleteMode = false
  }

  select(columns = '*', { count, head = false } = {}) {
    this.columns = columns
    this.countMode = Boolean(count)
    this.headOnly = head
    return this
  }

  insert(data) {
    this.insertData = Array.isArray(data) ? data : [data]
    return this
  }

  update(data) {
    this.updateData = data
    return this
  }

  delete() {
    this.deleteMode = true
    return this
  }

  addFilter(type, column, value) {
    this.filters.push({ type, column, value })
    return this
  }

  eq(column, value) { return this.addFilter('eq', column, value) }
  neq(column, value) { return this.addFilter('neq', column, value) }
  is(column, value) { return this.addFilter('is', column, value) }
  in(column, values) { return this.addFilter('in', column, values) }
  gte(column, value) { return this.addFilter('gte', column, value) }
  lte(column, value) { return this.addFilter('lte', column, value) }
  ilike(column, pattern) { return this.addFilter('ilike', column, pattern) }

  or(filterString) {
    this.orFilters.push(splitTopLevel(filterString).map(parseCondition))
    return this
  }

  order(column, { ascending = true, nullsFirst = !ascending } = {}) {
    this.orderings.push({ column, ascending, nullsFirst })
    return this
  }

  limit(n) {
    this.limitVal = n
    return this
  }

  range(from, to) {
    this.rangeVal = { from, to }
    return this
  }

  single() {
    this.singleMode = 'single'
    return this
  }

  maybeSingle() {
    this.singleMode = 'maybeSingle'
    return this
  }

  // Filters on the table itself; "alias.column" filters belong to an embedded resource
  matches(row) {
    const readable = withComputedColumns(this.tableName, row)
    return (
      this.filters.every(f => f.column.includes('.') || matchesFilter(readable, f)) &&
      this.orFilters.every(conditions => conditions.some(matches => matches(readable)))
    )
  }

  resolveEmbeds(rows) {
    const embeds = parseEmbeds(this.columns)
    let result = rows.map(row => withComputedColumns(this.tableName, row))

    for (const embed of embeds) {
      const related = getTable(embed.table)
      const childKey = `${this.tableName.replace(/s$/, '')}_id` // orders -> order_id
      const isChild = embed.columns.includes('count') || embed.hint === 'inner'

      if (isChild) {
        const filters = this.filters
          .filter(f => f.column.startsWith(`${embed.alias}.`))
          .map(f => ({ ...f, column: f.column.slice(embed.alias.length + 1) }))
        const childrenByParent = new Map()
        for (const child of related) {
          if (!filters.every(f => matchesFilter(child, f))) continue
          const siblings = childrenByParent.get(child[childKey]) || []
          siblings.push(child)
          childrenByParent.set(child[childKey], siblings)
        }
        result = result.map(row => {
          const children = childrenByParent.get(row.id) || []
          return {
            ...row,
            [embed.alias]: embed.columns.includes('count')
              ? [{ count: children.length }]
              : children.map(child => pickColumns(child, embed.columns)),
          }
        })
        if (embed.hint === 'inner') result = result.filter(row => row[embed.alias].length > 0)
      } else {
        // assignments_user_id_fkey -> user_id
        const foreignKey = embed.hint
          ? embed.hint.slice(this.tableName.length + 1).replace(/_fkey$/, '')
          : `${embed.table.replace(/s$/, '')}_id`
        result = result.map(row => {
          const match = related.find(item => item.id === row[foreignKey])
          return { ...row, [embed.alias]: match ? pickColumns(match, embed.columns) : null }
        })
      }
    }

    return result
  }

  async execute() {
    if (this.insertData) {
      if (this.tableName === 'assignments' && this.hasDuplicateAssignment()) {
        return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } }
      }
      const inserted = insertRows(this.tableName, this.insertData)
      demoLogic.afterInsert(this.tableName, inserted)
      return this.applyTerminal(this.resolveEmbeds(inserted))
    }

    const matches = row => this.matches(row)

    if (this.updateData !== null) {
      return this.applyTerminal(this.resolveEmbeds(updateRows(this.tableName, matches, this.updateData)))
    }

    if (this.deleteMode) {
      return { data: deleteRows(this.tableName, matches), error: null }
    }

    let data = this.resolveEmbeds(getTable(this.tableName).filter(matches))
    const count = this.countMode ? data.length : null
    if (this.headOnly) return { data: null, count, error: null }

    if (this.orderings.length > 0) data.sort((a, b) => compareRows(a, b, this.orderings))
    if (this.rangeVal) data = data.slice(this.rangeVal.from, this.rangeVal.to + 1)
    if (this.limitVal !== null) data = data.slice(0, this.limitVal)

    return { ...this.applyTerminal(data), count }
  }

  // Unique index of the production database: one active assignment per person and order
  hasDuplicateAssignment() {
    const active = getTable('assignments').filter(a => !a.unassigned_at)
    return this.insertData.some(row =>
      active.some(a => a.order_id === row.order_id && a.user_id === row.user_id)
    )
  }

  applyTerminal(data) {
    if (!this.singleMode) return { data, error: null }
    if (data.length > 1) return { data: null, error: { message: 'Multiple rows returned' } }
    if (data.length === 0 && this.singleMode === 'single') {
      return { data: null, error: { message: 'No rows returned' } }
    }
    return { data: data[0] ?? null, error: null }
  }

  // Thenable for async/await support
  then(onFulfilled, onRejected) {
    return this.execute().then(onFulfilled, onRejected)
  }

  catch(onRejected) {
    return this.execute().catch(onRejected)
  }

  finally(onFinally) {
    return this.execute().finally(onFinally)
  }
}

// ============================================
// CHANNEL / REALTIME
// ============================================

const globalDemoChannels = []

// Channel filters have the form "user_id=eq.<value>"
function matchesChannelFilter(filter, row) {
  if (!filter) return true
  const [column, condition] = filter.split('=')
  return String(row[column]) === condition.replace(/^eq\./, '')
}

function emitRealtimeEvent(tableName, eventType, rows, oldRows = null) {
  if (rows.length === 0) return
  setTimeout(() => {
    for (const channel of [...globalDemoChannels]) {
      for (const { event, config, callback } of channel.listeners) {
        if (event !== 'postgres_changes') continue
        if (config.event !== '*' && config.event !== eventType) continue
        if (config.table && config.table !== tableName) continue
        rows.forEach((row, index) => {
          if (!matchesChannelFilter(config.filter, row)) return
          callback({
            eventType,
            new: eventType === 'DELETE' ? {} : row,
            old: eventType === 'DELETE' ? row : (oldRows ? oldRows[index] : {}),
          })
        })
      }
    }
  }, 50) // 50ms delay
}

class ChannelMock {
  constructor(name) {
    this.name = name
    this.listeners = []
    globalDemoChannels.push(this)
  }

  on(event, config, callback) {
    this.listeners.push({ event, config, callback })
    return this
  }

  subscribe(callback) {
    // Simulate subscription
    setTimeout(() => {
      callback?.('SUBSCRIBED', this.name)
    }, 10)
    return this
  }
}

function removeChannel(channel) {
  const idx = globalDemoChannels.indexOf(channel)
  if (idx > -1) {
    globalDemoChannels.splice(idx, 1)
  }
}

// ============================================
// FUNCTIONS INVOKE (Edge Functions)
// ============================================

async function invokeFunction(functionName, { body } = {}) {
  switch (functionName) {
    case 'admin-actions': {
      const { action } = body

      // List users
      if (action === 'list-users') {
        const profiles = getTable('profiles')

        // Mock auth users with emails
        const users = profiles.map((p, idx) => ({
          id: p.id,
          email: idx === 0 ? 'admin@rentalapp.demo' : `user${idx}@rentalapp.demo`,
          name: p.name,
          role: p.role,
          created_at: p.created_at,
          last_sign_in: now(),
          confirmed: true,
        }))

        return { data: { users }, error: null }
      }

      // Invite user
      if (action === 'invite') {
        const { email } = body
        const newProfile = {
          id: generateId(),
          name: email.split('@')[0],
          role: 'user',
          created_at: now(),
        }

        const profiles = getTable('profiles')
        profiles.push(newProfile)
        setTable('profiles', profiles)

        return { data: { success: true, userId: newProfile.id }, error: null }
      }

      // Delete user
      if (action === 'delete-user') {
        const { userId } = body

        // Same cascade as in the production database
        deleteRows('profiles', p => p.id === userId)
        for (const table of ['assignments', 'availability', 'availability_unlock_requests', 'notifications']) {
          deleteRows(table, row => row.user_id === userId)
        }
        deleteRows('assignment_requests', r => r.requester_id === userId || r.target_user_id === userId)

        return { data: { success: true }, error: null }
      }

      return { data: null, error: { message: 'Unknown action' } }
    }

    case 'send-push':
      // No-op in demo mode (push disabled)
      return { data: { success: true, sent: 0, message: 'Push disabled in demo mode' }, error: null }

    default:
      return { data: null, error: { message: `Unknown function: ${functionName}` } }
  }
}

// ============================================
// CLIENT FACTORY
// ============================================

function createDemoClient() {
  return {
    auth: new AuthMock(),
    from: (table) => new QueryBuilder(table),
    channel: (name) => new ChannelMock(name),
    removeChannel,
    functions: {
      invoke: invokeFunction,
    },
    rpc: demoLogic.rpc,
  }
}

export { createDemoClient }
