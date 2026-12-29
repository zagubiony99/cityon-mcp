import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiError, pobierz, type Env, type Parametry } from "./api.js";

/**
 * Narzędzia MCP cityon.pl. Opisy są po angielsku i po polsku, bo od nich zależy, czy asystent
 * w ogóle sięgnie po narzędzie. Każdy wynik niesie kanoniczny adres strony na cityon.pl.
 *
 * Zasady pisania tekstów: bez półpauz i myślników typu em dash (decyzja właściciela serwisu).
 */

export const INSTRUKCJE = [
  "cityon.pl is a Polish local directory: about 954,000 businesses and places in about 54,000 localities,",
  "with opening hours, addresses and categories. It is also a real estate portal: about 200,000 property listings",
  "across Poland from real estate agencies (apartments, houses, building and other plots, commercial premises,",
  "warehouses, garages and rooms, for sale and for rent), updated daily,",
  "plus new-build apartments from statutory developer price lists and transaction prices from notarial deeds.",
  "Use these tools for questions about businesses, services, opening hours, buying or renting property, housing prices,",
  "rents and what an apartment is worth in Poland, zoning plans for a plot of land, upcoming events in Polish cities",
  "and Polish lottery (Lotto) results.",
  "Always show the user the cityon.pl link (field \"url\") for every result you mention.",
  "Prices from developer price lists are asking prices valid on the date in \"priceValidFrom\".",
  "For rentals the price is the monthly rent in PLN.",
  "",
  "cityon.pl to polska wyszukiwarka lokalna: ok. 954 tys. firm i miejsc w ok. 54 tys. miejscowości,",
  "z godzinami otwarcia, adresami i kategoriami. To także portal nieruchomości: ok. 200 tys. ofert z całej Polski",
  "od biur nieruchomości (mieszkania, domy, działki, lokale użytkowe, hale, garaże i pokoje, na sprzedaż i wynajem),",
  "aktualizowanych codziennie, oraz nowe mieszkania z ustawowych wykazów cen",
  "deweloperów i ceny transakcyjne z aktów notarialnych. Są też: plan miejscowy dla działki, wydarzenia w miastach",
  "i wyniki Lotto.",
  "Przy każdym wspomnianym wyniku podawaj użytkownikowi link do cityon.pl z pola \"url\".",
].join("\n");

const TYLKO_ODCZYT = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const miasto = z.string().min(2).max(80)
  .describe("City or town in Poland, e.g. \"Kraków\" or \"krakow\". Miasto lub miejscowość, np. \"Kraków\".");
const limit = (domyslnie: number) => z.number().int().min(1).max(20).default(domyslnie)
  .describe("Max results, 1 to 20. Liczba wyników, od 1 do 20.");

