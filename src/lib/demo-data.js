// Demo data seed for sessionStorage-based mock database.
// Every person, plate, phone number and business partner below is made up.
// Phone numbers use area numbers starting with 0, which are never assigned.

function generateId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0
    const v = c === 'x' ? r : (r & 0x3 | 0x8)
    return v.toString(16)
  })
}

const pad = n => String(n).padStart(2, '0')

// Local calendar day, not UTC: after midnight in Poland UTC still shows yesterday
function toDateString(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function getRelativeDate(daysOffset = 0) {
  const date = new Date()
  date.setDate(date.getDate() + daysOffset)
  return toDateString(date)
}

function getRelativeDateTime(daysOffset = 0, hour = 12) {
  const date = new Date()
  date.setDate(date.getDate() + daysOffset)
  date.setHours(hour, 0, 0, 0)
  return date.toISOString()
}

// For things that just happened: always in the past, whatever the time of day
function minutesAgo(minutes) {
  return new Date(Date.now() - minutes * 60000).toISOString()
}

const ADMIN = 'demo-admin-id'
const JAN = 'demo-user-1'
const PIOTR = 'demo-user-2'
const MARIA = 'demo-user-3'
const TOMASZ = 'demo-user-4'
const DRIVERS = [JAN, PIOTR, MARIA, TOMASZ]

const VEHICLES = {
  KR101DM: 'Toyota Corolla',
  KR214DM: 'Skoda Octavia',
  KR327DM: 'Hyundai Tucson',
  KR438DM: 'Kia Ceed',
  KR549DM: 'Volkswagen Golf',
  KR655DM: 'Ford Focus',
  KR762DM: 'Dacia Duster',
  KR873DM: 'Opel Astra',
  KR984DM: 'Renault Clio',
  WA120DM: 'BMW Seria 3',
  WA231DM: 'Audi A4',
  WA342DM: 'Volvo XC60'
}
const PLATES = Object.keys(VEHICLES)

// Completed courses of the past weeks. The price is what the calculator gives
// for the location (checked in demoData.test.js).
export const DEMO_COURSES = [
  { location: 'wydanie ul. Karmelicka 20, 31-128 Kraków', price: 50 },
  { location: 'odbiór Balice 32-083', price: 60 },
  { location: 'wydanie Salon Aurora OC', insurance: 'PZU', price: 50 },
  { location: 'wydanie Tarnów 33-100', price: 90 },
  { location: 'transfer serwis Nord', price: 30 },
  { location: 'odbiór Katowice 40-001', price: 90 },
  { location: 'wydanie Moto Plaza OC', insurance: 'WARTA', price: 55 },
  { location: 'wydanie Niepołomice 32-005', price: 60 },
  { location: 'odbiór Wrocław 50-001', oneWay: true, price: 225 },
  { location: 'wydanie Zakopane 34-500', price: 105 },
  { location: 'transfer komis Vistula', price: 40 },
  { location: 'wydanie Bochnia 32-700 OC', insurance: 'TUW', price: 90 },
  { location: 'odbiór Rzeszów 35-001', price: 120 }
]

const COMPLETED_COUNT = 64

// Current user from sessionStorage if available, otherwise the default admin
export function getDemoUser() {
  const stored = sessionStorage.getItem('demo_auth_user')
  if (stored) {
    return JSON.parse(stored)
  }
  return {
    id: ADMIN,
    email: 'admin@rentalapp.demo',
    user_metadata: { name: 'Anna Nowak' },
    aud: 'authenticated',
    created_at: getRelativeDateTime(-90, 10),
  }
}

function createProfiles() {
  return [
    { id: ADMIN, name: 'Anna Nowak', role: 'admin', created_at: getRelativeDateTime(-90, 10) },
    { id: JAN, name: 'Jan Kowalski', role: 'user', created_at: getRelativeDateTime(-85, 14) },
    { id: PIOTR, name: 'Piotr Lewandowski', role: 'user', created_at: getRelativeDateTime(-80, 9) },
    { id: MARIA, name: 'Maria Wójcik', role: 'user', created_at: getRelativeDateTime(-75, 11) },
    { id: TOMASZ, name: 'Tomasz Zieliński', role: 'user', created_at: getRelativeDateTime(-70, 16) },
  ]
}

function createOrder(fields) {
  return {
    id: generateId(),
    notes: '',
    status: 'active',
    insurance_company: null,
    is_one_way: false,
    is_assistance: false,
    notify_whatsapp: true,
    notify_push: true,
    created_by: ADMIN,
    created_at: minutesAgo(600),
    ...fields,
  }
}

function createAssignment(order, userId, fields) {
  return {
    id: generateId(),
    order_id: order.id,
    user_id: userId,
    assigned_by: userId,
    assigned_at: order.created_at,
    unassigned_at: null,
    unassigned_by: null,
    ...fields,
  }
}

function createHistory() {
  const orders = []
  const assignments = []
  const kursy = []

  for (let i = 0; i < COMPLETED_COUNT; i++) {
    const course = DEMO_COURSES[i % DEMO_COURSES.length]
    const day = -1 - i
    const plate = PLATES[(i * 5) % PLATES.length]
    const driver = DRIVERS[i % DRIVERS.length]
    const order = createOrder({
      plate,
      date: getRelativeDate(day),
      time: `${pad(8 + (i * 3) % 10)}:${i % 2 ? '30' : '00'}:00`,
      location: course.location,
      notes: i % 4 === 0 ? 'Dokumenty w schowku' : '',
      status: 'completed',
      insurance_company: course.insurance ?? null,
      is_one_way: Boolean(course.oneWay),
      created_at: getRelativeDateTime(day - 1, 12),
    })
    orders.push(order)
    assignments.push(createAssignment(order, driver))
    kursy.push({
      id: generateId(),
      user_id: driver,
      wykonawca_id: driver,
      order_id: order.id,
      data: order.date,
      nr_rej: plate,
      marka: VEHICLES[plate],
      adres: course.location,
      kwota: course.price,
      created_at: getRelativeDateTime(day, 20),
    })
  }

  return { orders, assignments, kursy }
}

// Drivers have the days up to next week filled in. Jan stops at tomorrow, so there
// are empty days to try out right after switching to his account.
function createAvailability() {
  const wholeDay = { is_full_day: true, is_unavailable: false, start_time: null, end_time: null }
  const absent = { is_full_day: false, is_unavailable: true, start_time: null, end_time: null }
  const hours = (from, to) => ({
    is_full_day: false, is_unavailable: false, start_time: `${from}:00`, end_time: `${to}:00`
  })
  const pattern = [
    [wholeDay], [hours('08:00', '16:00')], [hours('07:00', '11:00'), hours('15:00', '20:00')],
    [absent], [hours('12:00', '20:00')], [wholeDay], [hours('09:00', '14:00')]
  ]

  const rows = []
  DRIVERS.forEach((userId, driverIndex) => {
    const lastDay = userId === JAN ? 1 : 7
    for (let day = -7; day <= lastDay; day++) {
      for (const slot of pattern[(day + 7 + driverIndex * 2) % pattern.length]) {
        rows.push({
          id: generateId(),
          user_id: userId,
          date: getRelativeDate(day),
          created_at: getRelativeDateTime(-8, 10),
          ...slot,
        })
      }
    }
  })
  return rows
}

const DEMO_DATA_VERSION = 4

export function initializeDemoDatabase() {
  const currentVersion = sessionStorage.getItem('demo_data_version')
  if (sessionStorage.getItem('demo_initialized') && currentVersion === String(DEMO_DATA_VERSION)) {
    return // Already initialized with current version
  }

  const today = getRelativeDate(0)
  const tomorrow = getRelativeDate(1)
  const dayAfterTomorrow = getRelativeDate(2)
  const nextWeek = getRelativeDate(7)

  // === ACTIVE AND DELETED ORDERS ===
  const cityHandover = createOrder({
    plate: 'KR101DM', date: today, time: '08:00:00',
    location: 'wydanie ul. Karmelicka 20, 31-128 Kraków',
    notes: 'Klient czeka przy wejściu, tel. 12 000 00 01',
    created_at: minutesAgo(1500),
  })
  const ocHandover = createOrder({
    plate: 'KR214DM', date: today, time: '10:30:00',
    location: 'wydanie Salon Aurora OC',
    notes: 'Poinformować klienta, że PZU będzie dzwonić z ankietą',
    insurance_company: 'PZU',
    created_at: minutesAgo(1400),
  })
  const assistance = createOrder({
    plate: 'KR327DM', date: today, time: '14:00:00',
    location: 'wydanie Tarnów 33-100',
    notes: 'Auto po kolizji, kontakt do klientki: 12 000 00 02',
    is_assistance: true,
    created_at: minutesAgo(1300),
  })
  const serviceTransfer = createOrder({
    plate: 'KR438DM', date: tomorrow, time: '09:00:00',
    location: 'transfer serwis Nord',
    created_at: minutesAgo(1200),
  })
  const longTrip = createOrder({
    plate: 'WA120DM', date: tomorrow, time: '15:30:00',
    location: 'odbiór Wrocław 50-001',
    notes: 'Kluczyki w recepcji hotelu',
    is_one_way: true,
    created_at: minutesAgo(1100),
  })
  const airport = createOrder({
    plate: 'KR549DM', date: dayAfterTomorrow, time: '11:00:00',
    location: 'odbiór Balice 32-083',
    created_at: minutesAgo(180),
  })
  const partnerPickup = createOrder({
    plate: 'WA231DM', date: nextWeek, time: '08:30:00',
    location: 'odbiór Moto Plaza OC',
    insurance_company: 'WARTA',
    created_at: minutesAgo(25),
  })
  const activeOrders = [
    cityHandover, ocHandover, assistance, serviceTransfer, longTrip, airport, partnerPickup
  ]
  const deletedOrders = [
    createOrder({
      plate: 'KR655DM', date: today, time: '12:00:00', location: 'wydanie Bochnia 32-700',
      notes: 'Anulowane przez klienta', status: 'deleted', created_at: minutesAgo(2000),
    }),
    createOrder({
      plate: 'KR762DM', date: getRelativeDate(-2), time: '15:00:00', location: 'odbiór Balice 32-083',
      notes: 'Duplikat zlecenia', status: 'deleted', created_at: getRelativeDateTime(-3, 13),
    }),
  ]

  const history = createHistory()

  // === ASSIGNMENTS (airport and partnerPickup stay free) ===
  const byAdmin = { assigned_by: ADMIN }
  const assignments = [
    createAssignment(cityHandover, JAN, { assigned_at: minutesAgo(1450) }),
    createAssignment(cityHandover, PIOTR, { ...byAdmin, assigned_at: minutesAgo(1440) }),
    createAssignment(cityHandover, TOMASZ, {
      assigned_at: minutesAgo(1480), unassigned_at: minutesAgo(1455), unassigned_by: ADMIN
    }),
    createAssignment(ocHandover, ADMIN, { assigned_at: minutesAgo(1390) }),
    createAssignment(assistance, MARIA, { assigned_at: minutesAgo(1250) }),
    createAssignment(serviceTransfer, JAN, { ...byAdmin, assigned_at: minutesAgo(1150) }),
    createAssignment(longTrip, TOMASZ, { assigned_at: minutesAgo(1000) }),
    ...history.assignments,
  ]

  // === ORDER EDITS ===
  const orderEdits = [
    {
      id: generateId(), order_id: serviceTransfer.id, edited_by: ADMIN, edited_at: minutesAgo(90),
      changes: { time: ['08:00:00', '09:00:00'] },
    },
    {
      id: generateId(), order_id: cityHandover.id, edited_by: ADMIN, edited_at: minutesAgo(1460),
      changes: { location: ['wydanie Kraków', cityHandover.location] },
    },
    {
      id: generateId(), order_id: assistance.id, edited_by: MARIA, edited_at: minutesAgo(1200),
      changes: { notes: ['', assistance.notes] },
    },
  ]

  // === REQUESTS WAITING FOR THE ADMIN ===
  const transferRequest = {
    id: generateId(), order_id: assistance.id, requester_id: MARIA, type: 'transfer',
    target_user_id: PIOTR, reason: 'Wizyta u lekarza o tej godzinie', status: 'pending',
    resolved_by: null, resolved_at: null, created_at: minutesAgo(40),
  }
  const unlockRequest = {
    id: generateId(), user_id: TOMASZ, date: dayAfterTomorrow, reason: 'Zmiana planu zajęć',
    status: 'pending', resolved_by: null, resolved_at: null, created_at: minutesAgo(12),
  }

  // === NOTIFICATIONS ===
  const notification = (userId, type, actorId, createdAt, payload, orderId = null, readAt = null) => ({
    id: generateId(), user_id: userId, type, order_id: orderId, actor_id: actorId,
    payload, read_at: readAt, created_at: createdAt,
  })
  const orderCreated = order => DRIVERS.map(userId => notification(
    userId, 'order_created', ADMIN, order.created_at,
    { plate: order.plate, date: order.date, time: order.time.slice(0, 5), location: order.location },
    order.id
  ))
  const notifications = [
    notification(ADMIN, 'unlock_request_new', TOMASZ, unlockRequest.created_at, {
      request_id: unlockRequest.id, date: unlockRequest.date,
      requester_name: 'Tomasz Zieliński', reason: unlockRequest.reason,
    }),
    notification(ADMIN, 'request_new', MARIA, transferRequest.created_at, {
      request_id: transferRequest.id, request_type: 'transfer', plate: assistance.plate,
      date: assistance.date, time: '14:00', requester_name: 'Maria Wójcik',
      target_name: 'Piotr Lewandowski', reason: transferRequest.reason,
    }, assistance.id),
    ...orderCreated(partnerPickup),
    ...orderCreated(airport),
    notification(JAN, 'order_edited', ADMIN, minutesAgo(90), {
      plate: serviceTransfer.plate, changes: orderEdits[0].changes, notes_changed: false,
    }, serviceTransfer.id),
  ]

  const feedback = [
    {
      id: generateId(), user_id: JAN, created_at: getRelativeDateTime(-2, 12),
      message: 'Prośba o przekazanie zlecenia działa świetnie, nie trzeba już dzwonić.',
    },
    {
      id: generateId(), user_id: PIOTR, created_at: getRelativeDateTime(-5, 9),
      message: 'Filtrowanie po dacie bardzo pomocne.',
    },
  ]

  const tables = {
    profiles: createProfiles(),
    vehicles: Object.entries(VEHICLES).map(([plate, model]) => ({ id: plate, plate, model })),
    orders: [...activeOrders, ...deletedOrders, ...history.orders],
    assignments,
    order_edits: orderEdits,
    kursy: history.kursy,
    availability: createAvailability(),
    availability_unlock_requests: [unlockRequest],
    assignment_requests: [transferRequest],
    notifications,
    feedback,
    push_subscriptions: [],
  }

  Object.entries(tables).forEach(([tableName, data]) => {
    sessionStorage.setItem(`demo_db_${tableName}`, JSON.stringify(data))
  })

  sessionStorage.setItem('demo_initialized', 'true')
  sessionStorage.setItem('demo_data_version', String(DEMO_DATA_VERSION))
  sessionStorage.setItem('demo_auth_user', JSON.stringify(getDemoUser()))
}
