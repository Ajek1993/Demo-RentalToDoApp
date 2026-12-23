import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { OrderForm } from '../components/OrderForm'

vi.mock('../lib/supabase')
// One stable function: OrderForm lists fetchDateAvailability in an effect's deps,
// so a fresh vi.fn() per render re-runs the effect forever and hangs the worker
const { fetchDateAvailability } = vi.hoisted(() => ({
  fetchDateAvailability: vi.fn(),
}))

vi.mock('../hooks/useAvailability', () => ({
  useAvailability: () => ({ fetchDateAvailability }),
}))

describe('OrderForm', () => {
  const defaultProps = {
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    initialData: null,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    fetchDateAvailability.mockResolvedValue([])
  })

  it('should render form fields', () => {
    render(<OrderForm {...defaultProps} />)

    expect(screen.getByLabelText(/numer rejestracyjny/i, { selector: 'input' })).toBeInTheDocument()
    expect(screen.getByLabelText(/^data/i, { selector: 'input' })).toBeInTheDocument()
    expect(screen.getByLabelText(/lokalizacja/i, { selector: 'input' })).toBeInTheDocument()
  })

  it('should reject form submission with empty plate', async () => {
    render(<OrderForm {...defaultProps} />)

    const submitBtn = screen.getByRole('button', { name: /zapisz/i })
    fireEvent.click(submitBtn)

    expect(await screen.findByText(/numer rejestracyjny jest wymagany/i)).toBeInTheDocument()
    expect(defaultProps.onSubmit).not.toHaveBeenCalled()
  })

  it('should validate plate format (uppercase)', async () => {
    const { getByLabelText } = render(<OrderForm {...defaultProps} />)

    const plateInput = getByLabelText(/numer rejestracyjny/i)
    fireEvent.change(plateInput, { target: { value: 'abc123' } })

    // Plate should be converted to uppercase
    expect(plateInput.value).toMatch(/^[A-Z0-9]*$/)
  })

  // jsdom does not apply maxLength to programmatic changes, so check the attribute
  // (the browser limit) and the validation message (the submit-time limit)
  it('should enforce location max length', () => {
    const { getByLabelText } = render(<OrderForm {...defaultProps} />)

    expect(getByLabelText(/lokalizacja/i)).toHaveAttribute('maxLength', '200')
  })

  it('should enforce notes max length', async () => {
    const { getByLabelText, getByRole } = render(<OrderForm {...defaultProps} />)

    const notesInput = getByLabelText(/notatki/i)
    expect(notesInput).toHaveAttribute('maxLength', '2000')

    fireEvent.change(getByLabelText(/numer rejestracyjny/i), { target: { value: 'ABC123' } })
    fireEvent.change(getByLabelText(/^data/i), { target: { value: '2026-02-26' } })
    fireEvent.change(getByLabelText(/lokalizacja/i), { target: { value: 'Kraków' } })
    fireEvent.change(notesInput, { target: { value: 'A'.repeat(2001) } })
    fireEvent.click(getByRole('button', { name: /zapisz/i }))

    expect(await screen.findByText(/uwagi są za długie/i)).toBeInTheDocument()
    expect(defaultProps.onSubmit).not.toHaveBeenCalled()
  })

  it('should allow form submission with valid data', async () => {
    const { getByLabelText, getByRole } = render(<OrderForm {...defaultProps} />)

    fireEvent.change(getByLabelText(/numer rejestracyjny/i), { target: { value: 'ABC123' } })
    fireEvent.change(getByLabelText(/^data/i), { target: { value: '2026-02-26' } })
    fireEvent.change(getByLabelText(/lokalizacja/i), { target: { value: 'Kraków' } })

    const submitBtn = getByRole('button', { name: /zapisz/i })
    fireEvent.click(submitBtn)

    await waitFor(() => {
      expect(defaultProps.onSubmit).toHaveBeenCalled()
    })
  })

  it('should prefill a duplicate and submit it as a new order', async () => {
    const source = {
      id: 'order-1',
      plate: 'WX1234',
      date: '2026-12-12',
      time: '10:00',
      location: 'wydanie Nord',
      notes: 'Klient czeka przy bramie',
      insurance_company: null,
      is_one_way: false,
    }
    const onSubmit = vi.fn().mockResolvedValue()
    render(<OrderForm {...defaultProps} onSubmit={onSubmit} initialData={source} isDuplicate />)

    expect(screen.getByLabelText(/numer rejestracyjny/i)).toHaveValue('WX1234')
    expect(screen.getByLabelText(/^data/i)).toHaveValue('2026-12-12')
    expect(screen.getByLabelText(/lokalizacja/i)).toHaveValue('Nord')
    // Notification checkboxes belong to new orders only, so a duplicate shows them
    expect(screen.getByLabelText(/powiadomienie push/i)).toBeChecked()

    fireEvent.change(screen.getByLabelText(/godzina/i), { target: { value: '12:30' } })
    fireEvent.click(screen.getByRole('button', { name: /zapisz/i }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
        plate: 'WX1234',
        date: '2026-12-12',
        time: '12:30',
        location: 'wydanie Nord',
        notify_push: true,
        notify_whatsapp: true,
      }))
    })
  })

  it('should call onCancel when cancel button is clicked', () => {
    render(<OrderForm {...defaultProps} />)

    const cancelBtn = screen.getByRole('button', { name: /anuluj/i })
    fireEvent.click(cancelBtn)

    expect(defaultProps.onCancel).toHaveBeenCalled()
  })
  it('keeps OC sprawcy and Assistance mutually exclusive', () => {
    render(<OrderForm {...defaultProps} />)
    const oc = screen.getByLabelText(/oc sprawcy/i)
    const assistance = screen.getByLabelText(/^assistance/i)

    fireEvent.click(oc)
    expect(oc).toBeChecked()
    fireEvent.click(assistance)
    expect(assistance).toBeChecked()
    expect(oc).not.toBeChecked()
    fireEvent.click(oc)
    expect(oc).toBeChecked()
    expect(assistance).not.toBeChecked()
  })

  it('submits is_assistance without an insurer', async () => {
    const onSubmit = vi.fn().mockResolvedValue()
    render(<OrderForm {...defaultProps} onSubmit={onSubmit} />)

    fireEvent.change(screen.getByLabelText(/numer rejestracyjny/i, { selector: 'input' }), { target: { value: 'KR12345' } })
    fireEvent.change(screen.getByLabelText(/^data/i, { selector: 'input' }), { target: { value: '2026-12-12' } })
    fireEvent.change(screen.getByLabelText(/lokalizacja/i, { selector: 'input' }), { target: { value: 'Balice' } })
    fireEvent.click(screen.getByLabelText(/^assistance/i))
    fireEvent.click(screen.getByRole('button', { name: /zapisz/i }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ is_assistance: true, insurance_company: null })
  })

  it('fills the location from a fixed OC point chip', () => {
    render(<OrderForm {...defaultProps} />)
    expect(screen.queryByRole('button', { name: 'Salon Aurora' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByLabelText(/oc sprawcy/i))
    fireEvent.click(screen.getByRole('button', { name: 'Moto Nord' }))

    expect(screen.getByLabelText(/lokalizacja/i, { selector: 'input' })).toHaveValue('Moto Nord')
    expect(screen.getByRole('button', { name: 'Moto Nord' })).toHaveAttribute('aria-pressed', 'true')
  })
})
