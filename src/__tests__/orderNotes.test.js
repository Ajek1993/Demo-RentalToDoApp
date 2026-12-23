import { describe, it, expect } from 'vitest'
import { withDecryptedNotes, withDecryptedChanges } from '../lib/orderNotes'

describe('withDecryptedNotes', () => {
  it('przenosi notes_text do notes i usuwa szyfrogram', () => {
    const order = { id: '1', notes: null, notes_enc: '\\xc30d', notes_text: 'Tel. 600 100 200' }
    expect(withDecryptedNotes(order)).toEqual({ id: '1', notes: 'Tel. 600 100 200' })
  })

  it('zwraca pusty string gdy brak notatki', () => {
    expect(withDecryptedNotes({ id: '1', notes: null, notes_enc: null, notes_text: null }).notes).toBe('')
    expect(withDecryptedNotes({ id: '1' }).notes).toBe('')
  })

  it('przepuszcza null', () => {
    expect(withDecryptedNotes(null)).toBeNull()
  })
})

describe('withDecryptedChanges', () => {
  it('używa changes_text z odszyfrowanym diffem notatek', () => {
    const edit = {
      id: 'e1',
      changes: { plate: ['A', 'B'] },
      notes_enc: '\\xc30d',
      changes_text: { plate: ['A', 'B'], notes: ['stara', 'nowa'] }
    }
    expect(withDecryptedChanges(edit)).toEqual({
      id: 'e1',
      changes: { plate: ['A', 'B'], notes: ['stara', 'nowa'] }
    })
  })

  it('wraca do changes gdy brak changes_text', () => {
    expect(withDecryptedChanges({ id: 'e1', changes: { date: ['1', '2'] } }).changes).toEqual({ date: ['1', '2'] })
  })
})
