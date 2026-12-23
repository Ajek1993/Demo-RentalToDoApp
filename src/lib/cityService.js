/**
 * Serwis do wyszukiwania miejscowości i ich dystansów od Krakowa
 */

let citiesCache = null
// Display name for every normalised city key, filled together with citiesCache
let cityNames = new Map()
let loadingPromise = null

/**
 * Ładuje bazę miejscowości z pliku CSV
 * @returns {Promise<Map<string, number>>} - mapa miasto -> dystans w km
 */
export async function loadCities() {
  if (citiesCache) {
    return citiesCache
  }

  // Jedno pobranie dla równoległych wywołań
  if (loadingPromise) {
    return loadingPromise
  }

  loadingPromise = (async () => {
    try {
      const response = await fetch('/cities.csv')
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const text = await response.text()
      const lines = text.trim().split('\n')
      const cities = new Map()
      const names = new Map()

      // Pomiń nagłówek
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim()
        if (!line) continue

        const [miasto, dystans] = line.split(',')
        if (miasto && dystans) {
          // Normalizuj nazwę miasta (małe litery, bez polskich znaków)
          const normalizedName = normalizeCity(miasto.trim())
          const distanceKm = parseInt(dystans.trim(), 10)
          if (!isNaN(distanceKm)) {
            cities.set(normalizedName, distanceKm)
            names.set(normalizedName, miasto.trim())
          }
        }
      }

      // Pustej listy nie zapamiętujemy (uszkodzony plik), żeby kolejne wyszukanie spróbowało ponownie
      if (cities.size > 0) {
        citiesCache = cities
        cityNames = names
      }
      return cities
    } catch (error) {
      // Porażki nie zapamiętujemy: wcześniej jedno nieudane pobranie oznaczało
      // cenę domyślną dla wszystkich kursów do przeładowania aplikacji
      console.error('Błąd ładowania cities.csv:', error)
      return new Map()
    } finally {
      loadingPromise = null
    }
  })()

  return loadingPromise
}

/**
 * Czyści cache listy miast
 */
export function clearCitiesCache() {
  citiesCache = null
  cityNames = new Map()
  loadingPromise = null
}

/**
 * Normalizuje nazwę miasta do porównań
 * @param {string} city - nazwa miasta
 * @returns {string} - znormalizowana nazwa
 */
function normalizeCity(city) {
  return city
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // usuń akcenty
    .replace(/ł/g, 'l')
    .replace(/ą/g, 'a')
    .replace(/ę/g, 'e')
    .replace(/ó/g, 'o')
    .replace(/ś/g, 's')
    .replace(/ć/g, 'c')
    .replace(/ń/g, 'n')
    .replace(/ź/g, 'z')
    .replace(/ż/g, 'z')
    .trim()
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Word-boundary match — nazwa miasta jako osobne słowo (lub fraza),
// dzięki czemu "wroclawska" nie matchuje "wroclaw".
function matchesAsWord(text, city) {
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(city)}([^\\p{L}\\p{N}]|$)`, 'iu')
  return re.test(text)
}

/**
 * Szuka dystansu dla podanej miejscowości
 * @param {string} cityName - nazwa miasta
 * @returns {Promise<number|null>} - dystans w km lub null jeśli nie znaleziono
 */
export async function findCityDistance(cityName) {
  const cities = await loadCities()
  const normalized = normalizeCity(cityName)

  // Dokładne dopasowanie
  if (cities.has(normalized)) {
    return cities.get(normalized)
  }

  // Częściowe dopasowanie tylko gdy nazwa miasta występuje jako osobne słowo
  for (const [city, distance] of cities) {
    if (matchesAsWord(normalized, city) || matchesAsWord(city, normalized)) {
      return distance
    }
  }

  return null
}

/**
 * Wykrywa miasto w stringu lokalizacji i zwraca jego dystans
 * @param {string} locationString - string lokalizacji np. "wydanie Warszawa ul. Puławska"
 * @returns {Promise<{city: string|null, cityName: string|null, distanceKm: number|null}>} - city to klucz po normalizacji, cityName to nazwa do wyświetlenia
 */
export async function detectCityInLocation(locationString) {
  if (!locationString) {
    return { city: null, cityName: null, distanceKm: null }
  }

  const cities = await loadCities()
  const normalizedLocation = normalizeCity(locationString)

  // Szukaj najdłuższego dopasowania (preferuj "Bielsko-Biała" nad "Biała"),
  // wymagając granicy słowa po obu stronach (żeby "Wrocławska" nie matchowała "Wrocław").
  let bestMatch = null
  let bestDistance = null
  let bestLength = 0

  for (const [city, distance] of cities) {
    if (city.length > bestLength && matchesAsWord(normalizedLocation, city)) {
      bestMatch = city
      bestDistance = distance
      bestLength = city.length
    }
  }

  return {
    city: bestMatch,
    cityName: bestMatch ? cityNames.get(bestMatch) || bestMatch : null,
    distanceKm: bestDistance
  }
}
