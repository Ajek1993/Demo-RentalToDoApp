import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { DEMO_COURSES } from '../lib/demo-data'
import { calculatePriceAsync } from '../lib/priceCalculator'

beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn(async url => ({
    ok: true,
    status: 200,
    text: async () => readFileSync(`public${url}`, 'utf8')
  })))
})

afterAll(() => {
  vi.unstubAllGlobals()
})

describe('demo courses', () => {
  it.each(DEMO_COURSES)('$location costs $price zł', async ({ location, insurance, oneWay, price }) => {
    const result = await calculatePriceAsync(location, insurance, { isOneWay: Boolean(oneWay) })
    expect(result.price).toBe(price)
  })
})
