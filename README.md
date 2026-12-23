# RentalApp — System Zleceń Wypożyczalni (DEMO)

**Wersja demonstracyjna** aplikacji PWA do zarządzania zleceniami dostaw w wypożyczalni samochodów. Działa w pełni lokalnie — bez połączenia z bazą danych, z fikcyjnymi danymi w pamięci przeglądarki.

> Wersja produkcyjna łączy się z backendem **Supabase** (PostgreSQL, Auth, Realtime, Edge Functions) i obsługuje ~15 pracowników w codziennej pracy.

## Uruchomienie

```bash
npm install
npm run dev
```

Aplikacja uruchomi się w trybie demo automatycznie (zmienna `VITE_DEMO_MODE=true` w `.env`). Dane są fikcyjne i przechowywane w `sessionStorage` — resetują się po zamknięciu karty przeglądarki.

## Co zobaczysz w demo

- **Baner demo** na górze strony z przełącznikiem ról Admin / User
- **Zlecenia** — tworzenie, edycja, duplikowanie, usuwanie i kończenie; 7 aktywnych i 64 zakończone na start
- **Centrum powiadomień** — dzwoneczek z nowymi zleceniami, zmianami i prośbami kierowców
- **Prośby o wypisanie i przekazanie zlecenia** — kierowca prosi, admin akceptuje albo odrzuca
- **Dyspozycyjność** — zapisany dzień jest zablokowany, kierowca może poprosić o odblokowanie
- **Wycena po kodzie pocztowym** — wpisz np. `Kłaj 32-015`, a formularz pokaże dystans i kwotę
- **Panel kursów** z tabelą stawek i eksportem do Excela
- **OC sprawcy i Assistance** — ubezpieczyciel, stałe miejsca wydań, podgląd PDF (placeholder)
- **Mapy i telefony** — pinezka otwiera Mapy Google, numery w notatkach są klikalne
- **Historia przypisań i edycji**, wyszukiwarka, filtr dat, filtr „Tylko moje”
- **Zarządzanie użytkownikami** (admin), dark mode, widok na telefon

Firma, partnerzy, stawki, auta i osoby są zmyślone.

### Scenariusz na pokaz

- Jako **Admin** otwórz dzwoneczek: czekają dwie prośby (przekazanie zlecenia i odblokowanie dnia)
- Przełącz na **User** i na zleceniu `KR438DM` kliknij „✓ Zapisano ▾”, aby poprosić o przekazanie
- Wróć na **Admin**, zaakceptuj prośbę w dzwoneczku i sprawdź, że zlecenie zmieniło kierowcę
- Dodaj zlecenie z adresem `Kłaj 32-015` i zobacz wycenę pod polem lokalizacji

## Przełączanie ról

Baner demo pozwala przełączać się między dwoma kontami:

| Rola | Użytkownik | Opis |
|------|------------|------|
| **Admin** | Anna Nowak | Pełne uprawnienia — zarządzanie użytkownikami, usuwanie i duplikowanie zleceń, akceptacja próśb |
| **User** | Jan Kowalski | Standardowy kierowca — tworzenie zleceń, zapisywanie się, prośby, dyspozycyjność |

## Co posiada więcej wersja produkcyjna

Wersja produkcyjna rozszerza demo o funkcjonalności wymagające backendu:

- **Baza danych PostgreSQL (Supabase)** — trwałe przechowywanie danych z politykami RLS (Row Level Security)
- **Autoryzacja** — rejestracja i logowanie przez Supabase Auth (email/hasło), zaproszenia nowych użytkowników
- **Real-time updates** — zmiany widoczne natychmiast u wszystkich użytkowników bez odświeżania strony (Supabase Realtime / WebSocket)
- **Push notifications** — powiadomienia o nowych zleceniach nawet gdy aplikacja jest zamknięta (Web Push API + Service Worker + Edge Functions)
- **Powiadomienia na grupę WhatsApp** — opcjonalne, przy dodawaniu zlecenia
- **Szyfrowanie notatek** — notatki są zaszyfrowane w bazie danych
- **Automatyczne przypomnienia** — cron job wysyłający powiadomienia o dyspozycyjności o ustalonych porach
- **Progressive Web App (PWA)** — instalacja na urządzeniu, pełna obsługa offline z Service Workerem
- **Edge Functions** — wysyłka push notifications i zarządzanie użytkownikami po stronie serwera
- **Zabezpieczenia** — CSP, walidacja payloadów, ograniczenia długości pól, ochrona przed eskalacją uprawnień

Architektura aplikacji jest modularna — **nowe funkcjonalności można dołożyć w razie potrzeby** przyszłych klientów bez przebudowy istniejącego kodu.

## Technologie

- **Frontend:** React 19 + Vite 7
- **Backend (produkcja):** Supabase (PostgreSQL, Auth, Realtime, Edge Functions)
- **UI:** react-hot-toast, custom CSS (mobile-first), WCAG 2.1 AA
- **Testy:** Vitest + React Testing Library

## Dane

Kody pocztowe w `public/postal-codes.csv` pochodzą z [GeoNames](https://www.geonames.org/) (licencja [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).

## Skrypty

| Komenda | Opis |
|---------|------|
| `npm run dev` | Serwer deweloperski (Vite) |
| `npm run build` | Build produkcyjny do `dist/` |
| `npm run test` | Testy jednostkowe (watch mode) |
| `npm run test:run` | Testy jednostkowe (single run) |
| `npm run lint` | Linting kodu (ESLint) |
