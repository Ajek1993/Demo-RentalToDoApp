// Pobieranie wszystkich wierszy z PostgREST/Supabase z paginacją.
//
// Dlaczego to istnieje: Supabase ma limit "Max rows" (domyślnie 1000) na jedno
// zapytanie REST. Zapytanie bez .range() po cichu obcina wynik — bez błędu.
// Przy ~1000 zleceniach i ~1000 aktywnych przypisaniach aplikacja przekroczyła
// ten próg i część danych przestała docierać do UI (karty pokazywały
// "Nieprzydzielone" mimo istniejących przypisań w bazie).
//
// buildQuery() musi za każdym razem tworzyć NOWY builder (zapytania Supabase są
// jednorazowe), np.: () => supabase.from('assignments').select('*').order('id')
//
// Stronicujemy przesuwając offset o faktyczną liczbę zwróconych wierszy i
// kończymy dopiero na pustej stronie — dzięki temu działa poprawnie niezależnie
// od tego, jaki limit "Max rows" jest ustawiony po stronie serwera.
export async function fetchAllRows(buildQuery, { pageSize = 1000, maxRows = 100000 } = {}) {
  const all = []
  let from = 0

  while (from < maxRows) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1)
    if (error) return { data: all, error }

    const batch = data || []
    if (batch.length === 0) break

    all.push(...batch)
    from += batch.length
  }

  return { data: all, error: null }
}
