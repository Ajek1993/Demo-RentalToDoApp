import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { OrderForm } from '../components/OrderForm'
import { calculatePriceAsync } from '../lib/priceCalculator'

// The price itself is covered by priceCalculator.test.js; here it is a stand-in
vi.mock('../lib/priceCalculator', () => ({ calculatePriceAsync: vi.fn() }))
vi.mock('../lib/vehicleService', () => ({ findVehicleByPlate: vi.fn().mockResolvedValue(null) }))

// One stable function: OrderForm lists fetchDateAvailability in an effect's deps
const { fetchDateAvailability } = vi.hoisted(() => ({
  fetchDateAvailability: vi.fn(),
}))

vi.mock('../hooks/useAvailability', () => ({
  useAvailability: () => ({ fetchDateAvailability }),
}))

// What calculatePriceAsync returns for an address nothing is known about
function estimate(overrides = {}) {
  return {
    price: 40,
    ruleId: 'default',
    ruleName: 'Domyślna cena',
    distanceKm: null,
    isOneWayApplied: false,
    zone: null,
    distanceSource: null,
    postalCode: null,
    place: null,
    unknownPostalCode: false,
    detectedCity: null,
    detectedCityName: null,
    ...overrides
  }
}

const ONE_WAY_ORDER = {
  id: 'order-1',
  plate: 'WX1234',
  date: '2026-12-12',
  time: '10:00',
  location: 'odbiór Rzeszów',
  notes: '',
  insurance_company: null,
  is_one_way: true
}

function typeLocation(value) {
  fireEvent.change(screen.getByLabelText(/lokalizacja/i), { target: { value } })
}

describe('OrderForm price preview', () => {
  const defaultProps = {
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    initialData: null
  }

  beforeEach(() => {
    vi.clearAllMocks()
    fetchDateAvailability.mockResolvedValue([])
    // mockReset also drops implementations left over by an earlier test
    calculatePriceAsync.mockReset().mockResolvedValue(estimate())
  })

  it('says so while the price is being calculated', () => {
    render(<OrderForm {...defaultProps} />)

    typeLocation('Kłaj 32-015')

    expect(screen.getByText('Liczenie dystansu…')).toBeInTheDocument()
  })

  it('shows the place, postal code, distance and amount for a code in the address', async () => {
    calculatePriceAsync.mockResolvedValue(
      estimate({
        price: 50,
        ruleId: 'distance_calculated',
        ruleName: 'Dystans 31km',
        distanceKm: 31,
        distanceSource: 'postal',
        postalCode: '32-015',
        place: 'Kłaj'
      })
    )
    render(<OrderForm {...defaultProps} />)

    typeLocation('Kłaj 32-015')

    expect(await screen.findByText('Kłaj (32-015), 31 km')).toBeInTheDocument()
    expect(screen.getByText('50 zł')).toBeInTheDocument()
    expect(calculatePriceAsync).toHaveBeenLastCalledWith('Kłaj 32-015', null, { isOneWay: false })
  })

  it('prices exactly the location that is saved', async () => {
    render(<OrderForm {...defaultProps} />)

    fireEvent.click(screen.getByRole('button', { name: 'wydanie' }))
    fireEvent.click(screen.getByLabelText(/oc sprawcy/i))
    typeLocation('Kłaj 32-015')

    await waitFor(() => {
      expect(calculatePriceAsync).toHaveBeenLastCalledWith('wydanie Kłaj 32-015 OC', 'PZU', { isOneWay: false })
    })
  })

  it('names the fixed rate behind an amount the distance does not explain', async () => {
    calculatePriceAsync.mockResolvedValue(
      estimate({
        price: 25,
        ruleId: 'transfer_nord',
        ruleName: 'Transfer/odbiór serwis/blacharnia/komis Nord',
        distanceKm: 8,
        distanceSource: 'postal',
        postalCode: '31-416',
        place: 'Kraków',
        zone: 'city'
      })
    )
    render(<OrderForm {...defaultProps} />)

    typeLocation('serwis Nord 31-416')

    expect(await screen.findByText('Kraków (31-416), 8 km')).toBeInTheDocument()
    expect(screen.getByText('25 zł')).toBeInTheDocument()
    expect(screen.getByText('stawka: Transfer/odbiór serwis/blacharnia/komis Nord')).toBeInTheDocument()
  })

  it('warns about a code missing from the data', async () => {
    calculatePriceAsync.mockResolvedValue(estimate({ unknownPostalCode: true, postalCode: '31-219' }))
    render(<OrderForm {...defaultProps} />)

    typeLocation('Budynek 5, 31-219')

    expect(await screen.findByText('Nieznany kod pocztowy 31-219. Wpisz dystans w km, np. 45 km.')).toBeInTheDocument()
    expect(screen.getByText('40 zł')).toBeInTheDocument()
  })

  it('tells how to get a price when nothing is recognised', async () => {
    render(<OrderForm {...defaultProps} />)

    typeLocation('Lotnisko')

    expect(await screen.findByText('Nie rozpoznano miejsca. Dodaj kod pocztowy (np. 31-128) albo dystans w km.')).toBeInTheDocument()
    expect(screen.getByText('Cena domyślna')).toBeInTheDocument()
  })

  it('does not keep the amount of the previous address', async () => {
    calculatePriceAsync.mockResolvedValueOnce(
      estimate({ price: 50, ruleId: 'distance_calculated', distanceKm: 31, distanceSource: 'postal', postalCode: '32-015', place: 'Kłaj' })
    )
    render(<OrderForm {...defaultProps} />)

    typeLocation('Kłaj 32-015')
    await screen.findByText('Kłaj (32-015), 31 km')

    // From now on the calculation never finishes
    calculatePriceAsync.mockImplementation(() => new Promise(() => {}))
    typeLocation('Rzeszów 35-001')

    expect(screen.queryByText('Kłaj (32-015), 31 km')).not.toBeInTheDocument()
    expect(screen.getByText('Liczenie dystansu…')).toBeInTheDocument()
  })
})

