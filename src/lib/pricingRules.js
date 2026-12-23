/**
 * Reguły cenowe dla kursów
 * Priorytet: niższa liczba = wyższy priorytet (sprawdzana wcześniej)
 */

// Cennik i miejsca w demo są fikcyjne

// Kurs w granicach Krakowa
export const krakowPrice = 50

// Stawki dystansowe poza Krakowem
export const distancePrices = {
  upTo40: 60,
  upTo100: 90
}

// Kod pocztowy oddziału — dystans kursu liczony jest od środka tego kodu
export const OFFICE_POSTAL_CODE = '30-001'

// Droga jest ok. 1,2 razy dłuższa niż linia prosta (mediana dla miast z public/cities.csv)
export const ROAD_FACTOR = 1.2

export const pricingRules = [
  // Transfer/odbiór serwis/blacharnia/komis - najwyższy priorytet
  {
    id: 'transfer_nord',
    name: 'Transfer/odbiór serwis/blacharnia/komis Nord',
    operationTypes: ['transfer', 'odbiór'],
    locationKeywords: ['nord'],
    excludeKeywords: [],
    requiresOC: false,
    requiresSerwis: false, // może być serwis, blacharnia lub komis
    requiresServiceType: true, // wymaga słowa: serwis, blacharnia lub komis
    price: 30,
    priority: 1
  },
  {
    id: 'transfer_vistula',
    name: 'Transfer/odbiór serwis/blacharnia/komis Vistula',
    operationTypes: ['transfer', 'odbiór'],
    locationKeywords: ['vistula'],
    excludeKeywords: [],
    requiresOC: false,
    requiresSerwis: false,
    requiresServiceType: true,
    price: 40,
    priority: 2
  },

  // Moto Plaza - stała kwota (też bez OC)
  {
    id: 'moto_plaza',
    name: 'Wydanie/odbiór Moto Plaza',
    operationTypes: ['wydanie', 'odbiór'],
    locationKeywords: ['plaza'],
    excludeKeywords: [],
    requiresOC: false,
    price: 55,
    priority: 10
  },

  // OC ogólne (różne ubezpieczalnie)
  {
    id: 'oc_general',
    name: 'Wydanie/odbiór OC (ubezpieczalnie)',
    operationTypes: ['wydanie', 'odbiór'],
    locationKeywords: ['nord', 'vistula', 'aurora', 'horyzont', 'meridian', 'kraków', 'krakow'],
    excludeKeywords: ['balice'],
    requiresOC: true,
    // Tylko w Krakowie: gdy adres jest poza miastem, cenę wyznacza tabela dystansowa
    cityOnly: true,
    price: krakowPrice,
    priority: 20
  },

  // Balice i do 40km
  {
    id: 'balice_40km',
    name: 'Wydanie/odbiór Balice',
    operationTypes: ['wydanie', 'odbiór'],
    locationKeywords: ['balice'],
    excludeKeywords: [],
    requiresOC: false,
    price: distancePrices.upTo40,
    priority: 30
  },

  // Domyślna reguła dla wydanie/odbiór Kraków
  {
    id: 'krakow_default',
    name: 'Wydanie/odbiór Kraków',
    operationTypes: ['wydanie', 'odbiór'],
    locationKeywords: ['kraków', 'krakow'],
    excludeKeywords: ['balice'],
    requiresOC: false,
    cityOnly: true,
    price: krakowPrice,
    priority: 100
  }
]

// Dodatkowa opłata za każde 50km powyżej 100km
export const distanceRules = {
  threshold: 100,
  increment: 50,
  pricePerIncrement: 15
}

// Domyślna cena gdy żadna reguła nie pasuje
export const defaultPrice = 50
