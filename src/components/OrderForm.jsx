import { useState, useEffect, useCallback } from 'react'
import { useAvailability } from '../hooks/useAvailability'
import { findVehicleByPlate } from '../lib/vehicleService'
import { calculatePriceAsync } from '../lib/priceCalculator'
import { FIXED_LOCATIONS, findFixedLocation } from '../lib/fixedLocations'

const INSURANCE_COMPANIES = ['PZU', 'WARTA', 'VIG', 'ALLIANZ', 'TUW', 'INNE']

// Automatyczny dopisek w notatkach dla zleceń z PZU (przypomnienie o ankiecie z TU)
const PZU_SURVEY_NOTE = 'Poinformować klienta, że PZU będzie dzwonić z ankietą'

// Jak długo po ostatnim znaku w lokalizacji liczymy wycenę
const PREVIEW_DEBOUNCE_MS = 300

// Reguły, których kwota nie wymaga wyjaśnienia w podglądzie
const TABLE_RULES = ['distance_calculated', 'krakow_zone', 'default']

/**
 * Składa location zapisywane w zleceniu — tak samo dla podglądu, jak i przy zapisie
 * @returns {string} np. "wydanie Balice OC"
 */
function composeLocation(operationType, location, ocSprwacy) {
  return [operationType, location.trim(), ocSprwacy ? 'OC' : ''].filter(Boolean).join(' ')
}

/**
 * Podgląd wyceny pod polem lokalizacji: skąd wiadomo, jak daleko jest, i ile za to płacą.
 * estimate === null oznacza, że wycena właśnie jest liczona.
 */
function EstimatePreview({ estimate, isOneWay }) {
  if (!estimate) {
    return (
      <div className="price-preview" role="status">
        <p>Liczenie dystansu…</p>
      </div>
    )
  }

  const unknownCode = estimate.unknownPostalCode
  const isDefault = estimate.ruleId === 'default'

  let source
  if (estimate.distanceSource === 'postal') {
    source = `${estimate.place} (${estimate.postalCode}), ${estimate.distanceKm} km`
  } else if (estimate.distanceSource === 'manual') {
    source = `${estimate.distanceKm} km wpisane ręcznie`
  } else if (estimate.distanceSource === 'city') {
    source = `${estimate.detectedCityName}, ${estimate.distanceKm} km (z listy miast)`
  } else {
    source = 'Cena domyślna'
  }

  let message = null
  if (unknownCode) {
    message = `Nieznany kod pocztowy ${estimate.postalCode}. Wpisz dystans w km, np. 45 km.`
  } else if (isDefault) {
    message = 'Nie rozpoznano miejsca. Dodaj kod pocztowy (np. 31-128) albo dystans w km.'
  }

  const notes = []
  if (estimate.isOneWayApplied) {
    notes.push(`w jedną stronę, ×1,5 (bez mnożnika ${Math.round(estimate.price / 1.5)} zł)`)
  } else if (isOneWay && estimate.distanceKm === null) {
    notes.push('dodaj dystans w adresie, aby zastosować mnożnik ×1,5')
  }
  if (!TABLE_RULES.includes(estimate.ruleId)) {
    notes.push(`stawka: ${estimate.ruleName}`)
  }

  const tone = unknownCode ? 'price-preview-warning' : isDefault ? 'price-preview-quiet' : ''

  return (
    <div className={`price-preview ${tone}`} role="status">
      {message && <p>{message}</p>}
      <p className="price-preview-line">
        <span>{source}</span>
        <strong className="price-preview-amount">{estimate.price} zł</strong>
      </p>
      {notes.map(note => (
        <span key={note} className="price-preview-note">{note}</span>
      ))}
    </div>
  )
}

/**
 * Quick-pick of fixed handover points for OC orders. Picking one fills in the location;
 * the card then links that point's full address to Google Maps.
 */
