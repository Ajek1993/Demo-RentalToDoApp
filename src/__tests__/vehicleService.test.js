import { describe, it, expect, vi, beforeEach } from 'vitest'
import { findVehicleByPlate, clearVehiclesCache } from '../lib/vehicleService'
import { fetchAllRows } from '../lib/fetchAllRows'

vi.mock('../lib/supabase', () => ({ supabase: {} }))
vi.mock('../lib/fetchAllRows', () => ({ fetchAllRows: vi.fn() }))

const ROWS = [{ plate: 'KK417CK', model: 'HYUNDAI TUCSON PB 1.6 150' }]

describe('vehicleService', () => {
  beforeEach(() => {
    clearVehiclesCache()
    fetchAllRows.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('finds the model by plate', async () => {
    fetchAllRows.mockResolvedValue({ data: ROWS, error: null })

    expect(await findVehicleByPlate('KK417CK')).toBe('HYUNDAI TUCSON PB 1.6 150')
  })

  it('normalizes case and whitespace in the plate', async () => {
    fetchAllRows.mockResolvedValue({ data: ROWS, error: null })

    expect(await findVehicleByPlate(' kk 417ck ')).toBe('HYUNDAI TUCSON PB 1.6 150')
  })

  it('returns null for a plate outside the fleet', async () => {
    fetchAllRows.mockResolvedValue({ data: ROWS, error: null })

    expect(await findVehicleByPlate('KR12345')).toBeNull()
  })

  it('returns null without querying when the plate is empty', async () => {
    expect(await findVehicleByPlate('')).toBeNull()
    expect(fetchAllRows).not.toHaveBeenCalled()
  })

  it('caches a successful load', async () => {
    fetchAllRows.mockResolvedValue({ data: ROWS, error: null })

    await findVehicleByPlate('KK417CK')
    await findVehicleByPlate('KK417CK')

    expect(fetchAllRows).toHaveBeenCalledTimes(1)
  })

  it('does not cache a failed load', async () => {
    fetchAllRows.mockResolvedValueOnce({ data: [], error: new Error('offline') })
    fetchAllRows.mockResolvedValueOnce({ data: ROWS, error: null })

    expect(await findVehicleByPlate('KK417CK')).toBeNull()
    expect(await findVehicleByPlate('KK417CK')).toBe('HYUNDAI TUCSON PB 1.6 150')
  })
})