describe('OrderForm one-way flag', () => {
  const defaultProps = {
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    initialData: null
  }

  beforeEach(() => {
    vi.clearAllMocks()
    fetchDateAvailability.mockResolvedValue([])
    // mockReset also drops implementations left over by an earlier test
    calculatePriceAsync.mockReset().mockResolvedValue(estimate())
  })

  it('keeps the flag of an edited order when the distance stays unknown', async () => {
    render(<OrderForm {...defaultProps} initialData={ONE_WAY_ORDER} />)

    const oneWayBox = await screen.findByLabelText(/jedną stronę/i)
    expect(oneWayBox).toBeChecked()

    // The preview shows up once the estimate for this address has arrived
    expect(await screen.findByText('dodaj dystans w adresie, aby zastosować mnożnik ×1,5')).toBeInTheDocument()
    expect(oneWayBox).toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: /zapisz/i }))

    await waitFor(() => {
      expect(defaultProps.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ is_one_way: true, location: 'odbiór Rzeszów' }))
    })
  })

  it('clears the flag when the place turns out to be within 100 km', async () => {
    calculatePriceAsync.mockResolvedValue(
      estimate({ price: 70, ruleId: 'distance_calculated', distanceKm: 95, distanceSource: 'postal', postalCode: '33-100', place: 'Tarnów' })
    )
    render(<OrderForm {...defaultProps} initialData={{ ...ONE_WAY_ORDER, location: 'odbiór Tarnów 33-100' }} />)

    await screen.findByText('Tarnów (33-100), 95 km')

    await waitFor(() => {
      expect(screen.queryByLabelText(/jedną stronę/i)).not.toBeInTheDocument()
    })
  })

  it('offers the multiplier above 100 km and saves the flag with the order', async () => {
    calculatePriceAsync.mockImplementation(async (location, insurance, { isOneWay }) =>
      estimate({
        price: isOneWay ? 141 : 94,
        ruleId: 'distance_calculated',
        distanceKm: 177,
        distanceSource: 'postal',
        postalCode: '35-001',
        place: 'Rzeszów',
        isOneWayApplied: isOneWay
      })
    )
    render(<OrderForm {...defaultProps} />)

    expect(screen.queryByLabelText(/jedną stronę/i)).not.toBeInTheDocument()
    typeLocation('Rzeszów 35-001')

    fireEvent.click(await screen.findByLabelText(/jedną stronę/i))

    expect(await screen.findByText('141 zł')).toBeInTheDocument()
    expect(screen.getByText('w jedną stronę, ×1,5 (bez mnożnika 94 zł)')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/numer rejestracyjny/i), { target: { value: 'WX1234' } })
    fireEvent.change(screen.getByLabelText(/^data/i), { target: { value: '2026-12-12' } })
    fireEvent.click(screen.getByRole('button', { name: /zapisz/i }))

    await waitFor(() => {
      expect(defaultProps.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ is_one_way: true, location: 'Rzeszów 35-001' }))
    })
  })
})
