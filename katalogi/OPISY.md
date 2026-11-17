# Wpisy do katalogów MCP (szkic, 12.11.2026, nieruchomości dopisane 17.11.2026 dla wersji 0.2.0)

Nic z tego nie jest jeszcze wysłane. Każdy wpis wysyłamy dopiero po akceptacji właściciela.
Warunek wstępny: scalony i wdrożony MR frontu !694 (adres https://cityon.pl/mcp i /polityka-prywatnosci-mcp).

## Dane wspólne

- Nazwa: cityon.pl
- Adres serwera: https://cityon.pl/mcp (Streamable HTTP, bez uwierzytelniania, tylko odczyt)
- Strona: https://cityon.pl
- Polityka prywatności: https://cityon.pl/polityka-prywatnosci-mcp
- Kontakt: https://cityon.pl/kontakt
- Kategorie: Real estate, Local search, Maps & location, Data

### Krótki opis (EN, do 100 znaków)
Polish businesses, opening hours and about 5,000 property listings for sale and rent from cityon.pl

### Opis (EN)
Real estate and local businesses in Poland from cityon.pl. The real estate part has about 5,000 listings from
real estate agencies across Poland: apartments, houses, building and agricultural plots, commercial premises,
warehouses, garages and rooms, for sale and for rent. We plan to grow to about 50,000 listings by the end of 2026.
Assistants can search listings in a city or within a radius around it (for example a building plot near Kraków
up to 300,000 PLN, or commercial premises for rent in Kielce), filter by price, area and price per m², check how
many offers there are by type and city, browse new-build apartments from statutory developer price lists, and get
transaction prices from the official Polish Real Estate Price Register (notarial deeds).
The directory also covers about 954,000 businesses and places with opening hours, addresses and nearby search.
Read only, no account needed. Every result links back to the source page on cityon.pl.

### Opis (PL)
Nieruchomości i firmy z cityon.pl dla asystentów AI. Część nieruchomości to ok. 5 tys. ofert od biur nieruchomości
z całej Polski: mieszkania, domy, działki budowlane i rolne, lokale użytkowe, hale, garaże i pokoje, na sprzedaż
i wynajem. Do końca 2026 roku planujemy rozbudowę do ok. 50 tys. ofert. Asystent znajdzie oferty w mieście albo
w promieniu wokół niego (np. działka budowlana pod Krakowem do 300 tys. zł, lokal na wynajem w Kielcach),
przefiltruje je po cenie, metrażu i cenie za m², sprawdzi liczbę ofert według rodzaju i miasta, przejrzy nowe
mieszkania z ustawowych wykazów cen deweloperów i poda ceny transakcyjne z aktów notarialnych (Rejestr Cen
Nieruchomości). Do tego ok. 954 tys. firm i miejsc z godzinami otwarcia, adresami i wyszukiwaniem w pobliżu.
Tylko odczyt, bez konta. Każdy wynik ma link do strony na cityon.pl.

### Narzędzia
search_properties, get_property, get_property_stats, list_investments, get_investment, get_apartment_prices,
search_businesses, get_business, list_categories, nearby

### Przykładowe pytania
- „Działka budowlana pod Krakowem do 300 tys. zł”
- „Lokal użytkowy na wynajem w Kielcach”
- „Ile ofert nieruchomości jest na cityon.pl w Warszawie?”
- „Ile kosztuje metr mieszkania w Krakowie z aktów notarialnych?”
- „Nowe inwestycje deweloperskie w Poznaniu z cenami od m²”
- „Apteka czynna teraz w Gdańsku, Wrzeszcz”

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
