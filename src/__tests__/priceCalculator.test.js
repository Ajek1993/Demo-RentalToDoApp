import { describe, it, expect, vi, beforeEach } from 'vitest'
import { detectCityInLocation } from '../lib/cityService'
import { detectPostalCodeInLocation } from '../lib/postalCodeService'
import { calculatePrice, calculatePriceAsync, parseLocation, parseLocationAsync } from '../lib/priceCalculator'

// The calculator itself is pure; where the distance comes from is mocked here
vi.mock('../lib/cityService', () => ({ detectCityInLocation: vi.fn() }))
vi.mock('../lib/postalCodeService', () => ({ detectPostalCodeInLocation: vi.fn() }))

const NOTHING_FOUND = { city: null, distanceKm: null }

function withPostalCode(distanceKm, { inKrakow = false, code = '32-015', place = 'Miejscowość' } = {}) {
  detectPostalCodeInLocation.mockResolvedValue({ code, place, inKrakow, distanceKm, unknown: false })
}

function withUnknownPostalCode(code = '31-219') {
  detectPostalCodeInLocation.mockResolvedValue({ code, place: '', inKrakow: false, distanceKm: null, unknown: true })
}

function withCity(city, distanceKm) {
  detectCityInLocation.mockResolvedValue({ city, distanceKm })
}

function price(location, insurance = '', options = {}) {
  return calculatePriceAsync(location, insurance, options)
}

beforeEach(() => {
  detectPostalCodeInLocation.mockReset().mockResolvedValue(null)
  detectCityInLocation.mockReset().mockResolvedValue(NOTHING_FOUND)
})

describe('price by distance', () => {
  it.each([
    [40, 60],
    [41, 90],
    [100, 90],
    [101, 105],
    [150, 105],
    [151, 120],
    [295, 150]
  ])('at %i km charges %i zł', async (distanceKm, expected) => {
    withPostalCode(distanceKm)

    const result = await price('wydanie Miejscowość 32-015')

    expect(result.price).toBe(expected)
    expect(result.ruleId).toBe('distance_calculated')
    expect(result.distanceKm).toBe(distanceKm)
  })

  it.each([[6], [15], [39]])('charges 60 zł for a place %i km away outside Kraków', async distanceKm => {
    withPostalCode(distanceKm)

    expect((await price('wydanie Miejscowość 32-015')).price).toBe(60)
  })
})

describe('Kraków', () => {
  it('charges 50 zł for a postal code inside the city, also without the word Kraków', async () => {
    withPostalCode(6, { inKrakow: true, code: '30-001', place: 'Kraków' })

    const result = await price('wydanie ul. Karmelicka 20, 30-001')

    expect(result.price).toBe(50)
    expect(result.ruleId).toBe('krakow_zone')
    expect(result.zone).toBe('city')
  })

  it('prices by distance when a typed distance places the code far away', async () => {
    withPostalCode(4, { inKrakow: true, code: '30-001', place: 'Kraków' })

    expect((await price('wydanie 150 km 30-001')).price).toBe(105)
  })
})

describe('one-way courses', () => {
  it('applies x1.5 above 100 km', async () => {
    withPostalCode(150)

    const result = await price('odbiór Miejscowość 32-015', '', { isOneWay: true })

    expect(result.price).toBe(158)
    expect(result.isOneWayApplied).toBe(true)
  })

  it.each([[41], [100]])('does not apply x1.5 at %i km', async distanceKm => {
    withPostalCode(distanceKm)

    const result = await price('odbiór Miejscowość 32-015', '', { isOneWay: true })

    expect(result.price).toBe(90)
    expect(result.isOneWayApplied).toBe(false)
  })
})

describe('OC outside Kraków', () => {
  it.each([
    'wydanie Auto Horyzont OC',
    'wydanie Moto Nord OC',
    'odbiór Meridian Cars OC',
  ])('charges 50 zł for the fixed OC point in %s', async (location) => {
    const result = await price(location, 'PZU')

    expect(result.price).toBe(50)
    expect(result.ruleId).toBe('oc_general')
  })

  it('keeps 50 zł for OC in Kraków', async () => {
    withPostalCode(6, { inKrakow: true, code: '30-001', place: 'Kraków' })

    const result = await price('wydanie Salon Aurora 30-001 OC', 'PZU')

    expect(result.price).toBe(50)
    expect(result.ruleId).toBe('oc_general')
  })

  it('prices OC by distance outside Kraków, even with a keyword of the OC rule', async () => {
    withPostalCode(95, { code: '33-100', place: 'Tarnów' })

    const result = await price('wydanie Salon Aurora 33-100 Tarnów OC', 'PZU')

    expect(result.price).toBe(90)
  })

  it('prices OC by distance in a town of the list when the address has no code', async () => {
    withCity('tarnow', 80)

    expect((await price('wydanie Salon Aurora Tarnów OC', 'PZU')).price).toBe(90)
  })

  it('prices OC up to 40 km away at 60 zł', async () => {
    withPostalCode(31)

    expect((await price('wydanie Kłaj 32-015 OC', 'WARTA')).price).toBe(60)
  })

  it('keeps the old result when nothing is known about the place', async () => {
    expect((await price('wydanie Salon Aurora OC', 'PZU')).price).toBe(50)
  })

  it('takes the zone as an option in the synchronous calculation', () => {
    const location = 'wydanie Salon Aurora Tarnów OC'

    expect(calculatePrice(location, 'PZU', { zone: 'outside', distanceKm: 80 }).price).toBe(90)
    expect(calculatePrice(location, 'PZU', { zone: 'city', distanceKm: 6 }).price).toBe(50)
    expect(calculatePrice(location, 'PZU').price).toBe(50)
  })
})

