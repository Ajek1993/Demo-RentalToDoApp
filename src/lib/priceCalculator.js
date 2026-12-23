import { pricingRules, distanceRules, distancePrices, defaultPrice, krakowPrice } from './pricingRules'
import { detectCityInLocation } from './cityService'
import { detectPostalCodeInLocation } from './postalCodeService'

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Sprawdza czy keyword występuje w tekście jako osobne słowo / fraza,
// żeby "nord" nie matchowało "nordycka", a "wrocław" nie matchował "wrocławska".
function containsAsWord(text, keyword) {
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(keyword)}([^\\p{L}\\p{N}]|$)`, 'iu')
  return re.test(text)
}

/**
 * Parsuje string lokalizacji i wyodrębnia komponenty
 * @param {string} locationString - np. "wydanie Balice OC", "transfer serwis Nord"
 * @returns {{ operationType: string, hasOC: boolean, hasSerwis: boolean, location: string, distanceKm: number|null }}
 */
export function parseLocation(locationString) {
  if (!locationString) {
    return {
      operationType: '',
      hasOC: false,
      hasSerwis: false,
      location: '',
      distanceKm: null
    }
  }

  const str = locationString.toLowerCase().trim()

  // Wykryj typ operacji
  let operationType = ''
  if (str.includes('wydanie')) operationType = 'wydanie'
  else if (str.includes('odbiór') || str.includes('odbior')) operationType = 'odbiór'
  else if (str.includes('transfer')) operationType = 'transfer'

  // Wykryj flagę OC
  const hasOC = /\boc\b/i.test(str)

  // Wykryj flagę serwis/blacharnia/komis
  const hasSerwis = str.includes('serwis')
  const hasBlacharnia = str.includes('blacharnia')
  const hasKomis = str.includes('komis')
  const hasServiceType = hasSerwis || hasBlacharnia || hasKomis

  // Wykryj dystans w km
  let distanceKm = null
  const distanceMatch = str.match(/(\d+)\s*km/)
  if (distanceMatch) {
    distanceKm = parseInt(distanceMatch[1], 10)
  }

  // Pozostała lokalizacja (usuń typ operacji, OC, serwis, blacharnia, komis)
  let location = str
    .replace(/wydanie/gi, '')
    .replace(/odbiór/gi, '')
    .replace(/odbior/gi, '')
    .replace(/transfer/gi, '')
    .replace(/\boc\b/gi, '')
    .replace(/serwis/gi, '')
    .replace(/blacharnia/gi, '')
    .replace(/komis/gi, '')
    .trim()

  return {
    operationType,
    hasOC,
    hasSerwis,
    hasBlacharnia,
    hasKomis,
    hasServiceType,
    location,
    distanceKm
  }
}

/**
 * Parsuje lokalizację i ustala dystans oraz strefę (async)
 *
 * Kolejność źródeł dystansu: wpisane "XXkm" → kod pocztowy → miasto z bazy.
 * Wpisany dystans to świadoma korekta, kod jest dokładniejszy niż nazwa miejscowości,
 * a lista miast zostaje jako fallback dla adresu bez kodu.
 *
 * Strefa ('city' = Kraków, 'outside' = poza Krakowem, null = nieznana) pochodzi
 * z kodu, a gdy go nie ma — z miasta z listy (Krakowa nie ma na liście).
 *
 * @param {string} locationString - np. "wydanie Warszawa ul. Puławska"
 * @returns {Promise<{ operationType: string, hasOC: boolean, hasSerwis: boolean, location: string, distanceKm: number|null, distanceSource: string|null, zone: string|null, postalCode: string|null, place: string|null, unknownPostalCode: boolean, detectedCity: string|null, detectedCityName: string|null }>}
 */
export async function parseLocationAsync(locationString) {
  const parsed = parseLocation(locationString)
  parsed.distanceSource = parsed.distanceKm !== null ? 'manual' : null
  parsed.detectedCity = null
  parsed.detectedCityName = null
  parsed.zone = null
  parsed.postalCode = null
  parsed.place = null
  parsed.unknownPostalCode = false

  const postal = await detectPostalCodeInLocation(locationString)
  if (postal) {
    parsed.postalCode = postal.code
    parsed.unknownPostalCode = postal.unknown
    if (!postal.unknown) {
      parsed.place = postal.place
      parsed.zone = postal.inKrakow ? 'city' : 'outside'
      if (parsed.distanceKm === null) {
        parsed.distanceKm = postal.distanceKm
        parsed.distanceSource = 'postal'
      }
    }
  }

  // Lista miast nie jest potrzebna, gdy kod już dał dystans
  if (parsed.distanceSource !== 'postal') {
    const { city, cityName, distanceKm } = await detectCityInLocation(locationString)
    if (distanceKm !== null) {
      parsed.detectedCity = city
      parsed.detectedCityName = cityName
      if (parsed.distanceKm === null) {
        parsed.distanceKm = distanceKm
        parsed.distanceSource = 'city'
      }
    }
    if (parsed.zone === null && city !== null) {
      parsed.zone = 'outside'
    }
  }

  return parsed
}

/**
 * Oblicza cenę na podstawie lokalizacji i firmy ubezpieczeniowej
 * @param {string} locationString - string lokalizacji ze zlecenia
 * @param {string} insuranceCompany - firma ubezpieczeniowa (opcjonalne)
 * @param {Object} options - opcje dodatkowe
 * @param {boolean} options.isOneWay - czy kurs tylko w jedną stronę (mnożnik x1,5 dla >100km)
 * @param {number} options.distanceKm - dystans w km (jeśli już wykryty)
 * @param {string} options.zone - 'city' (Kraków), 'outside' (poza Krakowem) lub null, gdy nieznane
 * @returns {{ price: number, ruleId: string, ruleName: string, confidence: 'high'|'medium'|'low', distanceKm: number|null, isOneWayApplied: boolean, zone: string|null }}
 */
export function calculatePrice(locationString, insuranceCompany = '', options = {}) {
  const { isOneWay = false, distanceKm: providedDistance = null, zone = null } = options
  const parsed = parseLocation(locationString)
  const locationLower = (locationString || '').toLowerCase()
  const insuranceLower = (insuranceCompany || '').toLowerCase()

  // Użyj dostarczonego dystansu lub wykrytego z parsowania
  const distanceKm = providedDistance !== null ? providedDistance : parsed.distanceKm

  // Sprawdź czy OC jest w insurance_company nawet jeśli nie ma w location
  const hasOC = parsed.hasOC || insuranceLower.length > 0

  // Sortuj reguły po priorytecie
  const sortedRules = [...pricingRules].sort((a, b) => a.priority - b.priority)

  for (const rule of sortedRules) {
    // Sprawdź typ operacji
    if (rule.operationTypes.length > 0 && parsed.operationType) {
      if (!rule.operationTypes.includes(parsed.operationType)) {
        continue
      }
    }

    // Sprawdź wymaganie serwisu
    if (rule.requiresSerwis && !parsed.hasSerwis) {
      continue
    }

    // Sprawdź wymaganie typu serwisowego (serwis/blacharnia/komis)
    if (rule.requiresServiceType && !parsed.hasServiceType) {
      continue
    }

    // Sprawdź wymaganie OC
    if (rule.requiresOC && !hasOC) {
      continue
    }

    // Reguły opisujące Kraków ustępują, gdy adres jest na pewno poza miastem:
    // cenę wyznacza wtedy tabela dystansowa (OC poza Krakowem liczone z dystansu)
    if (rule.cityOnly && zone === 'outside') {
      continue
    }

    // Sprawdź słowa kluczowe lokalizacji (jako osobne słowa)
    const hasKeyword = rule.locationKeywords.some(keyword =>
      containsAsWord(locationLower, keyword.toLowerCase()) ||
      containsAsWord(insuranceLower, keyword.toLowerCase())
    )

    if (!hasKeyword && rule.locationKeywords.length > 0) {
      continue
    }

    // Sprawdź słowa wykluczające (jako osobne słowa)
    const hasExcluded = rule.excludeKeywords.some(keyword =>
      containsAsWord(locationLower, keyword.toLowerCase())
    )

    if (hasExcluded) {
      continue
    }

    // Reguła pasuje
    let price = rule.price
    let confidence = 'high'
    let isOneWayApplied = false

    // Dodatkowa opłata za dystans powyżej 100km
    if (distanceKm && distanceKm > distanceRules.threshold) {
      const extraKm = distanceKm - distanceRules.threshold
      const increments = Math.ceil(extraKm / distanceRules.increment)
      price += increments * distanceRules.pricePerIncrement
      confidence = 'medium'

      // Mnożnik x1,5 dla kursów w jedną stronę powyżej 100km
      if (isOneWay) {
        price = Math.round(price * 1.5)
        isOneWayApplied = true
      }
    }

    return {
      price,
      ruleId: rule.id,
      ruleName: rule.name,
      confidence,
      distanceKm,
      isOneWayApplied,
      zone
    }
  }

  // Żadna reguła nie pasuje - użyj kalkulacji dystansowej
  if (distanceKm !== null) {
    // Kod w Krakowie to kurs miejski; wpisany dystans powyżej 100 km
    // mówi jednak, że miejsce jest daleko, więc wygrywa tabela
    const inCity = zone === 'city' && distanceKm <= distanceRules.threshold
    let price = inCity ? krakowPrice : calculateDistancePrice(distanceKm)
    let isOneWayApplied = false

    // Mnożnik x1,5 dla kursów w jedną stronę powyżej 100km
    if (isOneWay && distanceKm > distanceRules.threshold) {
      price = Math.round(price * 1.5)
      isOneWayApplied = true
    }

    return {
      price,
      ruleId: inCity ? 'krakow_zone' : 'distance_calculated',
      ruleName: inCity ? 'Kraków' : `Dystans ${distanceKm}km`,
      confidence: inCity ? 'high' : 'medium',
      distanceKm,
      isOneWayApplied,
      zone
    }
  }

  // Żadna reguła nie pasuje - zwróć domyślną cenę
  return {
    price: defaultPrice,
    ruleId: 'default',
    ruleName: 'Domyślna cena',
    confidence: 'low',
    distanceKm: null,
    isOneWayApplied: false,
    zone
  }
}

/**
 * Oblicza cenę asynchronicznie - wykrywa miasta z bazy
 * @param {string} locationString - string lokalizacji ze zlecenia
 * @param {string} insuranceCompany - firma ubezpieczeniowa (opcjonalne)
 * @param {Object} options - opcje dodatkowe
 * @param {boolean} options.isOneWay - czy kurs tylko w jedną stronę
 * @returns {Promise<{ price: number, ruleId: string, ruleName: string, confidence: 'high'|'medium'|'low', distanceKm: number|null, isOneWayApplied: boolean, zone: string|null, distanceSource: string|null, postalCode: string|null, place: string|null, unknownPostalCode: boolean, detectedCity: string|null, detectedCityName: string|null }>}
 */
export async function calculatePriceAsync(locationString, insuranceCompany = '', options = {}) {
  const parsed = await parseLocationAsync(locationString)
  const result = calculatePrice(locationString, insuranceCompany, {
    ...options,
    distanceKm: parsed.distanceKm,
    zone: parsed.zone
  })

  return {
    ...result,
    distanceSource: parsed.distanceSource,
    postalCode: parsed.postalCode,
    place: parsed.place,
    unknownPostalCode: parsed.unknownPostalCode,
    detectedCity: parsed.detectedCity,
    detectedCityName: parsed.detectedCityName
  }
}

/**
 * Oblicza cenę dla dystansu powyżej 100km
 * @param {number} distanceKm - dystans w km
 * @returns {number} - cena
 */
export function calculateDistancePrice(distanceKm) {
  if (distanceKm <= 40) {
    return distancePrices.upTo40
  }
  if (distanceKm <= 100) {
    return distancePrices.upTo100
  }

  // Powyżej 100km: stawka do 100km + dopłata za każde rozpoczęte 50km powyżej 100km
  const extraKm = distanceKm - distanceRules.threshold
  const increments = Math.ceil(extraKm / distanceRules.increment)
  return distancePrices.upTo100 + (increments * distanceRules.pricePerIncrement)
}
