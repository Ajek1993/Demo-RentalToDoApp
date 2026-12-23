import { splitPhones } from '../lib/phoneLinks'

/** Order notes with phone numbers rendered as tap-to-call links. */
export function NotesText({ text }) {
  return splitPhones(text).map((part, i) =>
    part.type === 'phone' ? (
      <a
        key={i}
        href={part.href}
        className="notes-phone-link"
        onClick={(e) => e.stopPropagation()}
        aria-label={`Zadzwoń: ${part.value}`}
      >
        {part.value}
      </a>
    ) : (
      part.value
    )
  )
}
