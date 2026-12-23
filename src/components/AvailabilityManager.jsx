import { useState, useEffect, useCallback } from 'react'
import toast from 'react-hot-toast'
import { useAvailability } from '../hooks/useAvailability'
import { useScrollLock } from '../hooks/useScrollLock'

const DAY_NAMES = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Ndz']

function getWeekDates(offset = 0) {
  const now = new Date()
  const day = now.getDay() // 0=Sun, 1=Mon...
  const diff = day === 0 ? -6 : 1 - day // Shift to Monday
  const monday = new Date(now)
  monday.setDate(now.getDate() + diff + offset * 7)
  monday.setHours(0, 0, 0, 0)

  const dates = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday)
    d.setDate(monday.getDate() + i)
    dates.push(d)
  }
  return dates
}

function toDateStr(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatShortDate(date) {
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}`
}

function summarizeSlots(slots) {
  if (slots.length === 0) return null
  if (slots.some(s => s.is_unavailable)) return 'Brak'
  if (slots.some(s => s.is_full_day)) return 'Cały dzień'
  return slots.map(s =>
    `${s.start_time?.substring(0, 5)}-${s.end_time?.substring(0, 5)}`
  ).join(', ')
}

const UNLOCK_REASON_MAX = 200

function getCompleteSlots(slots) {
  return slots.filter(s =>
    s.is_full_day || s.is_unavailable || (s.start_time && s.end_time)
  )
}

export function AvailabilityManager({ onClose }) {
  useScrollLock()
  const { loading, fetchMyWeek, saveDaySlots, fetchMyPendingUnlocks, requestUnlock } = useAvailability()
  const [weekOffset, setWeekOffset] = useState(0)
  const [weekDates, setWeekDates] = useState(() => getWeekDates(0))
  const [weekData, setWeekData] = useState({})
  const [editingDay, setEditingDay] = useState(null)
  const [daySlots, setDaySlots] = useState([])
  const [confirmingSave, setConfirmingSave] = useState(false)
  const [saving, setSaving] = useState(false)
  // Unlock request for a saved day
  const [pendingUnlocks, setPendingUnlocks] = useState(() => new Set())
  const [unlockingDay, setUnlockingDay] = useState(null)
  const [unlockReason, setUnlockReason] = useState('')
  const [sendingUnlock, setSendingUnlock] = useState(false)

  const loadWeek = useCallback(async (dates) => {
    const dateStrs = dates.map(toDateStr)
    const [data, pending] = await Promise.all([
      fetchMyWeek(dateStrs),
      fetchMyPendingUnlocks(dateStrs)
    ])
    setWeekData(data)
    setPendingUnlocks(pending)
  }, [fetchMyWeek, fetchMyPendingUnlocks])

  useEffect(() => {
    const dates = getWeekDates(weekOffset)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWeekDates(dates)
    loadWeek(dates)
  }, [weekOffset, loadWeek])

  const changeWeek = (delta) => {
    setConfirmingSave(false)
    setUnlockingDay(null)
    setWeekOffset(prev => prev + delta)
  }

  const openUnlockPanel = (date) => {
    setEditingDay(null)
    setConfirmingSave(false)
    setUnlockReason('')
    setUnlockingDay(date)
  }

  const handleRequestUnlock = async () => {
    if (!unlockingDay) return
    setSendingUnlock(true)
    const { error } = await requestUnlock(toDateStr(unlockingDay), unlockReason)
    setSendingUnlock(false)
    if (error) {
      toast.error(error.message)
      return
    }
    toast.success('Prośba wysłana do administratora')
    setUnlockingDay(null)
    await loadWeek(weekDates)
  }

  const openDayEditor = (date) => {
    setUnlockingDay(null)
    setDaySlots([{ is_full_day: false, is_unavailable: false, start_time: '08:00', end_time: '16:00' }])
    setConfirmingSave(false)
    setEditingDay(date)
  }

  const closeDayEditor = () => {
    setConfirmingSave(false)
    setEditingDay(null)
  }

  const handleToggleFullDay = () => {
    const isCurrentlyFull = daySlots.length === 1 && daySlots[0].is_full_day
    if (isCurrentlyFull) {
      setDaySlots([{ is_full_day: false, is_unavailable: false, start_time: '08:00', end_time: '16:00' }])
    } else {
      setDaySlots([{ is_full_day: true, is_unavailable: false, start_time: '', end_time: '' }])
    }
  }

  const handleToggleUnavailable = () => {
    const isCurrentlyUnavailable = daySlots.length === 1 && daySlots[0].is_unavailable
    if (isCurrentlyUnavailable) {
      setDaySlots([{ is_full_day: false, is_unavailable: false, start_time: '08:00', end_time: '16:00' }])
    } else {
      setDaySlots([{ is_full_day: false, is_unavailable: true, start_time: '', end_time: '' }])
    }
  }

  const handleSlotChange = (index, field, value) => {
    setDaySlots(prev => prev.map((s, i) =>
      i === index ? { ...s, [field]: value } : s
    ))
  }

  const handleAddSlot = () => {
    setDaySlots(prev => [...prev, { is_full_day: false, start_time: '12:00', end_time: '16:00' }])
  }

  const handleRemoveSlot = (index) => {
    setDaySlots(prev => prev.filter((_, i) => i !== index))
  }

  const handleRequestSave = () => {
    const completeSlots = getCompleteSlots(daySlots)
    if (completeSlots.length === 0) {
      toast.error('Podaj godziny albo wybierz „Cały dzień” lub „Brak”')
      return
    }
    if (completeSlots.some(s => !s.is_full_day && !s.is_unavailable && s.start_time >= s.end_time)) {
      toast.error('Godzina końca musi być późniejsza niż godzina początku')
      return
    }
    setConfirmingSave(true)
  }

  const handleSaveDay = async () => {
    if (!editingDay) return
    setSaving(true)
    const dateStr = toDateStr(editingDay)

    const { error, locked } = await saveDaySlots(dateStr, getCompleteSlots(daySlots))
    if (!error) {
      await loadWeek(weekDates)
      closeDayEditor()
    } else if (locked) {
      toast.error('Ten dzień jest już zapisany i nie można go zmienić')
      await loadWeek(weekDates)
      closeDayEditor()
    } else {
      toast.error('Nie udało się zapisać dyspozycyjności. Spróbuj ponownie.')
    }
    setSaving(false)
  }

  const isFullDay = daySlots.length === 1 && daySlots[0].is_full_day
  const isUnavailable = daySlots.length === 1 && daySlots[0].is_unavailable

  const getDaySummary = (date) => summarizeSlots(weekData[toDateStr(date)] || [])

  const getDayLabel = (date) =>
    `${DAY_NAMES[date.getDay() === 0 ? 6 : date.getDay() - 1]} ${formatShortDate(date)}`

  const weekLabel = () => {
    const first = weekDates[0]
    const last = weekDates[6]
    return `${formatShortDate(first)} - ${formatShortDate(last)}`
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content avail-modal" role="dialog" aria-modal="true" aria-label="Moja dyspozycyjność" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close-btn" onClick={onClose} aria-label="Zamknij">✕</button>
        <h2>Moja dyspozycyjność</h2>

        <div className="avail-week-nav">
          <button
            className="btn-compact btn-secondary"
            onClick={() => changeWeek(-1)}
            aria-label="Poprzedni tydzień"
          >
            &larr;
          </button>
          <span className="avail-week-label">{weekLabel()}</span>
          <button
            className="btn-compact btn-secondary"
            onClick={() => changeWeek(1)}
            aria-label="Następny tydzień"
          >
            &rarr;
          </button>
        </div>

        {loading ? (
          <div className="loading-container"><div className="spinner"></div></div>
        ) : (
          <>
            <div className="avail-week-grid">
              {weekDates.map((date, i) => {
                const summary = getDaySummary(date)
                const dateStr = toDateStr(date)
                const todayStr = toDateStr(new Date())
                const isToday = dateStr === todayStr
                const isLocked = Boolean(summary)
                const isPending = isLocked && pendingUnlocks.has(dateStr)
                // A saved day can be unlocked only on request, and not once it has passed
                const canRequestUnlock = isLocked && !isPending && dateStr >= todayStr
                return (
                  <button
                    key={i}
                    className={`avail-day-card ${summary === 'Brak' ? 'is-unavailable' : summary ? 'has-slots' : ''} ${isLocked ? 'is-locked' : ''} ${isToday ? 'is-today' : ''}`}
                    onClick={() => (isLocked ? openUnlockPanel(date) : openDayEditor(date))}
                    disabled={isLocked && !canRequestUnlock}
                  >
                    {summary && (
                      <svg className="avail-day-lock" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
                    )}
                    <span className="avail-day-name">{DAY_NAMES[i]}</span>
                    <span className="avail-day-date">{formatShortDate(date)}</span>
                    {summary ? (
                      <span className={`avail-day-summary ${summary === 'Brak' ? 'unavailable' : ''}`}>{summary}</span>
                    ) : (
                      <span className="avail-day-empty">-</span>
                    )}
                    {isPending && <span className="avail-day-pending">prośba</span>}
                    {summary && (
                      <span className="sr-only">
                        {isPending ? 'Zablokowane, prośba o odblokowanie wysłana' : 'Zablokowane'}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
            <p className="avail-lock-note">Zapisanego dnia nie można zmienić. W razie pomyłki kliknij go i poproś administratora o odblokowanie.</p>
          </>
        )}

        {unlockingDay && (
          <div className="avail-day-editor">
            <h3>{getDayLabel(unlockingDay)}</h3>
            <p className="avail-unlock-intro">
              Zapisano: <strong>{getDaySummary(unlockingDay)}</strong>. Po akceptacji administratora
              wpis zniknie i uzupełnisz ten dzień od nowa.
            </p>
            <div className="form-group">
              <label htmlFor="unlock-reason">Powód (opcjonalnie)</label>
              <textarea
                id="unlock-reason"
                value={unlockReason}
                onChange={(e) => setUnlockReason(e.target.value)}
                maxLength={UNLOCK_REASON_MAX}
                rows="2"
                placeholder="np. pomyłka w godzinach, zmiana planów"
              />
            </div>
            <div className="avail-day-actions">
              <button
                className="btn-compact btn-secondary"
                onClick={() => setUnlockingDay(null)}
                disabled={sendingUnlock}
              >
                Anuluj
              </button>
              <button
                className="btn-compact btn-primary"
                onClick={handleRequestUnlock}
                disabled={sendingUnlock}
              >
                {sendingUnlock ? 'Wysyłanie…' : 'Poproś o odblokowanie'}
              </button>
            </div>
          </div>
        )}

        {editingDay && (
          <div className="avail-day-editor">
            <h3>{getDayLabel(editingDay)}</h3>

            {confirmingSave ? (
              <div className="avail-save-confirm" role="alert">
                <p className="avail-save-confirm-summary">{summarizeSlots(getCompleteSlots(daySlots))}</p>
                <p>Po zapisaniu nie będzie można zmienić dyspozycyjności na {getDayLabel(editingDay)}.</p>
                <div className="avail-day-actions">
                  <button
                    className="btn-compact btn-secondary"
                    onClick={() => setConfirmingSave(false)}
                    disabled={saving}
                    autoFocus
                  >
                    Wróć
                  </button>
                  <button
                    className="btn-compact btn-primary"
                    onClick={handleSaveDay}
                    disabled={saving}
                  >
                    {saving ? 'Zapisuję...' : 'Zapisz na stałe'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="avail-toggles">
                  <button
                    className={`avail-fullday-toggle ${isFullDay ? 'active' : ''}`}
                    aria-pressed={isFullDay}
                    onClick={handleToggleFullDay}
                  >
                    Cały dzień
                  </button>
                  <button
                    className={`avail-fullday-toggle ${isUnavailable ? 'active unavailable' : ''}`}
                    aria-pressed={isUnavailable}
                    onClick={handleToggleUnavailable}
                  >
                    Brak
                  </button>
                </div>

                {!isFullDay && !isUnavailable && (
                  <div className="avail-slots-list">
                    {daySlots.map((slot, index) => (
                      <div key={index} className="avail-slot-row">
                        <label htmlFor={`slot-start-${index}`} className="sr-only">Godzina od</label>
                        <input
                          id={`slot-start-${index}`}
                          type="time"
                          value={slot.start_time}
                          onChange={(e) => handleSlotChange(index, 'start_time', e.target.value)}
                        />
                        <span className="avail-slot-separator" aria-hidden="true">-</span>
                        <label htmlFor={`slot-end-${index}`} className="sr-only">Godzina do</label>
                        <input
                          id={`slot-end-${index}`}
                          type="time"
                          value={slot.end_time}
                          onChange={(e) => handleSlotChange(index, 'end_time', e.target.value)}
                        />
                        {daySlots.length > 1 && (
                          <button
                            className="btn-icon btn-danger avail-remove-slot"
                            onClick={() => handleRemoveSlot(index)}
                            aria-label="Usuń slot czasowy"
                          >
                            &times;
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      className="btn-compact btn-secondary"
                      onClick={handleAddSlot}
                    >
                      + Dodaj slot
                    </button>
                  </div>
                )}

                <div className="avail-day-actions">
                  <button
                    className="btn-compact btn-secondary"
                    onClick={closeDayEditor}
                  >
                    Anuluj
                  </button>
                  <button
                    className="btn-compact btn-primary"
                    onClick={handleRequestSave}
                  >
                    Zapisz
                  </button>
                </div>
              </>
            )}
          </div>
        )}

      </div>
    </div>
  )
}