function FixedLocationPicker({ location, onPick, disabled }) {
  const selectedId = findFixedLocation(location)?.id
  return (
    <div className="fixed-locations" role="group" aria-label="Stałe miejsca wydań">
      <span className="fixed-locations-hint">Stałe miejsca</span>
      <div className="fixed-locations-chips">
        {FIXED_LOCATIONS.map(entry => (
          <button
            key={entry.id}
            type="button"
            className={`fixed-location-chip ${selectedId === entry.id ? 'selected' : ''}`}
            aria-pressed={selectedId === entry.id}
            title={entry.address}
            onClick={() => onPick(entry.label)}
            disabled={disabled}
          >
            {entry.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * Parsuje string lokalizacji i wyodrębnia komponenty
 * @param {string} locationString - np. "transfer komis Vistula OC"
 * @returns {{ operationType: string, hasOC: boolean, cleanLocation: string }}
 */
function parseLocationString(locationString) {
  if (!locationString) {
    return { operationType: '', hasOC: false, cleanLocation: '' }
  }

  const str = locationString.trim()
  const strLower = str.toLowerCase()

  // Wykryj typ operacji
  let operationType = ''
  if (strLower.startsWith('wydanie ')) operationType = 'wydanie'
  else if (strLower.startsWith('odbiór ') || strLower.startsWith('odbior ')) operationType = 'odbiór'
  else if (strLower.startsWith('transfer ')) operationType = 'transfer'

  // Wykryj flagę OC (na końcu stringa)
  const hasOC = /\bOC\b/i.test(str)

  // Usuń typ operacji z początku i OC z końca
  let cleanLocation = str
  if (operationType) {
    cleanLocation = cleanLocation.replace(new RegExp(`^${operationType}\\s+`, 'i'), '')
  }
  cleanLocation = cleanLocation.replace(/\s+OC\b/gi, '').trim()

  return { operationType, hasOC, cleanLocation }
}

export function OrderForm({ onSubmit, initialData, onCancel, isDuplicate = false }) {
  // Parsuj initialData.location przy edycji lub duplikowaniu
  const parsedLocation = parseLocationString(initialData?.location)

  const [formData, setFormData] = useState({
    plate: initialData?.plate || '',
    date: initialData?.date || '',
    time: initialData?.time || '',
    location: initialData ? parsedLocation.cleanLocation : '',
    notes: initialData?.notes || '',
    insurance_company: initialData?.insurance_company || null
  })
  const [ocSprwacy, setOcSprawcy] = useState(
    !!initialData?.insurance_company || parsedLocation.hasOC
  )
  // OC sprawcy and Assistance are mutually exclusive: an order is one, the other or neither
  const [isAssistance, setIsAssistance] = useState(!!initialData?.is_assistance)
  const [operationType, setOperationType] = useState(parsedLocation.operationType)
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [dateAvailability, setDateAvailability] = useState([])
  const { fetchDateAvailability } = useAvailability()
  const [detectedMarka, setDetectedMarka] = useState('')
  // Wycena dla dokładnie tego adresu, ubezpieczyciela i flagi, które są teraz w formularzu
  const [estimate, setEstimate] = useState(null)
  const [isOneWay, setIsOneWay] = useState(initialData?.is_one_way || false)
  const [notifyWhatsapp, setNotifyWhatsapp] = useState(true)
  const [notifyPush, setNotifyPush] = useState(true)
  // Duplikat startuje z danymi źródła, ale zapisuje się jako nowe zlecenie
  const isEditing = !!initialData && !isDuplicate

  useEffect(() => {
    if (formData.date) {
      fetchDateAvailability(formData.date).then(setDateAvailability)
    } else {
      setDateAvailability([])
    }
  }, [formData.date, fetchDateAvailability])

  // Auto-dopisek dla PZU: dodaj/usuń przypomnienie o ankiecie zależnie od ubezpieczyciela
  useEffect(() => {
    setFormData(prev => {
      const hasNote = prev.notes.includes(PZU_SURVEY_NOTE)
      if (formData.insurance_company === 'PZU' && !hasNote) {
        return { ...prev, notes: prev.notes ? `${PZU_SURVEY_NOTE}\n${prev.notes}` : PZU_SURVEY_NOTE }
      }
      if (formData.insurance_company !== 'PZU' && hasNote) {
        const cleaned = prev.notes
          .split('\n')
          .filter(line => line.trim() !== PZU_SURVEY_NOTE)
          .join('\n')
          .trim()
        return { ...prev, notes: cleaned }
      }
      return prev
    })
  }, [formData.insurance_company])

  const composedLocation = composeLocation(operationType, formData.location, ocSprwacy)
  const estimateKey = `${composedLocation}\n${formData.insurance_company || ''}\n${isOneWay}`

  // Wycena kursu pod polem lokalizacji. Wynik nosi klucz danych, dla których został
  // policzony, bo odpowiedzi przychodzą asynchronicznie — podgląd nie pokazuje kwoty
  // dla starego adresu.
  useEffect(() => {
    if (!formData.location.trim()) return

    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const result = await calculatePriceAsync(composedLocation, formData.insurance_company, { isOneWay })
        if (cancelled) return
        setEstimate({ key: estimateKey, result })
        // Mnożnik „w jedną stronę" dotyczy tylko dystansu powyżej 100 km. Przy nieznanym
        // dystansie flaga zostaje bez zmian — kiedyś znikała przy każdej edycji zlecenia.
        if (result.distanceKm !== null && result.distanceKm <= 100) {
          setIsOneWay(false)
        }
      } catch (error) {
        console.error('Error estimating the course price:', error)
      }
    }, PREVIEW_DEBOUNCE_MS)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [composedLocation, estimateKey, formData.insurance_company, formData.location, isOneWay])

  const currentEstimate = estimate?.key === estimateKey ? estimate.result : null

  function handleChange(e) {
    const { name, value } = e.target
    setFormData(prev => ({ ...prev, [name]: value }))
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: null }))
    }
  }

  // Autocomplete marki przy zmianie numeru rejestracyjnego
  const handlePlateChange = useCallback(async (e) => {
    const value = e.target.value.toUpperCase().trim()
    setFormData(prev => ({ ...prev, plate: value }))
    if (errors.plate) {
      setErrors(prev => ({ ...prev, plate: null }))
    }

    // Szukaj marki gdy nr rej ma min 3 znaki
    if (value.length >= 3) {
      const marka = await findVehicleByPlate(value)
      setDetectedMarka(marka || '')
    } else {
      setDetectedMarka('')
    }
  }, [errors.plate])

  function validate() {
    const newErrors = {}

    if (!formData.plate.trim()) {
      newErrors.plate = 'Numer rejestracyjny jest wymagany'
    } else if (formData.plate.trim().length > 10) {
      newErrors.plate = 'Numer rejestracyjny jest za długi (max 10 znaków)'
    }
    if (!formData.date) {
      newErrors.date = 'Data jest wymagana'
    }
    if (!formData.location.trim()) {
      newErrors.location = 'Lokalizacja jest wymagana'
    } else if (formData.location.trim().length > 200) {
      newErrors.location = 'Lokalizacja jest za długa (max 200 znaków)'
    }
    if (formData.notes.length > 2000) {
      newErrors.notes = 'Uwagi są za długie (max 2000 znaków)'
    }

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  async function handleSubmit(e) {
    e.preventDefault()

    if (!validate()) return

    setSubmitting(true)
    try {
      await onSubmit({
        ...formData,
        location: composedLocation,
        // Czy mnożnik x1,5 ma zastosowanie, decyduje kalkulator (tylko powyżej 100 km)
        is_one_way: isOneWay,
        is_assistance: isAssistance,
        notify_whatsapp: !isEditing && notifyWhatsapp,
        notify_push: isEditing ? true : notifyPush
      })
    } catch (error) {
      console.error('Error submitting form:', error)
    } finally {
      setSubmitting(false)
    }
  }

  function handleQuickPaste(e) {
    const value = e.target.value.trim()
    const match = value.match(/^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}:\d{2})$/)
    if (match) {
      const [, day, month, year, time] = match
      const date = `${year}-${month}-${day}`
      setFormData(prev => ({ ...prev, date, time }))
      setErrors(prev => ({ ...prev, date: null, time: null }))
    }
  }

  return (
    <form onSubmit={handleSubmit} className="order-form">
      <div className="form-group quick-paste-group">
        <label htmlFor="quickPaste">Szybkie wklejanie daty</label>
        <input
          type="text"
          id="quickPaste"
          onChange={handleQuickPaste}
          onPaste={(e) => {
            setTimeout(() => handleQuickPaste(e), 0)
          }}
          placeholder="Wklej np. 14-02-2026 18:00"
          disabled={submitting}
        />
      </div>

      <div className="form-group">
        <label htmlFor="plate">Numer rejestracyjny *</label>
        <input
          type="text"
          id="plate"
          name="plate"
          value={formData.plate}
          onChange={handlePlateChange}
          placeholder="np. WA12345"
          disabled={submitting}
          maxLength="10"
        />
        {errors.plate && <span className="error">{errors.plate}</span>}
        {detectedMarka && (
          <span className="detected-marka">
            Pojazd: <strong>{detectedMarka}</strong>
          </span>
        )}
      </div>

      <div className="form-group">
        <label htmlFor="date">Data *</label>
        <input
          type="date"
          id="date"
          name="date"
          value={formData.date}
          onChange={handleChange}
          disabled={submitting}
        />
        {errors.date && <span className="error">{errors.date}</span>}
        {formData.date && dateAvailability.length > 0 && (
          <div className="avail-preview">
            <span className="avail-preview-label">Dostępni:</span>
            {dateAvailability.map((person, i) => {
              const isUnavail = person.slots.some(s => s.is_unavailable)
              const slotsText = isUnavail
                ? 'brak'
                : person.slots.some(s => s.is_full_day)
                ? 'cały dzień'
                : person.slots.map(s =>
                    `${s.start_time?.substring(0, 5)}-${s.end_time?.substring(0, 5)}`
                  ).join(', ')
              return (
                <div key={i} className="avail-preview-person">
                  <span className="avail-preview-name">{person.name}</span>
                  <span className={`avail-preview-slots ${isUnavail ? 'unavailable' : ''}`}>{slotsText}</span>
                </div>
              )
            })}
          </div>
        )}
        {formData.date && dateAvailability.length === 0 && (
          <div className="avail-preview avail-preview-empty">
            Brak zgłoszonej dyspozycyjności na ten dzień
          </div>
        )}
      </div>

      <div className="form-group">
        <label htmlFor="time">Godzina</label>
        <input
          type="time"
          id="time"
          name="time"
          value={formData.time}
          onChange={handleChange}
          disabled={submitting}
          autoFocus={isDuplicate}
        />
        {errors.time && <span className="error">{errors.time}</span>}
      </div>

      <div className="form-group">
        <label>Typ operacji</label>
        <div className="operation-type-group">
          {['wydanie', 'odbiór', 'transfer'].map(type => (
            <button
              key={type}
              type="button"
              className={`operation-type-btn ${operationType === type ? 'selected' : ''}`}
              aria-pressed={operationType === type}
              onClick={() => {
                const newType = operationType === type ? '' : type
                setOperationType(newType)
                // Przy wyborze transfer - wyłącz OC sprawcy
                if (newType === 'transfer') {
                  setOcSprawcy(false)
                  setFormData(prev => ({ ...prev, insurance_company: null }))
                }
              }}
              disabled={submitting}
            >
              {type}
            </button>
          ))}
        </div>
      </div>

      <div className="form-group">
        <label htmlFor="location">Lokalizacja *</label>
        <input
          type="text"
          id="location"
          name="location"
          value={formData.location}
          onChange={handleChange}
          placeholder="np. Lotnisko Okęcie T1"
          disabled={submitting}
          maxLength="200"
        />
        {errors.location && <span className="error">{errors.location}</span>}
        {formData.location.trim() !== '' && (
          <EstimatePreview estimate={currentEstimate} isOneWay={isOneWay} />
        )}
      </div>

      {(isOneWay || (currentEstimate && currentEstimate.distanceKm > 100)) && (
        <div className="form-group">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={isOneWay}
              onChange={(e) => setIsOneWay(e.target.checked)}
              disabled={submitting}
            />
            Tylko w jedną stronę (mnożnik x1,5)
          </label>
        </div>
      )}

      <div className="form-group">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={ocSprwacy}
            onChange={(e) => {
              setOcSprawcy(e.target.checked)
              if (!e.target.checked) {
                setFormData(prev => ({ ...prev, insurance_company: null }))
              } else {
                setIsAssistance(false)
                if (!formData.insurance_company) {
                  setFormData(prev => ({ ...prev, insurance_company: 'PZU' }))
                }
              }
            }}
            disabled={submitting || operationType === 'transfer'}
          />
          OC sprawcy
          {operationType === 'transfer' && (
            <span style={{ fontSize: '0.8rem', color: 'var(--gray-500)', marginLeft: '8px' }}>
              (niedostępne dla transferu)
            </span>
          )}
        </label>
        {ocSprwacy && (
          <>
            <label htmlFor="insurance-company-select" className="sr-only">Ubezpieczyciel OC</label>
            <select
              id="insurance-company-select"
              name="insurance_company"
              value={formData.insurance_company || ''}
              onChange={(e) => setFormData(prev => ({ ...prev, insurance_company: e.target.value }))}
              disabled={submitting}
              className="insurance-select"
              aria-label="Wybierz ubezpieczyciela"
            >
              {INSURANCE_COMPANIES.map(company => (
                <option key={company} value={company}>{company}</option>
              ))}
            </select>
            <FixedLocationPicker
              location={formData.location}
              onPick={(label) => {
                setFormData(prev => ({ ...prev, location: label }))
                setErrors(prev => ({ ...prev, location: null }))
              }}
              disabled={submitting}
            />
          </>
        )}
      </div>

      <div className="form-group">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={isAssistance}
            onChange={(e) => {
              setIsAssistance(e.target.checked)
              if (e.target.checked) {
                setOcSprawcy(false)
                setFormData(prev => ({ ...prev, insurance_company: null }))
              }
            }}
            disabled={submitting}
          />
          Assistance
        </label>
      </div>

      <div className="form-group">
        <label htmlFor="notes">Notatki</label>
        <textarea
          id="notes"
          name="notes"
          value={formData.notes}
          onChange={handleChange}
          placeholder="Dodatkowe informacje..."
          rows="3"
          disabled={submitting}
          maxLength="2000"
        />
        {errors.notes && <span className="error">{errors.notes}</span>}
      </div>

      {!isEditing && (
        <div className="form-group">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={notifyPush}
              onChange={(e) => setNotifyPush(e.target.checked)}
              disabled={submitting}
            />
            Wyślij powiadomienie push
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={notifyWhatsapp}
              onChange={(e) => setNotifyWhatsapp(e.target.checked)}
              disabled={submitting}
            />
            Wyślij na grupę WhatsApp
          </label>
        </div>
      )}

      <div className="form-actions">
        <button type="button" onClick={onCancel} disabled={submitting}>
          Anuluj
        </button>
        <button type="submit" disabled={submitting}>
          {submitting ? 'Zapisywanie...' : 'Zapisz'}
        </button>
      </div>
    </form>
  )
}
