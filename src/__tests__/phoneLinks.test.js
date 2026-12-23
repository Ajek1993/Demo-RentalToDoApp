import { describe, it, expect } from 'vitest'
import { splitPhones, toTelHref } from '../lib/phoneLinks'

const phonesIn = (text) => splitPhones(text).filter(p => p.type === 'phone').map(p => p.value)

describe('splitPhones', () => {
  it.each([
    ['Klient 600123456 czeka', '600123456'],
    ['tel. 600 123 456', '600 123 456'],
    ['tel. 600-123-456.', '600-123-456'],
    ['+48 600 123 456', '+48 600 123 456'],
    ['+48600123456', '+48600123456'],
    ['0048600123456', '0048600123456'],
    ['stacjonarny 12 345 67 89', '12 345 67 89'],
  ])('finds the phone in %s', (text, phone) => {
    expect(phonesIn(text)).toEqual([phone])
  })

  it('finds several phones', () => {
    expect(phonesIn('Jan 600123456, żona 512 345 678')).toEqual(['600123456', '512 345 678'])
  })

  it.each([
    'kod 30-444 Kraków',
    'data 2026-12-12 godz. 10:00',
    'rejestracja KR123456789',
    'kwota 1500 zł',
    'konto 12345678901234',
    'VIN WVWZZZ1JZXW000001',
  ])('ignores non-phones in %s', (text) => {
    expect(phonesIn(text)).toEqual([])
  })

  it('keeps the original text intact', () => {
    const text = 'Dzwonić 600 123 456 przed 10'
    expect(splitPhones(text).map(p => p.value).join('')).toBe(text)
  })

  it('returns no parts for empty notes', () => {
    expect(splitPhones('')).toEqual([])
    expect(splitPhones(null)).toEqual([])
  })
})

describe('toTelHref', () => {
  it.each([
    ['600 123 456', 'tel:+48600123456'],
    ['+48 600-123-456', 'tel:+48600123456'],
    ['0048600123456', 'tel:+48600123456'],
    ['12 345 67 89', 'tel:+48123456789'],
  ])('normalizes %s', (raw, href) => {
    expect(toTelHref(raw)).toBe(href)
  })
})
