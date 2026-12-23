/**
 * Serwis do wyszukiwania modelu pojazdu po numerze rejestracyjnym
 * Dane pobierane z tabeli `vehicles` (odczyt tylko po zalogowaniu)
 */

import { supabase } from './supabase'
import { fetchAllRows } from './fetchAllRows'

let vehiclesCache = null
let loadingPromise = null

/**
 * Ładuje katalog pojazdów
 * @returns {Promise<Map<string, string>>} Mapa nr_rej -> model
 */
export async function loadVehicles() {
  if (vehiclesCache) return vehiclesCache

  // Zapobiegaj wielokrotnym równoległym requestom
  if (loadingPromise) return loadingPromise

  loadingPromise = (async () => {
    try {
      const { data, error } = await fetchAllRows(() =>
        supabase.from('vehicles').select('plate, model').order('plate')
      )
      if (error) throw error

      const vehicles = new Map(data.map(({ plate, model }) => [plate, model]))

      // Pustego wyniku nie zapamiętujemy, żeby kolejne wyszukiwanie spróbowało ponownie
      if (vehicles.size > 0) vehiclesCache = vehicles
      return vehicles
    } catch (error) {
      console.error('Błąd ładowania pojazdów:', error)
      return new Map()
    } finally {
      loadingPromise = null
    }
  })()

  return loadingPromise
}

/**
 * Znajduje model pojazdu po numerze rejestracyjnym
 * @param {string} plate - Numer rejestracyjny
 * @returns {Promise<string|null>} Model pojazdu lub null jeśli nie znaleziono
 */
export async function findVehicleByPlate(plate) {
  if (!plate) return null

  const vehicles = await loadVehicles()
  const normalizedPlate = plate.toUpperCase().replace(/\s+/g, '')

  return vehicles.get(normalizedPlate) || null
}

/**
 * Czyści cache (np. po aktualizacji katalogu pojazdów)
 */
export function clearVehiclesCache() {
  vehiclesCache = null
  loadingPromise = null
}
