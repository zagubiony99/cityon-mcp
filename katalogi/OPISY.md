# Wpisy do katalogów MCP (szkic, 12.11.2026)

Nic z tego nie jest jeszcze wysłane. Każdy wpis wysyłamy dopiero po akceptacji właściciela.
Warunek wstępny: scalony i wdrożony MR frontu !694 (adres https://cityon.pl/mcp i /polityka-prywatnosci-mcp).

## Dane wspólne

- Nazwa: cityon.pl
- Adres serwera: https://cityon.pl/mcp (Streamable HTTP, bez uwierzytelniania, tylko odczyt)
- Strona: https://cityon.pl
- Polityka prywatności: https://cityon.pl/polityka-prywatnosci-mcp
- Kontakt: https://cityon.pl/kontakt
- Kategorie: Local search, Maps & location, Real estate, Data

### Krótki opis (EN, do 100 znaków)
Polish local businesses, opening hours, real estate and apartment prices from cityon.pl

### Opis (EN)
Search Polish local businesses and real estate from cityon.pl, a directory of over 850,000 business listings
across Poland. Assistants can find businesses by name or type in any Polish city, check opening hours, address
and contact details, list nearby places, browse apartments and houses for sale (developer price lists and
listings), look up new developments, and get transaction prices from the official Polish Real Estate Price
Register (notarial deeds). Read only, no account needed. Every result links back to the source page on cityon.pl.

### Opis (PL)
Firmy i nieruchomości z cityon.pl dla asystentów AI: ponad 850 tys. wizytówek z całej Polski. Wyszukiwanie firm
po nazwie lub rodzaju w mieście, godziny otwarcia, adresy, firmy w pobliżu, mieszkania i domy na sprzedaż
(wykazy cen deweloperów i ogłoszenia), inwestycje deweloperskie oraz ceny transakcyjne z aktów notarialnych
(Rejestr Cen Nieruchomości). Tylko odczyt, bez konta. Każdy wynik ma link do strony na cityon.pl.

### Narzędzia
search_businesses, get_business, list_categories, nearby, search_properties, get_property, list_investments,
get_investment, get_apartment_prices

### Przykładowe pytania
- „Apteka czynna teraz w Gdańsku, Wrzeszcz”
- „Ile kosztuje metr mieszkania w Krakowie z aktów notarialnych?”
- „Nowe inwestycje deweloperskie w Poznaniu z cenami od m²”
- „Mechanik samochodowy blisko ul. Piotrkowskiej w Łodzi”

## Katalogi (kolejność)

1. Oficjalny rejestr MCP (registry.modelcontextprotocol.io): plik `katalogi/server.json`, publikacja narzędziem
   `mcp-publisher`. Nazwa w przestrzeni domeny `pl.cityon/*` wymaga potwierdzenia domeny: plik
   `https://cityon.pl/.well-known/mcp-registry-auth` z kluczem publicznym (klucz prywatny zostaje lokalnie)
   albo rekord TXT w DNS. Z rejestru korzystają inne katalogi (np. PulseMCP), więc to najważniejszy wpis.
2. Smithery (smithery.ai): dodanie serwera zdalnego po adresie URL, logowanie przez GitHub.
3. Glama (glama.ai/mcp/servers): zgłoszenie serwera zdalnego.
4. mcp.so: formularz „Submit”.
5. Później: katalog aplikacji ChatGPT (wymaga konta deweloperskiego OpenAI i przeglądu) oraz katalog
   konektorów Anthropic (formularz zgłoszeniowy).