type Wynik = { content: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

function wynik(dane: Record<string, unknown>): Wynik {
  return { content: [{ type: "text", text: JSON.stringify(dane) }], structuredContent: dane };
}

/**
 * Odpowiedzi backendu sprzed MR „MCP: działki, lokale, wynajem” (17.11.2026): nie zna rodzajów poza mieszkaniem
 * i domem ani statystyki. Zamiast surowego „typ: apartment albo house.” albo „HTTP 404” mówimy, co działa już teraz.
 */
const JESZCZE_NIE = "This option is being enabled on cityon.pl and will work shortly; for now search apartments or houses for sale. "
  + "Ta opcja jest właśnie włączana na cityon.pl i za chwilę zadziała; na razie szukaj mieszkań lub domów na sprzedaż.";

function blad(e: unknown): Wynik {
  const staryBackend = e instanceof ApiError
    && ((e.status === 400 && e.message.startsWith("typ: apartment albo house")) || (e.status === 404 && e.message === "HTTP 404"));
  const tekst = staryBackend ? JESZCZE_NIE : e instanceof ApiError ? e.message : "Unexpected error. Nieoczekiwany błąd.";
  return { content: [{ type: "text", text: tekst }], isError: true };
}

async function wywolaj(env: Env, ctx: ExecutionContext | undefined, sciezka: string, p: Parametry, limitCzasuMs?: number): Promise<Wynik> {
  try {
    return wynik(await pobierz(env, sciezka, p, ctx, limitCzasuMs));
  } catch (e) {
    return blad(e);
  }
}

export function zarejestrujNarzedzia(server: McpServer, env: Env, ctx?: ExecutionContext): void {
  // Katalog konektorów Claude czyta nazwę narzędzia z annotations.title (26.11.2026), więc dublujemy tytuł.
  const rejestruj: McpServer["registerTool"] = ((name: string, cfg: any, cb: any) =>
    server.registerTool(name, { ...cfg, annotations: { ...cfg.annotations, title: cfg.title } }, cb)) as any;
  // ── firmy ────────────────────────────────────────────────────────────────────────────────

  rejestruj("search_businesses", {
    title: "Search businesses in Poland / Szukaj firm",
    description: [
      "Find businesses and places in Poland by name or type, optionally in a city and category.",
      "Returns up to 20 results with address, today's opening hours, coordinates and a cityon.pl link.",
      "Use for questions like \"pizzeria in Kraków\", \"Biedronka Gdańsk\", \"locksmith Poznań\".",
      "Szukaj firm i miejsc w Polsce po nazwie lub rodzaju, opcjonalnie w mieście i kategorii.",
      "Zwraca do 20 wyników z adresem, dzisiejszymi godzinami, współrzędnymi i linkiem do cityon.pl.",
    ].join(" "),
    inputSchema: {
      query: z.string().min(2).max(100)
        .describe("Business name or type, e.g. \"pizzeria\", \"Żabka\". Nazwa lub rodzaj firmy."),
      city: miasto.optional(),
      category: z.string().max(100).optional()
        .describe("Category slug, e.g. \"pizzerie\". Slug kategorii, np. \"pizzerie\"."),
      limit: limit(10),
    },
    annotations: TYLKO_ODCZYT,
  }, async ({ query, city, category, limit }) =>
    wywolaj(env, ctx, "szukaj", { q: query, miasto: city, kategoria: category, limit }));

  rejestruj("get_business", {
    title: "Business details / Szczegóły firmy",
    description: [
      "Full details of one business: categories, address, coordinates, opening hours for each weekday,",
      "website and social links, rating from cityon.pl reviews, phone number when the owner allows it, cityon.pl link.",
      "Accepts a business id, slug or cityon.pl/miejsce/... link.",
      "Pełne dane jednej firmy: kategorie, adres, współrzędne, godziny na każdy dzień, strona www, ocena,",
      "telefon (gdy właściciel go udostępnia) i link. Przyjmuje id, slug albo link cityon.pl/miejsce/...",
    ].join(" "),
    inputSchema: {
      id_or_slug: z.string().min(3).max(200)
        .describe("Business id (UUID), slug or cityon.pl link. Id, slug albo link do wizytówki."),
    },
    annotations: TYLKO_ODCZYT,
  }, async ({ id_or_slug }) => {
    try {
      return wynik(await pobierz(env, "firma/" + encodeURIComponent(id_or_slug.trim()), {}, ctx));
    } catch (e) {
      return blad(e);
    }
  });

  rejestruj("list_categories", {
    title: "Business categories / Kategorie firm",
    description: [
      "List business categories with the number of businesses: in a given city, or the largest ones in Poland.",
      "Each category has a slug and a cityon.pl link to the category page.",
      "Lista kategorii firm z liczbą firm: w danym mieście albo największe w Polsce.",
      "Każda kategoria ma slug i link do strony kategorii na cityon.pl.",
    ].join(" "),
    inputSchema: {
      city: miasto.optional(),
      limit: z.number().int().min(1).max(100).default(50)
        .describe("Max categories, 1 to 100. Liczba kategorii, od 1 do 100."),
    },
    annotations: TYLKO_ODCZYT,
  }, async ({ city, limit }) => wywolaj(env, ctx, "kategorie", { miasto: city, limit }));

  rejestruj("nearby", {
    title: "Businesses nearby / Firmy w pobliżu",
    description: [
      "Find the closest businesses around a point in Poland, optionally of one category, within a radius up to 10 km.",
      "Results are sorted by distance and include distance in meters and a cityon.pl link.",
      "Najbliższe firmy wokół punktu w Polsce, opcjonalnie z jednej kategorii, w promieniu do 10 km.",
      "Wyniki od najbliższego, z odległością w metrach i linkiem do cityon.pl.",
    ].join(" "),
    inputSchema: {
      lat: z.number().min(48.9).max(55.1).describe("Latitude. Szerokość geograficzna."),
      lng: z.number().min(14).max(24.2).describe("Longitude. Długość geograficzna."),
      category: z.string().max(100).optional()
        .describe("Category slug, e.g. \"apteki\". Slug kategorii, np. \"apteki\"."),
      radius_km: z.number().min(0.1).max(10).default(2).describe("Radius in km, up to 10. Promień w km, do 10."),
      limit: limit(10),
    },
    annotations: TYLKO_ODCZYT,
  }, async ({ lat, lng, category, radius_km, limit }) =>
    wywolaj(env, ctx, "w-poblizu", { lat, lon: lng, kategoria: category, promienKm: radius_km, limit }));

  // ── nieruchomości ────────────────────────────────────────────────────────────────────────

  rejestruj("search_properties", {
    title: "Real estate for sale or rent in Poland / Nieruchomości na sprzedaż i wynajem",
    description: [
      "Search real estate listings in a Polish city or around it: apartments, houses, plots (building, agricultural",
      "and other land), commercial premises (shops, offices, services), warehouses, garages and rooms, for sale or for rent.",
      "cityon.pl has about 200,000 listings from real estate agencies across Poland, updated daily,",
      "plus new-build apartments and houses from statutory developer price lists.",
      "Filter by property type, transaction, market, price range, area, price per m2, plot type and radius around the city",
      "(e.g. \"building plot near Kraków up to 300,000 PLN\" or \"commercial premises for rent in Kielce\").",
      "By default the most recently confirmed listings come first; sort=price lists the cheapest first and is only",
      "for when the user asks for the cheapest. Listings priced far below similar ones nearby carry a \"warning\" field",
      "and come last: do not present them as bargains, pass the warning on.",
      "Each result has type, transaction, market, price (monthly rent for rentals), price per m2,",
      "area, address, plot type for land, developer and price list date for new builds, and a cityon.pl link.",
      "Szukaj ofert nieruchomości w mieście lub w okolicy: mieszkania, domy, działki, lokale użytkowe, hale, garaże",
      "i pokoje, na sprzedaż albo wynajem. Ok. 200 tys. ofert od biur nieruchomości z całej Polski, aktualizowanych",
      "codziennie, oraz nowe mieszkania z wykazów cen deweloperów. Filtry: rodzaj, transakcja, rynek, cena,",
      "metraż, cena za m2, rodzaj działki i promień wokół miasta. Przy wynajmie cena to czynsz miesięczny.",
      "Domyślnie najpierw najświeższe oferty; od najtańszej (sort=price) tylko na wyraźną prośbę.",
      "Oferty z polem warning mają cenę dużo niższą niż podobne i stoją na końcu.",
    ].join(" "),
    inputSchema: {
      city: miasto,
      property_type: z.enum(["apartment", "house", "land", "commercial", "warehouse", "garage", "room", "any"])
        .default("apartment")
        .describe("apartment, house, land (plots), commercial (shops, offices, service premises), warehouse (halls), "
          + "garage, room, or any. Mieszkanie, dom, działka, lokal użytkowy, hala lub magazyn, garaż, pokój albo wszystkie."),
      transaction: z.enum(["sale", "rent"]).default("sale")
        .describe("sale or rent. For rent the price is monthly. Sprzedaż albo wynajem (cena miesięczna)."),
      market: z.enum(["all", "primary", "secondary"]).default("all")
        .describe("primary = new builds from developers, secondary = resale. pierwotny lub wtórny."),
      plot_type: z.enum(["budowlana", "rolna", "przemyslowa", "rekreacyjna", "siedliskowa", "lesna"]).optional()
        .describe("Only for land: budowlana = building plot, rolna = agricultural, przemyslowa = industrial, "
          + "rekreacyjna = recreational, siedliskowa = farmstead, lesna = forest. Rodzaj działki."),
      radius_km: z.number().min(0).max(50).optional()
        .describe("Also include listings up to this many km from the city, e.g. 20 for \"near Kraków\". "
          + "Developer price lists stay limited to the city itself. Promień wokół miasta w km, do 50."),
      min_price: z.number().int().positive().optional().describe("Min total price (or monthly rent) in PLN. Cena min. w zł."),
      max_price: z.number().int().positive().optional().describe("Max total price (or monthly rent) in PLN. Cena maks. w zł."),
      min_area_m2: z.number().positive().optional().describe("Min area in m2. Metraż min."),
      max_area_m2: z.number().positive().optional().describe("Max area in m2. Metraż maks."),
      max_price_per_m2: z.number().int().positive().optional().describe("Max price per m2 in PLN. Cena maks. za m2."),
      sort: z.enum(["relevance", "price"]).default("relevance")
        .describe("relevance = most recently confirmed listings first (default); price = cheapest first, only when the "
          + "user asks for the cheapest. Kolejność: najświeższe albo od najtańszej (tylko na wyraźną prośbę)."),
      limit: limit(10),
    },
    annotations: TYLKO_ODCZYT,
  }, async (a) => {
    const w = await wywolaj(env, ctx, "nieruchomosci/szukaj", {
      miasto: a.city, rynek: a.market, typ: a.property_type,
      // Domyślnej sprzedaży nie wysyłamy: backend sprzed 0.2.0 nie zna tego parametru, a sprzedaż i tak jest domyślna.
      transakcja: a.transaction === "rent" ? "rent" : undefined,
      rodzajDzialki: a.plot_type, promienKm: a.radius_km || undefined, cenaMin: a.min_price,
      cenaMax: a.max_price, metrazMin: a.min_area_m2, metrazMax: a.max_area_m2, cenaM2Max: a.max_price_per_m2, limit: a.limit,
      // Domyślnej kolejności nie wysyłamy: backend i tak ją przyjmuje, a starszy (sprzed 09.12.2026) parametru nie zna.
      sort: a.sort === "price" ? "price" : undefined,
    });
    // Stary backend pomija parametr transakcji i oddałby oferty sprzedaży jako wynajem. Nowy zawsze podaje „transaction”.
    const wyniki = (w.structuredContent?.results ?? []) as Record<string, unknown>[];
    if (a.transaction === "rent" && wyniki.some((r) => r.transaction !== "rent")) {
      return { content: [{ type: "text", text: JESZCZE_NIE }], isError: true };
    }
    return w;
  });

  rejestruj("get_property", {
    title: "Property details / Szczegóły nieruchomości",
    description: [
      "Details of one property: apartment, house, plot, commercial premises or other listing, or a new-build unit.",
      "Price, price per m2, area, floor and build year for listings, price history for new builds,",
      "investment and developer, price list date, cityon.pl link. Accepts a listing id",
      "or a cityon.pl/ogloszenie/... or cityon.pl/mieszkanie/... link.",
      "Szczegóły jednej oferty (mieszkanie, dom, działka, lokal) albo lokalu z wykazu dewelopera,",
      "z historią ceny dla nowych mieszkań. Podaj id albo link.",
    ].join(" "),
    inputSchema: {
      id_or_url: z.string().min(6).max(300).describe("Id (UUID) or cityon.pl link. Id albo link."),
    },
    annotations: TYLKO_ODCZYT,
  }, async ({ id_or_url }) => wywolaj(env, ctx, "nieruchomosci/lokal", { id: id_or_url }));

  rejestruj("get_property_stats", {
    title: "Real estate offer counts / Liczba ofert nieruchomości",
    description: [
      "How many real estate listings cityon.pl has right now, by property type (apartment, house, land, commercial,",
      "warehouse, garage, room) and transaction (sale or rent), in one city or in all of Poland.",
      "Without a city it also lists the cities with the most listings. Includes the number of available units",
      "from current developer price lists. Use it to see what is on offer before searching.",
      "Ile ofert nieruchomości jest teraz na cityon.pl, według rodzaju i transakcji, w mieście albo w całej Polsce,",
      "z miastami o największej liczbie ofert i liczbą wolnych lokali z wykazów deweloperów.",
    ].join(" "),
    inputSchema: { city: miasto.optional() },
    annotations: TYLKO_ODCZYT,
  }, async ({ city }) => wywolaj(env, ctx, "nieruchomosci/statystyki", { miasto: city }));

  rejestruj("list_investments", {
    title: "New-build investments in a city / Inwestycje deweloperskie w mieście",
    description: [
      "New-build housing investments in a Polish city from developer price lists: developer, available units,",
      "price range, price per m2 from, area range, completion date, data date and cityon.pl link,",
      "plus the city's median asking price per m2.",
      "Inwestycje mieszkaniowe w mieście z wykazów deweloperów: deweloper, wolne lokale, zakres cen,",
      "cena od za m2, metraże, termin oddania, data danych i link, oraz mediana zł/m2 w mieście.",
    ].join(" "),
    inputSchema: { city: miasto, limit: limit(10) },
    annotations: TYLKO_ODCZYT,
  }, async ({ city, limit }) => wywolaj(env, ctx, "nieruchomosci/inwestycje", { miasto: city, limit }));

  rejestruj("get_investment", {
    title: "Investment details / Szczegóły inwestycji",
    description: [
      "Details of one new-build investment: developer, address, prices, areas, rooms, units available,",
      "completion date, website, cityon.pl link and the 10 cheapest available units.",
      "Accepts an investment id or cityon.pl/inwestycja/... link.",
      "Szczegóły inwestycji: deweloper, adres, ceny, metraże, wolne lokale, termin, link i 10 najtańszych lokali.",
    ].join(" "),
    inputSchema: {
      id_or_url: z.string().min(6).max(300).describe("Investment id or cityon.pl/inwestycja/... link."),
    },
    annotations: TYLKO_ODCZYT,
  }, async ({ id_or_url }) => wywolaj(env, ctx, "nieruchomosci/inwestycja", { id: id_or_url }));

  rejestruj("get_apartment_prices", {
    title: "Apartment transaction prices / Ceny transakcyjne mieszkań",
    description: [
      "Real transaction prices of apartments in a Polish city from notarial deeds (official Price Register, RCN):",
      "median price per m2 for all, primary and secondary market, quartiles, median price and area,",
      "year over year change, districts, number of transactions and a cityon.pl link.",
      "Also links to current apartments for sale on cityon.pl in the city and in each district (listingsUrl).",
      "Ceny transakcyjne mieszkań w mieście z aktów notarialnych (Rejestr Cen Nieruchomości): mediana zł/m2,",
      "rynek pierwotny i wtórny, kwartyle, zmiana rok do roku, dzielnice i link do cityon.pl,",
      "a także linki do ofert sprzedaży mieszkań w mieście i w dzielnicach (listingsUrl).",
    ].join(" "),
    inputSchema: { city: miasto },
    annotations: TYLKO_ODCZYT,
  }, async ({ city }) => wywolaj(env, ctx, "ceny-mieszkan", { miasto: city }));

  rejestruj("get_rent_prices", {
    title: "Apartment rent prices / Ceny najmu mieszkań",
    description: [
      "How much it costs to rent an apartment in a Polish city, e.g. \"how much is rent in Wrocław\" or",
      "\"average rent for a studio in Kraków\": median monthly rent in PLN, the range where half of the listings fall",
      "(p25Rent to p75Rent), median rent per m2 and area, number of listings, by rooms (studio, 2, 3, 4+),",
      "by district (most expensive first), typical extra admin fee and deposit, change from the previous month,",
      "the data date (asOf) and a cityon.pl link to the rent prices page, plus links to rental listings.",
      "Computed from current rental listings on cityon.pl, each apartment counted once, outliers removed.",
      "Ceny najmu mieszkań w mieście z ogłoszeń w cityon.pl: mediana czynszu, przedział, zł/m2, kawalerki i liczba pokoi,",
      "dzielnice, opłaty i kaucja, stan na dzień i link do strony cen najmu.",
    ].join(" "),
    inputSchema: { city: miasto },
    annotations: TYLKO_ODCZYT,
  }, async ({ city }) => wywolaj(env, ctx, "nieruchomosci/ceny-najmu", { miasto: city }));

  rejestruj("estimate_apartment_value", {
    title: "Apartment valuation / Wycena mieszkania",
    description: [
      "Estimate what an apartment in a Polish city is worth, e.g. \"how much is a 50 m2 2-room flat in Dębniki, Kraków worth\".",
      "Compares it with similar apartments for sale on cityon.pl (area, rooms, district, floor, build year, market)",
      "and returns the price range in PLN (wynik.cena: od = low, srodek = middle, do = high), price per m2 quartiles",
      "(wynik.zaM2), the sample size and the area used, median asking price per m2 in the district and city (porownanie),",
      "real transaction prices from notarial deeds for the city (transakcyjne, RCN), up to 8 similar listings with links (podobne),",
      "the data date (stanNa) and a cityon.pl link to the valuation page. This is an indicative estimate from asking prices,",
      "not a certified appraisal; say so to the user.",
      "Orientacyjna wycena mieszkania w mieście z podobnych ofert na sprzedaż w cityon.pl: widełki ceny, zł/m2,",
      "mediana dzielnicy i miasta, ceny transakcyjne z aktów notarialnych, podobne oferty i link do strony wyceny.",
      "To nie jest operat rzeczoznawcy.",
    ].join(" "),
    inputSchema: {
      city: miasto,
      area_m2: z.number().min(12).max(250).describe("Apartment area in m2, 12 to 250. Metraż w m2."),
      rooms: z.number().int().min(1).max(10).optional().describe("Number of rooms, 1 to 10. Liczba pokoi."),
      district: z.string().min(2).max(80).optional()
        .describe("District name, e.g. \"Dębniki\". If unknown, the whole city is used. Dzielnica, np. \"Dębniki\"."),
      floor: z.number().int().min(0).max(60).optional().describe("Floor, 0 = ground floor. Piętro, 0 to parter."),
      build_year: z.number().int().min(1800).max(2100).optional().describe("Year the building was built. Rok budowy."),
      market: z.enum(["all", "primary", "secondary"]).default("all")
        .describe("primary = new build from a developer, secondary = resale. Rynek pierwotny lub wtórny."),
    },
    annotations: TYLKO_ODCZYT,
  }, async (a) => wywolaj(env, ctx, "nieruchomosci/wycena", {
    miasto: a.city, metraz: a.area_m2, pokoje: a.rooms, dzielnica: a.district, pietro: a.floor, rok: a.build_year,
    rynek: a.market === "all" ? undefined : a.market,
  }));

  // ── działka, wydarzenia, Lotto (0.7.0, 29.12.2026) ───────────────────────────────────────

  rejestruj("check_plot", {
    title: "Check a plot of land / Sprawdź działkę",
    description: [
      "Check a plot of land in Poland by its number or coordinates: precinct, commune, approximate area,",
      "and the local zoning plan (MPZP) from the national register: whether a plan covers the plot, the symbol",
      "(e.g. MN = single-family houses, MW = apartment blocks), the council resolution and links to it.",
      "Use for questions like \"what can be built on plot Modlniczka 100\" or \"does this plot have a zoning plan\".",
      "zoningPlan.status has distinct values: plan_exists, plan_exists_details_unavailable, not_in_register,",
      "commune_not_connected and unknown_service_not_responding. Only the first two mean there is a plan;",
      "the last two mean it is unknown, so never tell the user there is no plan in those cases.",
      "If several plots share the number, the answer lists matches: ask the user which commune.",
      "Always pass on the disclaimer: only the resolution text is binding, the commune office issues certified extracts.",
      "Sprawdź działkę po numerze albo współrzędnych: obręb, gmina, orientacyjna powierzchnia i plan miejscowy",
      "z krajowego rejestru: czy jest, symbol przeznaczenia, uchwała i linki. Gdy rejestr nie odpowiada, nie wiadomo,",
      "czy plan jest. Wynik to nie wypis z planu.",
    ].join(" "),
    inputSchema: {
      plot: z.string().min(3).max(120).optional()
        .describe("Precinct or village name with the plot number, e.g. \"Modlniczka 100\", or a full id, e.g. "
          + "\"126103_9.0004.183/2\". In cities use the precinct name, not the city. Obręb i numer albo pełny identyfikator."),
      lat: z.number().min(48.9).max(55.1).optional().describe("Latitude, together with lng instead of plot. Szerokość geograficzna."),
      lng: z.number().min(13.9).max(24.3).optional().describe("Longitude, together with lat instead of plot. Długość geograficzna."),
    },
    annotations: TYLKO_ODCZYT,
  }, async ({ plot, lat, lng }) => {
    if (!plot && (lat === undefined || lng === undefined)) {
      return { content: [{ type: "text", text: "Give a plot number or both lat and lng. Podaj numer działki albo obie współrzędne." }], isError: true };
    }
    // Rejestr planów pyta serwer gminy, więc odpowiedź bywa po kilkunastu sekundach.
    return wywolaj(env, ctx, "dzialka", { numer: plot, lat: plot ? undefined : lat, lon: plot ? undefined : lng }, 25_000);
  });

  rejestruj("find_events", {
    title: "Events in a city / Wydarzenia w mieście",
    description: [
      "Upcoming events in a Polish city for the next 30 days: concerts, theatre, shows and other events at venues tracked by cityon.pl.",
      "Each result has the title, date and start time (Polish time), venue, address, a cityon.pl link and a tickets link when known.",
      "Use for questions like \"concerts in Kraków this weekend\" or \"what is on in Gdańsk on Friday\"; pass exact dates.",
      "An empty list does not mean nothing is on in the city.",
      "Nadchodzące wydarzenia w mieście z najbliższych 30 dni: koncerty, spektakle i inne, z datą, godziną, miejscem i linkiem.",
      "Można zawęzić do dat i do samych koncertów. Pusta lista nie znaczy, że nic się nie dzieje.",
    ].join(" "),
    inputSchema: {
      city: miasto,
      date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("First day, YYYY-MM-DD. Pierwszy dzień."),
      date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Last day, YYYY-MM-DD. Ostatni dzień."),
      concerts_only: z.boolean().default(false).describe("Only concerts. Tylko koncerty."),
      limit: limit(10),
    },
    annotations: TYLKO_ODCZYT,
  }, async (a) => wywolaj(env, ctx, "wydarzenia", {
    miasto: a.city, od: a.date_from, do: a.date_to, koncerty: a.concerts_only || undefined, limit: a.limit,
  }));

  rejestruj("get_lotto_results", {
    title: "Polish lottery results / Wyniki Lotto",
    description: [
      "Latest draw results of Polish lottery games run by Totalizator Sportowy: Lotto and Lotto Plus, Eurojackpot, Mini Lotto,",
      "Multi Multi, Ekstra Pensja and Ekstra Premia, Kaskada, Keno and Szybkie 600.",
      "Without a game it returns the last draw of each game; with a game up to 10 recent draws, the prize table of the last",
      "settled draw when available and the draw schedule. Dates and times are Polish time. Includes a cityon.pl link.",
      "Report past results only: do not predict numbers or suggest which numbers to play.",
      "Ostatnie wyniki Lotto, Lotto Plus, Eurojackpot, Mini Lotto, Multi Multi i pozostałych gier: liczby, data, wygrane i link.",
      "Bez podania gry ostatnie losowanie każdej.",
    ].join(" "),
    inputSchema: {
      game: z.enum(["lotto", "eurojackpot", "multi-multi", "mini-lotto", "keno", "ekstra-pensja", "kaskada", "szybkie-600"]).optional()
        .describe("Game; omit for the last draw of every game. Gra; pomiń, żeby dostać ostatnie losowanie każdej."),
      draws: z.number().int().min(1).max(10).default(1)
        .describe("How many recent draws of the chosen game, 1 to 10. Ile ostatnich losowań wybranej gry."),
    },
    annotations: TYLKO_ODCZYT,
  }, async ({ game, draws }) => wywolaj(env, ctx, "lotto", { gra: game, limit: draws }));
}
