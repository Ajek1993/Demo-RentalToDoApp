// Notatki są w bazie zaszyfrowane (orders.notes_enc, order_edits.notes_enc).
// Jawny tekst przychodzi tylko z computed fields PostgREST: notes_text oraz
// changes_text (odszyfrowywane w bazie wyłącznie dla zalogowanych).
// Kolumna orders.notes w bazie jest zawsze pusta — służy jedynie do zapisu.

// Zamienia notes_text -> notes, żeby komponenty dalej korzystały z order.notes
export function withDecryptedNotes(order) {
  if (!order) return order
  // eslint-disable-next-line no-unused-vars
  const { notes_text, notes_enc, ...rest } = order
  return { ...rest, notes: notes_text ?? '' }
}

// Historia edycji: changes_text = changes z odszyfrowanym diffem notatek
export function withDecryptedChanges(edit) {
  if (!edit) return edit
  // eslint-disable-next-line no-unused-vars
  const { changes_text, notes_enc, ...rest } = edit
  return { ...rest, changes: changes_text ?? rest.changes ?? {} }
}
