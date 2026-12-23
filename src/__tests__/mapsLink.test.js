import { describe, it, expect } from 'vitest'
import { cleanLocationForMaps, isExactAddress, resolveMapsAddress, getMapsUrl } from '../lib/mapsLink'
import { findFixedLocation } from '../lib/fixedLocations'

describe('cleanLocationForMaps', () => {
  it('strips the operation type, OC flag and distance hint', () => {
    expect(cleanLocationForMaps('wydanie Długa 12 Kraków OC')).toBe('Długa 12 Kraków')
    expect(cleanLocationForMaps('odbiór Rynek 5 Tarnów 80km')).toBe('Rynek 5 Tarnów')
  })
})

describe('isExactAddress', () => {
  it.each([
    'Długa 12 Kraków',
    'ul. Karmelicka 20/3',
    'Winnicka 27A',
    'Kłaj 32-015',
  ])('accepts %s', (text) => {
    expect(isExactAddress(text)).toBe(true)
  })

  it.each([
    'Balice',
    'Lotnisko Okęcie T1',
    'Tarnów 80km',
    'Kraków centrum',
  ])('rejects %s', (text) => {
    expect(isExactAddress(text)).toBe(false)
  })
})

describe('findFixedLocation', () => {
  it.each([
    ['wydanie Moto Plaza OC', 'moto_plaza'],
    ['wydanie Moto Nord OC', 'moto_nord'],
    ['transfer komis Vistula', 'auto_vistula'],
    ['odbiór Salon Aurora Wschód OC', 'salon_aurora_wschod'],
    ['wydanie Salon Aurora OC', 'salon_aurora'],
    ['wydanie Auto Horyzont OC', 'auto_horyzont'],
    ['wydanie Meridian Cars OC', 'meridian_cars'],
  ])('matches %s', (location, id) => {
    expect(findFixedLocation(location)?.id).toBe(id)
  })

  it('matches whole words only', () => {
    expect(findFixedLocation('wydanie Nordycka 3')).toBeNull()
    expect(findFixedLocation('wydanie Południkowa 50 Kraków')).toBeNull()
  })
})

describe('resolveMapsAddress', () => {
  it('resolves fixed points to their full address', () => {
    expect(resolveMapsAddress('wydanie Moto Plaza OC')).toBe('Rynek, 32-050 Skawina')
  })

  it('uses the typed address when it is exact', () => {
    expect(resolveMapsAddress('wydanie Długa 12 Kraków')).toBe('Długa 12 Kraków')
  })

  it('returns null for vague locations', () => {
    expect(resolveMapsAddress('wydanie Balice')).toBeNull()
    expect(getMapsUrl('wydanie Balice')).toBeNull()
  })

  it('builds an encoded Google Maps search URL', () => {
    expect(getMapsUrl('wydanie Długa 12 Kraków')).toBe(
      'https://www.google.com/maps/search/?api=1&query=D%C5%82uga%2012%20Krak%C3%B3w'
    )
  })
})
