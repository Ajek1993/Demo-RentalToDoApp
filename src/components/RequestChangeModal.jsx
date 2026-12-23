import { useState } from 'react'
import { toast } from 'react-hot-toast'
import Modal from './Modal'

const REASON_MAX = 200

// Driver asks an admin to take them off an order or hand it over to a colleague
export function RequestChangeModal({ order, colleagues, onSubmit, onClose }) {
  const [type, setType] = useState('unassign')
  const [targetUserId, setTargetUserId] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (type === 'transfer' && !targetUserId) {
      setError('Wybierz osobę, której chcesz przekazać zlecenie.')
      return
    }
    setSubmitting(true)
    setError('')
    const { error: submitError } = await onSubmit({ type, targetUserId: targetUserId || null, reason })
    setSubmitting(false)
    if (submitError) {
      setError(submitError.message)
      return
    }
    toast.success('Prośba wysłana do administratora')
    onClose()
  }

  return (
    <Modal onClose={onClose} ariaLabel="Prośba o zmianę przypisania">
      <button className="modal-close-btn" onClick={onClose} aria-label="Zamknij">✕</button>
      <h2>Zmiana przypisania</h2>
      <p className="request-intro">
        Zlecenie <strong>{order.plate}</strong>. Zmianę zatwierdza administrator. Do tego czasu zostajesz zapisany.
      </p>

      <form onSubmit={handleSubmit} className="request-form">
        <fieldset className="request-options">
          <legend className="sr-only">Czego dotyczy prośba</legend>
          <label className="request-option">
            <input
              type="radio"
              name="request-type"
              value="unassign"
              checked={type === 'unassign'}
              onChange={() => { setType('unassign'); setError('') }}
            />
            <span>Wypisz mnie z tego zlecenia</span>
          </label>
          <label className="request-option">
            <input
              type="radio"
              name="request-type"
              value="transfer"
              checked={type === 'transfer'}
              onChange={() => { setType('transfer'); setError('') }}
              disabled={colleagues.length === 0}
            />
            <span>Przekaż zlecenie koledze</span>
          </label>
        </fieldset>

        {type === 'transfer' && (
          <div className="form-group">
            <label htmlFor={`request-target-${order.id}`}>Komu przekazać</label>
            <select
              id={`request-target-${order.id}`}
              value={targetUserId}
              onChange={(e) => { setTargetUserId(e.target.value); setError('') }}
            >
              <option value="">Wybierz osobę</option>
              {colleagues.map(u => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </div>
        )}

        <div className="form-group">
          <label htmlFor={`request-reason-${order.id}`}>Powód (opcjonalnie)</label>
          <textarea
            id={`request-reason-${order.id}`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={REASON_MAX}
            rows="2"
            placeholder="np. choroba, kolizja z innym kursem"
          />
        </div>

        {error && <p className="error" role="alert">{error}</p>}

        <div className="modal-actions">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={submitting}>
            Anuluj
          </button>
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Wysyłanie…' : 'Wyślij prośbę'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
