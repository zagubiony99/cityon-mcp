// Atrapa backendu cityon.pl (/api/public/mcp/*) z danymi testowymi, do testów lokalnych
// i MCP Inspectora, zanim backend z tymi adresami trafi na produkcję. Kształt odpowiedzi
// odpowiada McpController w backendzie. Uruchom: node scripts/mock-api.mjs  (port 8788)
import http from "node:http";

const BAZA = "https://cityon.pl";
const pizzeria = {
  id: "5f0c1d2e-0000-4000-8000-000000000001", slug: "pizzeria-roma-krakow", name: "Pizzeria Roma",
  category: "Pizzerie", address: "ul. Floriańska 10, 31-019 Kraków", city: "Kraków", district: "Stare Miasto",
  postalCode: "31-019", lat: 50.0636, lon: 19.9398, openingState: "OPEN", todayOpen: "11:00", todayClose: "22:00",
  distanceM: null, url: `${BAZA}/miejsce/pizzeria-roma-krakow`,
};
const lokal = {
  id: "8a1b2c3d-0000-4000-8000-000000000002", market: "primary", source: "developer_price_list",
  propertyType: "apartment", name: "Mieszkanie A1", price: 520000, pricePerM2: 11429, areaM2: 45.5, rooms: null,
  address: "ul. Bunscha 5, 30-392 Kraków", city: "Kraków", district: "Dębniki", lat: 50.03, lon: 19.9,
  investment: "Osiedle Testowe", investmentUrl: `${BAZA}/inwestycja/osiedle-testowe-cyon-abc123`,
  developer: "Deweloper Test", developerUrl: `${BAZA}/deweloper/deweloper-test`, priceValidFrom: "2026-10-01",
  url: `${BAZA}/mieszkanie/osiedle-testowe-a1-cyon-xyz789`,
};
const miasto = { name: "Kraków", slug: "krakow", url: `${BAZA}/krakow` };

const trasy = {
  "/szukaj": (q) => q.get("q")?.length >= 2 ? { city: miasto, results: [pizzeria] } : [400, { error: "Podaj frazę (min. 2 znaki) albo kategorię." }],
  "/kategorie": () => ({ city: miasto, results: [{ name: "Pizzerie", slug: "pizzerie", count: 430, url: `${BAZA}/krakow/pizzerie` }] }),
  "/w-poblizu": () => ({ radiusKm: 2, results: [{ ...pizzeria, distanceM: 120 }] }),
  "/ceny-mieszkan": () => ({
    city: "Kraków", source: "Rejestr Cen Nieruchomości (akty notarialne), GUGiK, licencja CC BY 4.0; opracowanie cityon.pl",
    currency: "PLN", all: { medianPerM2: 14838, transactions: 11818 }, yearOverYearChangePct: 4.5,
    districts: [], url: `${BAZA}/krakow/ceny-mieszkan`,
  }),
  "/nieruchomosci/szukaj": () => ({ city: miasto, primaryMarket: { medianPricePerM2: 15200 }, results: [lokal] }),
  "/nieruchomosci/lokal": (q) => q.get("id") ? { ...lokal, previousPrice: 540000 } : [404, { error: "Nie ma takiego lokalu." }],
  "/nieruchomosci/inwestycje": () => ({ city: miasto, results: [{ name: "Osiedle Testowe", developer: "Deweloper Test", unitsAvailable: 120, url: lokal.investmentUrl }] }),
  "/nieruchomosci/wycena": (q) => Number(q.get("metraz")) >= 12 ? {
    stanNa: "2026-12-08", miasto: { slug: "krakow", nazwa: "Kraków", ofert: 3999 },
    wynik: { obszar: { nazwa: "Dębniki", poziom: "DZIELNICA" }, zaM2: { p25: 13747, mediana: 15076, p75: 17081 },
      cena: { od: 687000, srodek: 754000, do: 854000 }, proba: 45, uwzglednione: ["metraż 40–63 m²"], pominiete: [] },
    podobne: [], city: miasto, url: `${BAZA}/krakow/wycena-mieszkania?metraz=${q.get("metraz")}`,
  } : [400, { error: "Podaj metraż od 12 do 250 m²." }],
  "/dzialka": (q) => q.get("numer") || q.get("lat") ? {
    plot: { id: "120615_2.0007.100", number: "100", precinct: "Modlniczka", commune: "Wielka Wieś", areaM2Approx: 5100 },
    zoningPlan: { status: "plan_exists_details_unavailable" }, disclaimer: "To nie zaświadczenie.",
    url: `${BAZA}/sprawdz-dzialke#dzialka=120615_2.0007.100`,
  } : [400, { error: "Podaj numer działki albo współrzędne." }],
  "/wydarzenia": () => ({ city: miasto, total: 1, results: [{ title: "Koncert testowy", date: "2027-01-02", time: "19:00", venue: "Klub", url: `${BAZA}/miejsce/klub` }] }),
  "/lotto": () => ({ results: [{ game: "Lotto", draws: [{ date: "2026-12-26", numbers: [3, 11, 19, 27, 38, 45] }], url: `${BAZA}/wyniki-lotto` }] }),
  "/nieruchomosci/inwestycja": () => ({ name: "Osiedle Testowe", developer: "Deweloper Test", cheapestUnits: [lokal], url: lokal.investmentUrl }),
};

http.createServer((req, res) => {
  const u = new URL(req.url, "http://localhost");
  const sciezka = u.pathname.replace(/^\/api\/public\/mcp/, "");
  let wynik;
  if (sciezka.startsWith("/firma/")) {
    const id = decodeURIComponent(sciezka.slice(7));
    wynik = id.includes("roma") || id === pizzeria.id
      ? { ...pizzeria, openingHours: { monday: "11:00-22:00", sunday: null }, phone: "+48 600 100 200", rating: 4.6, reviewCount: 12 }
      : [404, { error: "Nie ma takiej firmy w cityon.pl." }];
  } else {
    const t = trasy[sciezka];
    wynik = t ? t(u.searchParams) : [404, { error: "nieznany adres atrapy" }];
  }
  const [status, body] = Array.isArray(wynik) ? wynik : [200, wynik];
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}).listen(8788, () => console.log("atrapa API cityon na http://localhost:8788"));
