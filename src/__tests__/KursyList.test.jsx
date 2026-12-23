import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { calculatePriceAsync } from '../lib/priceCalculator'
import { getPeriods } from '../lib/periods'
import KursyList from '../components/KursyList'

// The price itself is covered by priceCalculator.test.js; here it is a stand-in
vi.mock('../lib/priceCalculator', () => ({ calculatePriceAsync: vi.fn() }))
vi.mock('../lib/vehicleService', () => ({ findVehicleByPlate: vi.fn().mockResolvedValue(null) }))
vi.mock('exceljs', () => ({ default: { Workbook: class {} } }))

// Fabryka mocka jest hoistowana ponad importy, więc moduł z mockami ładujemy
// dynamicznie — inaczej vitest wywala się na TDZ ("Cannot access ... before initialization").
vi.mock('../lib/supabase', async () => {
  const mocks = await import('./mocks/supabase')
  return { supabase: mocks.mockSupabase }
})

import { mockSupabase, mockQueryBuilder, resetMocks } from './mocks/supabase'

const ORDER = { insurance_company: 'PZU', is_one_way: true }

// A date inside the period the panel opens with
const COURSE = {
  id: 'kurs-1',
  data: getPeriods(1)[0].start,
  nr_rej: 'WX1234',
  marka: 'Opel',
  adres: 'odbiór Rzeszów 35-001',
  kwota: 94,
  order_id: 'order-1',
  wykonawca: 'Jan Test'
}

// Renders the panel with one course and opens its editor
async function openEditor(course = COURSE, order = ORDER) {
  mockSupabase.from.mockImplementation(table =>
    mockQueryBuilder(table === 'orders' ? { data: order, error: null } : { data: [course], error: null })
  )
  render(<KursyList currentUser={{ id: 'user-1' }} profile={{ name: 'Jan Test' }} onClose={() => {}} />)

  fireEvent.click(await screen.findByRole('button', { name: /edytuj/i }))
}

describe('KursyList', () => {
  beforeEach(() => {
    resetMocks()
    calculatePriceAsync.mockReset()
  })

  it('recalculates with the insurer and the one-way flag of the linked order', async () => {
    calculatePriceAsync.mockResolvedValue({
      price: 141,
      place: 'Rzeszów',
      detectedCityName: null,
      distanceKm: 177,
      isOneWayApplied: true
    })
    await openEditor()

    fireEvent.click(screen.getByRole('button', { name: /przelicz ponownie/i }))

    await waitFor(() => {
      expect(calculatePriceAsync).toHaveBeenCalledWith('odbiór Rzeszów 35-001', 'PZU', { isOneWay: true })
    })
    await waitFor(() => {
      expect(screen.getByLabelText(/kwota/i)).toHaveValue(141)
    })
    expect(screen.getByText('Rzeszów, 177 km (w jedną stronę, ×1,5)')).toBeInTheDocument()
  })

  it('recalculates without extra data when the course has no linked order', async () => {
    calculatePriceAsync.mockResolvedValue({ price: 70, place: 'Tarnów', detectedCityName: null, distanceKm: 95, isOneWayApplied: false })
    await openEditor({ ...COURSE, order_id: null, adres: 'wydanie Tarnów 33-100' })

    fireEvent.click(screen.getByRole('button', { name: /przelicz ponownie/i }))

    await waitFor(() => {
      expect(calculatePriceAsync).toHaveBeenCalledWith('wydanie Tarnów 33-100', '', { isOneWay: false })
    })
    await waitFor(() => {
      expect(screen.getByLabelText(/kwota/i)).toHaveValue(70)
    })
    expect(screen.getByText('Tarnów, 95 km')).toBeInTheDocument()
    expect(mockSupabase.from).not.toHaveBeenCalledWith('orders')
  })

  it('says when the address of the course cannot be placed', async () => {
    calculatePriceAsync.mockResolvedValue({ price: 40, place: null, detectedCityName: null, distanceKm: null, isOneWayApplied: false })
    await openEditor()

    fireEvent.click(screen.getByRole('button', { name: /przelicz ponownie/i }))

    expect(await screen.findByText('Nie rozpoznano miejsca — cena domyślna')).toBeInTheDocument()
  })

  it('credits the source of the postal code data in the rate panel', async () => {
    await openEditor()

    fireEvent.click(screen.getByRole('button', { name: /stawki/i }))

    expect(screen.getByRole('link', { name: 'GeoNames' })).toHaveAttribute('href', 'https://www.geonames.org/')
    expect(screen.getByText(/kodzie pocztowym z adresu/i)).toBeInTheDocument()
  })
})
