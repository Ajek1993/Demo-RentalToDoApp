import { useScrollLock } from '../hooks/useScrollLock'

const CHANGELOG = [
  {
    version: '1.8.0',
    date: '2026-12-02',
    changes: [
      'Zapisany dzień dyspozycyjności można kliknąć i poprosić admina o odblokowanie — po akceptacji uzupełniasz go od nowa',
      'Admin akceptuje albo odrzuca prośbę o odblokowanie w dzwoneczku',
      'Kliknięcie zlecenia w dzwoneczku rozwija jego grupę (np. Jutro, Pojutrze) i przewija do karty',
      'Dzwoneczek odświeża się przy otwarciu — prośba rozpatrzona przez innego admina nie pokazuje już przycisków',
      'Zakończenie zlecenia bez rozpoznanego miejsca nie pokazuje już komunikatu o cenie domyślnej',
    ],
  },
  {
    version: '1.7.0',
    date: '2026-11-30',
    changes: [
      'Zlecenie można oznaczyć jako Assistance (znaczek ASS na karcie) — albo OC sprawcy, albo Assistance, albo żadne',
      'Pinezka 📍 przy dokładnym adresie otwiera go w Mapach Google',
      'Numer telefonu w notatkach można kliknąć, żeby zadzwonić',
      'Po zaznaczeniu OC sprawcy można jednym kliknięciem wybrać stałe miejsce wydania (np. Moto Nord, Salon Aurora) — karta prowadzi wtedy do jego pełnego adresu',
      'Na komputerze kliknięcie powiadomienia z dzwoneczka przewija do zlecenia i podświetla je, zamiast otwierać okno akcji',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-11-28',
    changes: [
      'Kwota kursu liczona po kodzie pocztowym z adresu (np. „wydanie Kłaj 32-015”) — formularz pokazuje kod, miejscowość, dystans i stawkę',
      'Dzwoneczek z powiadomieniami: nowe zlecenia, zmiany w Twoich zleceniach i prośby do akceptacji',
      'Kierowca może poprosić o wypisanie albo przekazanie zlecenia koledze — decyzję podejmuje admin',
      'Admin może zduplikować zlecenie jednym kliknięciem (ikona ⧉)',
      'OC poza Krakowem liczone z odległości, a „Przelicz ponownie” uwzględnia kurs w jedną stronę (×1,5)',
      'Flaga „w jedną stronę” nie znika już po edycji zlecenia',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-11-06',
    changes: [
      'Panel informacji o zleceniu pokazuje model auta',
      'Kursy dostają markę automatycznie po zakończeniu zlecenia',
      'Starsze kursy bez marki zostały uzupełnione',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-09-30',
    changes: [
      'Notatki w zleceniach są szyfrowane w bazie danych — mogą zawierać dane osobowe i numery telefonów',
      'Historia zmian notatek również jest szyfrowana',
      'Dane zleceń są dostępne wyłącznie po zalogowaniu',
    ],
  },
  {
    version: '1.3.2',
    date: '2026-09-06',
    changes: [
      'Naprawiono niewidocznych przypisanych kierowców — po przekroczeniu 1000 zleceń serwer obcinał listę przypisań i karty pokazywały „Nieprzydzielone" mimo zapisanych osób',
      'Zlecenia i przypisania pobierane są teraz stronami, więc żadne dane nie giną przy dużej liczbie zleceń',
      'Kurs trafia zawsze do pierwszej przypisanej osoby — również gdy zlecenie zakończy ktoś inny',
      'Zakładka „Zakończone" ładuje się szybciej — po 50 zleceń, z przyciskiem „Pokaż starsze"',
      'Wyszukiwarka w zakończonych przeszukuje całą historię (rejestracja, adres, notatka, data), a nie tylko widoczną listę',
    ],
  },
  {
    version: '1.3.1',
    date: '2026-07-27',
    changes: [
      'Naprawiono podwójne wyświetlanie zlecenia zaraz po dodaniu (bez potrzeby odświeżania)',
      'Naprawiono znikanie przypisanych osób („Nieprzydzielone") przy przełączaniu zakładek i po wejściu na stronę',
      'Karty od razu pokazują przypisaną osobę — bez migotania podczas ładowania',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-07-02',
    changes: [
      'Powiadomienia o nowym zleceniu na grupę WhatsApp (opcjonalne, checkbox w formularzu)',
      'Osobny checkbox włączania powiadomienia push przy tworzeniu zlecenia',
      'Automatyczny dopisek dla zleceń z PZU (przypomnienie o ankiecie z TU)',
      'Potwierdzenie przy zapisywaniu się na zlecenie — wypisać może tylko administrator',
      'Druk dokumentów OC na iPhone przez arkusz udostępniania (Drukuj / AirPrint)',
    ],
  },
  {
    version: '1.2.1',
    date: '2026-04-22',
    changes: [
      'Blokada wielokrotnego kliknięcia przycisków w modalu powiadomień push (fix podwójnych zapytań)',
      'Ukryta ikona drukarki OC na karcie zlecenia na mobile — dostępna nadal w modalu akcji',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-03-23',
    changes: [
      'Panel boczny na desktop — notatki, historia przypisań i info o twórcy zlecenia',
      'Notatki widoczne w modalu akcji na mobile',
      'Ikona historii 📜 przeniesiona do panelu bocznego na desktop',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-03-02',
    changes: [
      'Content Security Policy (CSP) — ochrona przed XSS',
      'Zablokowanie eskalacji uprawnień (zmiana roli) w bazie danych',
      'Ograniczenia maxLength na wszystkich formularzach',
      'Walidacja payloadu Edge Function send-push',
      'ESLint plugin security — wykrywanie zagrożeń w kodzie',
      'Wyłączenie sourcemaps w buildzie produkcyjnym',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-02-27',
    changes: [
      'Blokowanie przewijania tła pod modalami na urządzeniach mobilnych',
      'Ujednolicony przycisk zamykania (✕) we wszystkich modalach',
      'Poprawki layoutu panelu zarządzania użytkownikami',
    ],
  },
  {
    version: '0.9.9',
    date: '2026-02-26',
    changes: [
      'Rozszerzone grupowanie dat: Pojutrze, Ten tydzień, Przyszły tydzień',
      'Nowe grupy domyślnie zwinięte; tylko „Dzisiaj" rozwinięte',
    ],
  },
  {
    version: '0.9.8',
    date: '2026-02-24',
    changes: [
      'Optymalizacja ładowania danych przy przełączaniu zakładek (~45 → ~15 zapytań)',
      'Lista użytkowników pobierana raz zamiast per karta',
      'Historia edycji ładowana lazy (dopiero po otwarciu)',
    ],
  },
  {
    version: '0.9.7',
    date: '2026-02-24',
    changes: [
      'Admin może wypisać inną osobę ze zlecenia (z historii przypisań)',
      'Historia pokazuje kto przypisał / wypisał inną osobę',
      'Naprawiono resetowanie stanu subskrypcji push po ręcznym wypisaniu',
      'Wklejona data pozostaje widoczna w polu "Szybkie wklejanie daty"',
      'Naprawiono styl focus na checkboxach (bez box-shadow)',
    ],
  },
  {
    version: '0.9.6',
    date: '2026-02-23',
    changes: [
      'Pełna zgodność WCAG 2.1 AA (focus trap, ARIA roles, semantic HTML)',
      'Skip navigation link dla nawigacji klawiaturą',
      'Powiązanie htmlFor/id dla wszystkich pól formularzy',
    ],
  },
  {
    version: '0.9.5',
    date: '2026-02-23',
    changes: [
      'Przyciski "Zapisz się" / "Przypisz" przeniesione do modalu akcji na mobile',
      'Header modalu z datą, godziną i lokalizacją zlecenia',
      'Modal zamyka się automatycznie po przypisaniu lub zapisaniu się',
    ],
  },
  {
    version: '0.9.4',
    date: '2026-02-23',
    changes: [
      'Automatyczne przekierowanie po uzupełnieniu profilu',
      'Dynamiczne nagłówki CORS w edge functions',
      'Wyłączona publiczna rejestracja',
    ],
  },
  {
    version: '0.9.3',
    date: '2026-02-22',
    changes: [
      'Automatyczne powiadomienia push o dyspozycyjności (pg_cron)',
      'Filtrowanie subskrybentów push po roli',
    ],
  },
  {
    version: '0.9.2',
    date: '2026-02-22',
    changes: [
      'Numery rejestracyjne zawsze jako UPPERCASE',
      'Kolorowe nagłówki grup dat z badge\'ami',
      'Grupy dat domyślnie zwinięte (poza "Dzisiaj")',
    ],
  },
  {
    version: '0.9.1',
    date: '2025-02-20',
    changes: [
      'Trwałe usuwanie zleceń dla admina',
      'Automatyczne przeliczanie kwoty przy edycji kursu',
      'Godzina zlecenia opcjonalna',
    ],
  },
]

export function AboutModal({ onClose }) {
  useScrollLock()

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content about-modal" role="dialog" aria-modal="true" aria-label="O programie" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close-btn" onClick={onClose} aria-label="Zamknij">✕</button>
        <h2>O programie</h2>

        <div className="about-version">
          <span className="about-app-name">RentalApp</span>
          <span className="about-version-badge">v{__APP_VERSION__}</span>
        </div>

        <p className="about-description">
          System zleceń wypożyczalni samochodów
        </p>

        <div className="about-changelog">
          <h3>Ostatnie zmiany</h3>
          {CHANGELOG.map((release) => (
            <div key={release.version} className="about-release">
              <div className="about-release-header">
                <span className="about-release-version">v{release.version}</span>
                <span className="about-release-date">{release.date}</span>
              </div>
              <ul className="about-release-changes">
                {release.changes.map((change, i) => (
                  <li key={i}>{change}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="form-actions">
          <button onClick={onClose} className="btn-primary">Zamknij</button>
        </div>
      </div>
    </div>
  )
}