describe('distance sources', () => {
  it('lets a typed distance beat the postal code', async () => {
    withPostalCode(31)

    const result = await price('wydanie 45 km 32-015')

    expect(result.price).toBe(90)
    expect(result.distanceSource).toBe('manual')
    expect(result.postalCode).toBe('32-015')
  })

  it('lets the postal code beat the town list', async () => {
    withPostalCode(98, { code: '34-500', place: 'Zakopane' })
    withCity('zakopane', 105)

    const result = await price('wydanie Zakopane 34-500')

    expect(result.price).toBe(90)
    expect(result.distanceSource).toBe('postal')
  })

  it.each(['wydanie 40 km', 'wydanie 40km'])('charges 60 zł for a typed "%s"', async location => {
    expect((await price(location)).price).toBe(60)
  })

  it('keeps 90 zł for typed distances above 40 km', async () => {
    expect((await price('wydanie 50km')).price).toBe(90)
    expect((await price('wydanie 100 km')).price).toBe(90)
  })

  it('falls back to the town list for a code missing from the data', async () => {
    withUnknownPostalCode('00-001')
    withCity('warszawa', 295)

    const result = await price('wydanie Warszawa 00-001')

    expect(result.price).toBe(150)
    expect(result.distanceSource).toBe('city')
    expect(result.postalCode).toBe('00-001')
    expect(result.unknownPostalCode).toBe(true)
  })

  it('charges the default price when nothing is recognised', async () => {
    const result = await price('wydanie tel. 12-345-67')

    expect(result.price).toBe(50)
    expect(result.ruleId).toBe('default')
    expect(result.zone).toBeNull()
    expect(result.distanceKm).toBeNull()
  })

  it('uses the town from the list as before when there is no code', async () => {
    withCity('wadowice', 45)

    const result = await price('wydanie Wadowice')

    expect(result.price).toBe(90)
    expect(result.detectedCity).toBe('wadowice')
  })
})

describe('keyword rules', () => {
  it('keep priority over the postal code', async () => {
    withPostalCode(8, { inKrakow: true, code: '31-416', place: 'Kraków' })
    expect((await price('transfer serwis Nord 31-416')).price).toBe(30)

    withPostalCode(16, { code: '32-083', place: 'Balice' })
    expect((await price('wydanie Balice 32-083')).price).toBe(60)

    withPostalCode(4, { inKrakow: true, code: '30-433', place: 'Kraków' })
    expect((await price('wydanie Plaza 30-433')).price).toBe(55)
  })

  it('are unchanged without a code', async () => {
    expect((await price('transfer komis Vistula')).price).toBe(40)
    expect((await price('wydanie Moto Plaza')).price).toBe(55)
    expect((await price('wydanie Balice OC')).price).toBe(60)
    expect((await price('wydanie Kraków')).price).toBe(50)
  })

  it('still add the distance surcharge above 100 km', async () => {
    withPostalCode(150, { code: '32-083', place: 'Balice' })

    expect((await price('wydanie Balice 32-083')).price).toBe(75)
    expect((await price('wydanie Balice 32-083', '', { isOneWay: true })).price).toBe(113)
  })

  it('do not push Kraków out of the city when a distance is typed', async () => {
    expect((await price('wydanie Kraków 5 km')).price).toBe(50)
  })
})

describe('parseLocation', () => {
  it('reads a typed distance', () => {
    expect(parseLocation('wydanie 45 km 32-015').distanceKm).toBe(45)
    expect(parseLocation('wydanie Kłaj 32-015').distanceKm).toBeNull()
  })
})

describe('parseLocationAsync', () => {
  it('describes the postal code behind the distance', async () => {
    withPostalCode(31, { code: '32-015', place: 'Kłaj' })

    const parsed = await parseLocationAsync('wydanie Kłaj 32-015')

    expect(parsed).toMatchObject({
      distanceKm: 31,
      distanceSource: 'postal',
      zone: 'outside',
      postalCode: '32-015',
      place: 'Kłaj',
      unknownPostalCode: false,
      detectedCity: null
    })
    expect(detectCityInLocation).not.toHaveBeenCalled()
  })

  it('keeps the zone of the code next to a typed distance', async () => {
    withPostalCode(4, { inKrakow: true, code: '30-001', place: 'Kraków' })

    const parsed = await parseLocationAsync('wydanie 5 km 30-001')

    expect(parsed.distanceSource).toBe('manual')
    expect(parsed.zone).toBe('city')
  })

  it('marks a town of the list as outside Kraków', async () => {
    withCity('tarnow', 80)

    const parsed = await parseLocationAsync('wydanie Tarnów')

    expect(parsed.distanceSource).toBe('city')
    expect(parsed.zone).toBe('outside')
  })

  it('leaves the zone unknown when there is only a typed distance', async () => {
    const parsed = await parseLocationAsync('wydanie 45 km')

    expect(parsed.distanceSource).toBe('manual')
    expect(parsed.zone).toBeNull()
  })
})
