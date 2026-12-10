# Zgłoszenie do katalogu wtyczek ChatGPT (OpenAI)

Paczka: `scripts/paczka-openai.sh` → `dist/cityon-openai-plugin-<wersja>.zip` (plugin.json, mcp.json, skill, logo).
Panel: https://platform.openai.com/plugins

## Kolejność
1. Weryfikacja wydawcy (raz): platform.openai.com/settings/organization/general → Verify (osoba albo firma). Nazwa „CityOn” pokaże się w katalogu.
2. Backend !776 (get_rent_prices) i front !867 (/.well-known/openai-apps-challenge) wdrożone.
3. Worker 0.6.0: `npm run deploy`.
4. Panel → Upload ZIP → Connect MCP → skopiuj token → `npx wrangler secret put OPENAI_APPS_CHALLENGE` (wklej token) → sprawdź `curl https://cityon.pl/.well-known/openai-apps-challenge` → Verify Domain.
5. Skan narzędzi → uzupełnij uzasadnienia adnotacji (niżej) → nagranie demo (URL) → 5 testów pozytywnych i 3 negatywne (są w plugin.json, sprawdzić w ChatGPT na koncie testowym) → Submit for review.

## Uzasadnienia adnotacji (wszystkie narzędzia)
- readOnlyHint: true. Narzędzie tylko czyta publiczne dane cityon.pl, niczego nie zapisuje ani nie zmienia.
- destructiveHint: false. Brak operacji zapisu lub usuwania.
- openWorldHint: false. Dane pochodzą wyłącznie z katalogu cityon.pl (ograniczony zbiór), narzędzie nie publikuje niczego ani nie kontaktuje się z osobami trzecimi.
- idempotentHint: true. To samo zapytanie zwraca te same dane (do odświeżenia katalogu).

## Uwagi
- Bez logowania: auth `none`, bez nagłówków i kluczy.
- Kraj: PL. Kategoria: Data & Analytics (brak kategorii nieruchomości).
- Odpowiedzi nie zawierają reklam ani treści sponsorowanych; tylko linki informacyjne do cityon.pl.
