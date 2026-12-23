import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import toast from 'react-hot-toast'
import { AvailabilityManager } from '../components/AvailabilityManager'

const fetchMyWeek = vi.fn()
const saveDaySlots = vi.fn()
const fetchMyPendingUnlocks = vi.fn()
const requestUnlock = vi.fn()

vi.mock('../hooks/useAvailability', () => ({
  useAvailability: () => ({ loading: false, fetchMyWeek, saveDaySlots, fetchMyPendingUnlocks, requestUnlock }),
}))

vi.mock('../hooks/useScrollLock', () => ({ useScrollLock: () => {} }))

vi.mock('react-hot-toast', () => ({
  default: { error: vi.fn(), success: vi.fn() },
}))

async function renderManager() {
  render(<AvailabilityManager onClose={() => {}} />)
  await waitFor(() => expect(fetchMyWeek).toHaveBeenCalled())
  await screen.findByRole('button', { name: /^Pon.*Cały dzień/ })
  return screen.getByRole('button', { name: /^Wt/ })
}

describe('AvailabilityManager', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Monday of whichever week is shown is saved, the rest is empty
    fetchMyWeek.mockImplementation(async (dates) => ({
      [dates[0]]: [{ is_full_day: true, is_unavailable: false }],
    }))
    fetchMyPendingUnlocks.mockResolvedValue(new Set())
    saveDaySlots.mockResolvedValue({ error: null, locked: false })
    requestUnlock.mockResolvedValue({ error: null })
  })

  it('disables a saved day that has already passed', async () => {
    await renderManager()
    fireEvent.click(screen.getByRole('button', { name: 'Poprzedni tydzień' }))

    await waitFor(() => expect(fetchMyWeek).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('button', { name: /^Pon.*Cały dzień/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Wt/ })).toBeEnabled()
  })

  it('asks an admin to unlock an upcoming saved day', async () => {
    await renderManager()
    fireEvent.click(screen.getByRole('button', { name: 'Następny tydzień' }))
    await waitFor(() => expect(fetchMyWeek).toHaveBeenCalledTimes(2))

    const monday = await screen.findByRole('button', { name: /^Pon.*Cały dzień/ })
    expect(monday).toBeEnabled()
    fireEvent.click(monday)

    expect(screen.queryByRole('button', { name: 'Zapisz' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Powód (opcjonalnie)'), { target: { value: 'pomyłka' } })
    fireEvent.click(screen.getByRole('button', { name: 'Poproś o odblokowanie' }))

    const nextMonday = fetchMyWeek.mock.calls[1][0][0]
    await waitFor(() => expect(requestUnlock).toHaveBeenCalledWith(nextMonday, 'pomyłka'))
    await waitFor(() => expect(fetchMyWeek).toHaveBeenCalledTimes(3))
    expect(toast.success).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Poproś o odblokowanie' })).not.toBeInTheDocument()
  })

  it('keeps the unlock panel open when the request fails', async () => {
    requestUnlock.mockResolvedValue({ error: { message: 'Prośba o ten dzień już czeka na decyzję.' } })
    await renderManager()
    fireEvent.click(screen.getByRole('button', { name: 'Następny tydzień' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Pon.*Cały dzień/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Poproś o odblokowanie' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Prośba o ten dzień już czeka na decyzję.'))
    expect(screen.getByRole('button', { name: 'Poproś o odblokowanie' })).toBeInTheDocument()
  })

  it('marks a day whose unlock request is pending and blocks a second one', async () => {
    fetchMyPendingUnlocks.mockImplementation(async (dates) => new Set([dates[0]]))
    await renderManager()
    fireEvent.click(screen.getByRole('button', { name: 'Następny tydzień' }))
    await waitFor(() => expect(fetchMyWeek).toHaveBeenCalledTimes(2))

    const monday = await screen.findByRole('button', { name: /^Pon.*prośba o odblokowanie wysłana/ })
    expect(monday).toBeDisabled()
  })

  it('has no way to clear a day', async () => {
    const tuesday = await renderManager()
    fireEvent.click(tuesday)

    expect(screen.queryByRole('button', { name: 'Wyczyść' })).not.toBeInTheDocument()
  })

  it('saves only after the irreversible save is confirmed', async () => {
    const tuesday = await renderManager()
    fireEvent.click(tuesday)
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }))

    expect(saveDaySlots).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('nie będzie można zmienić')
    expect(screen.getByRole('alert')).toHaveTextContent('08:00-16:00')

    fireEvent.click(screen.getByRole('button', { name: 'Zapisz na stałe' }))

    await waitFor(() => expect(saveDaySlots).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('lets the user go back from the confirmation', async () => {
    const tuesday = await renderManager()
    fireEvent.click(tuesday)
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    fireEvent.click(screen.getByRole('button', { name: 'Wróć' }))

    expect(screen.getByRole('button', { name: 'Zapisz' })).toBeInTheDocument()
    expect(saveDaySlots).not.toHaveBeenCalled()
  })

  it('stops an invalid time range before the confirmation', async () => {
    const tuesday = await renderManager()
    fireEvent.click(tuesday)
    fireEvent.change(screen.getByLabelText('Godzina do'), { target: { value: '07:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }))

    expect(toast.error).toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('reloads the week and closes the editor when the day got locked elsewhere', async () => {
    saveDaySlots.mockResolvedValue({ error: { message: 'locked' }, locked: true })
    const tuesday = await renderManager()
    fireEvent.click(tuesday)
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz na stałe' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    await waitFor(() => expect(fetchMyWeek).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('keeps the confirmation open after a failed save', async () => {
    saveDaySlots.mockResolvedValue({ error: { message: 'network' }, locked: false })
    const tuesday = await renderManager()
    fireEvent.click(tuesday)
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz na stałe' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})
