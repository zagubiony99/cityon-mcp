import { describe, expect, it, vi, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { zarejestrujNarzedzia, INSTRUKCJE } from "../src/tools.js";
import { zbudujUrl } from "../src/api.js";
import { LimitPamieciowy } from "../src/limit.js";
import { handler, adresKlienta } from "../src/server.js";

const env = { API_BASE: "https://api.test" };

async function klient() {
  const server = new McpServer({ name: "cityon", version: "test" }, { instructions: INSTRUKCJE });
  zarejestrujNarzedzia(server, env);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const c = new Client({ name: "test", version: "1" });
  await c.connect(b);
  return c;
}

afterEach(() => vi.unstubAllGlobals());

describe("narzędzia", () => {
  it("rejestruje 15 narzędzi, wszystkie tylko do odczytu, z opisem EN i PL", async () => {
    const { tools } = await (await klient()).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "check_plot", "estimate_apartment_value", "find_events", "get_apartment_prices", "get_business", "get_investment", "get_lotto_results", "get_property", "get_property_stats", "get_rent_prices",
      "list_categories", "list_investments", "nearby", "search_businesses", "search_properties",
    ]);
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.description!.length).toBeGreaterThan(120);
      // Zasada właściciela: bez półpauz i em dash w tekstach dla użytkowników.
      expect(t.description).not.toMatch(/[–—]/);
    }
    expect(INSTRUKCJE).not.toMatch(/[–—]/);
    // Wymóg katalogu Claude: opis narzędzia nie odsyła do innego narzędzia, a tytuł jest też w adnotacjach.
    for (const t of tools) {
      expect(t.annotations?.title).toBe(t.title);
      for (const inne of tools) if (inne.name !== t.name && inne.name !== "nearby") expect(t.description).not.toContain(inne.name);
    }
  });

  it("check_plot: numer albo współrzędne, a sama szerokość nie idzie do backendu", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ plot: { id: "120615_2.0007.100" }, zoningPlan: { status: "not_in_register" } })));
    vi.stubGlobal("fetch", fetchMock);
    const c = await klient();
    const r: any = await c.callTool({ name: "check_plot", arguments: { plot: "Modlniczka 100" } });
    let url = new URL((fetchMock.mock.calls[0] as any)[0]);
    expect(url.pathname).toBe("/api/public/mcp/dzialka");
    expect(url.searchParams.get("numer")).toBe("Modlniczka 100");
    expect(url.searchParams.has("lat")).toBe(false);
    expect(r.structuredContent.zoningPlan.status).toBe("not_in_register");
    await c.callTool({ name: "check_plot", arguments: { lat: 50.1255, lng: 19.838 } });
    url = new URL((fetchMock.mock.calls[1] as any)[0]);
    expect(url.searchParams.get("lon")).toBe("19.838");
    const zle: any = await c.callTool({ name: "check_plot", arguments: { lat: 50.1 } });
    expect(zle.isError).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("odpowiedź z no-store (rejestr planów milczy) nie trafia do pamięci podręcznej, pełna trafia", async () => {
    const put = vi.fn(async () => undefined);
    vi.stubGlobal("caches", { default: { match: async () => undefined, put } });
    const naglowki = { "Cache-Control": "no-store" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { headers: naglowki })));
    const c = await klient();
    await c.callTool({ name: "check_plot", arguments: { plot: "Modlniczka 100" } });
    expect(put).not.toHaveBeenCalled();
    naglowki["Cache-Control"] = "max-age=300, public";
    await c.callTool({ name: "check_plot", arguments: { plot: "Modlniczka 100" } });
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("find_events i get_lotto_results mapują parametry, a zła data i gra spoza listy odpadają na wejściu", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ results: [] })));
    vi.stubGlobal("fetch", fetchMock);
    const c = await klient();
    await c.callTool({ name: "find_events", arguments: { city: "Kraków", date_from: "2027-01-02", date_to: "2027-01-03", concerts_only: true } });
    let url = new URL((fetchMock.mock.calls[0] as any)[0]);
    expect(url.pathname).toBe("/api/public/mcp/wydarzenia");
    expect(Object.fromEntries(url.searchParams)).toEqual({ miasto: "Kraków", od: "2027-01-02", do: "2027-01-03", koncerty: "true", limit: "10" });
    await c.callTool({ name: "get_lotto_results", arguments: { game: "mini-lotto", draws: 3 } });
    url = new URL((fetchMock.mock.calls[1] as any)[0]);
    expect(url.pathname).toBe("/api/public/mcp/lotto");
    expect(url.searchParams.get("gra")).toBe("mini-lotto");
    expect(url.searchParams.get("limit")).toBe("3");
    const r1: any = await c.callTool({ name: "find_events", arguments: { city: "Kraków", date_from: "jutro" } });
    const r2: any = await c.callTool({ name: "get_lotto_results", arguments: { game: "ruletka" } });
    expect(r1.isError && r2.isError).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("get_rent_prices woła ceny najmu miasta i oddaje wynik z linkiem do strony cen najmu", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      city: { name: "Wrocław" }, medianRent: 3100, p25Rent: 2600, p75Rent: 3900, asOf: "2026-12-09",
      url: "https://cityon.pl/wroclaw/ceny-najmu",
    })));
    vi.stubGlobal("fetch", fetchMock);
    const r: any = await (await klient()).callTool({ name: "get_rent_prices", arguments: { city: "Wrocław" } });
    const url = new URL((fetchMock.mock.calls[0] as any)[0]);
    expect(url.pathname).toBe("/api/public/mcp/nieruchomosci/ceny-najmu");
    expect(url.searchParams.get("miasto")).toBe("Wrocław");
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.medianRent).toBe(3100);
    expect(r.structuredContent.url).toBe("https://cityon.pl/wroclaw/ceny-najmu");
  });

  it("get_rent_prices: miasto z za małą liczbą ofert wraca jako isError z komunikatem backendu", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      error: "Za mało ogłoszeń najmu mieszkań w „Tarnów\", żeby podać medianę czynszu. Cała Polska: mediana 2900 zł.",
    }), { status: 404 })));
    const r: any = await (await klient()).callTool({ name: "get_rent_prices", arguments: { city: "Tarnów" } });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("Cała Polska");
  });

  it("search_businesses woła backend z właściwymi parametrami i oddaje wynik z linkiem", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ results: [{ name: "Roma", url: "https://cityon.pl/miejsce/roma" }] })));
    vi.stubGlobal("fetch", fetchMock);
    const r: any = await (await klient()).callTool({ name: "search_businesses", arguments: { query: "pizzeria", city: "Kraków", limit: 5 } });
    const url = new URL((fetchMock.mock.calls[0] as any)[0]);
    expect(url.pathname).toBe("/api/public/mcp/szukaj");
    expect(url.searchParams.get("q")).toBe("pizzeria");
    expect(url.searchParams.get("miasto")).toBe("Kraków");
    expect(url.searchParams.get("limit")).toBe("5");
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.results[0].url).toContain("cityon.pl");
  });

  it("limit powyżej 20 odrzuca walidacja, zanim zapytanie pójdzie do backendu", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const r: any = await (await klient()).callTool({ name: "search_businesses", arguments: { query: "pizzeria", limit: 500 } });
    expect(r.isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("błąd backendu wraca jako isError z komunikatem, nie jako wyjątek", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Nie ma takiej firmy w cityon.pl." }), { status: 404 })));
    const r: any = await (await klient()).callTool({ name: "get_business", arguments: { id_or_slug: "nie-ma" } });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("Nie ma takiej firmy");
  });

  it("search_properties mapuje filtry na parametry backendu", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ results: [] })));
    vi.stubGlobal("fetch", fetchMock);
    await (await klient()).callTool({ name: "search_properties", arguments: { city: "Kraków", market: "primary", max_price: 700000, min_area_m2: 45 } });
    const url = new URL((fetchMock.mock.calls[0] as any)[0]);
    expect(url.pathname).toBe("/api/public/mcp/nieruchomosci/szukaj");
    expect(url.searchParams.get("rynek")).toBe("primary");
    expect(url.searchParams.get("cenaMax")).toBe("700000");
    expect(url.searchParams.get("metrazMin")).toBe("45");
    expect(url.searchParams.has("metrazMax")).toBe(false);
    // Domyślna sprzedaż i brak promienia nie idą do backendu (zgodność z backendem sprzed 0.2.0).
    expect(url.searchParams.has("transakcja")).toBe(false);
    expect(url.searchParams.has("promienKm")).toBe(false);
    expect(url.searchParams.get("typ")).toBe("apartment");
    // Domyślna kolejność (najświeższe) też nie idzie; od najtańszej tylko na wyraźną prośbę.
    expect(url.searchParams.has("sort")).toBe(false);
  });

  it("search_properties: sort=price idzie do backendu, opis mówi o ostrzeżeniach i ok. 200 tys. ofert", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ results: [] })));
    vi.stubGlobal("fetch", fetchMock);
    const c = await klient();
    await c.callTool({ name: "search_properties", arguments: { city: "Kraków", sort: "price" } });
    expect(new URL((fetchMock.mock.calls[0] as any)[0]).searchParams.get("sort")).toBe("price");
    const opis = (await c.listTools()).tools.find(t => t.name === "search_properties")!.description!;
    expect(opis).toContain("warning");
    expect(opis).toContain("about 200,000");
    expect(opis).not.toContain("sorted cheapest first");
  });

  it("search_properties: działka budowlana pod miastem i lokal na wynajem", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ results: [] })));
    vi.stubGlobal("fetch", fetchMock);
    const c = await klient();
    await c.callTool({ name: "search_properties", arguments: {
      city: "Kraków", property_type: "land", plot_type: "budowlana", radius_km: 20, max_price: 300000 } });
    let url = new URL((fetchMock.mock.calls[0] as any)[0]);
    expect(url.searchParams.get("typ")).toBe("land");
    expect(url.searchParams.get("rodzajDzialki")).toBe("budowlana");
    expect(url.searchParams.get("promienKm")).toBe("20");
    expect(url.searchParams.get("cenaMax")).toBe("300000");
    expect(url.searchParams.has("transakcja")).toBe(false);

    await c.callTool({ name: "search_properties", arguments: {
      city: "Kielce", property_type: "commercial", transaction: "rent", min_price: 2000 } });
    url = new URL((fetchMock.mock.calls[1] as any)[0]);
    expect(url.searchParams.get("typ")).toBe("commercial");
    expect(url.searchParams.get("transakcja")).toBe("rent");
    expect(url.searchParams.get("cenaMin")).toBe("2000");
  });

  it("search_properties odrzuca nieznany rodzaj i promień ponad 50 km bez wołania backendu", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const c = await klient();
    const r1: any = await c.callTool({ name: "search_properties", arguments: { city: "Kraków", property_type: "castle" } });
    const r2: any = await c.callTool({ name: "search_properties", arguments: { city: "Kraków", radius_km: 120 } });
    expect(r1.isError).toBe(true);
    expect(r2.isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("backend sprzed rozszerzenia: zrozumiały komunikat zamiast surowego błędu", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "typ: apartment albo house." }), { status: 400 })));
    const r: any = await (await klient()).callTool({ name: "search_properties", arguments: { city: "Kraków", property_type: "land" } });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("for now search apartments or houses");
  });

  it("wynajem na starym backendzie: nie podaje ofert sprzedaży jako wynajmu", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ results: [{ price: 500000, url: "https://cityon.pl/x" }] }))));
    const r: any = await (await klient()).callTool({ name: "search_properties", arguments: { city: "Kraków", transaction: "rent" } });
    expect(r.isError).toBe(true);
  });

  it("get_property_stats woła statystykę, z miastem i bez", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ listingsTotal: 3100, byType: [] })));
    vi.stubGlobal("fetch", fetchMock);
    const c = await klient();
    const r: any = await c.callTool({ name: "get_property_stats", arguments: {} });
    let url = new URL((fetchMock.mock.calls[0] as any)[0]);
    expect(url.pathname).toBe("/api/public/mcp/nieruchomosci/statystyki");
    expect(url.searchParams.has("miasto")).toBe(false);
    expect(r.structuredContent.listingsTotal).toBe(3100);
    await c.callTool({ name: "get_property_stats", arguments: { city: "Kielce" } });
    url = new URL((fetchMock.mock.calls[1] as any)[0]);
    expect(url.searchParams.get("miasto")).toBe("Kielce");
  });

  it("estimate_apartment_value mapuje parametry na wycenę w backendzie i oddaje link", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      wynik: { cena: { od: 687000, srodek: 754000, do: 854000 } },
      url: "https://cityon.pl/krakow/wycena-mieszkania?metraz=50&pokoje=2&dzielnica=debniki",
    })));
    vi.stubGlobal("fetch", fetchMock);
    const c = await klient();
    const r: any = await c.callTool({ name: "estimate_apartment_value", arguments: {
      city: "Kraków", area_m2: 50, rooms: 2, district: "Dębniki", market: "secondary" } });
    let url = new URL((fetchMock.mock.calls[0] as any)[0]);
    expect(url.pathname).toBe("/api/public/mcp/nieruchomosci/wycena");
    expect(url.searchParams.get("miasto")).toBe("Kraków");
    expect(url.searchParams.get("metraz")).toBe("50");
    expect(url.searchParams.get("pokoje")).toBe("2");
    expect(url.searchParams.get("dzielnica")).toBe("Dębniki");
    expect(url.searchParams.get("rynek")).toBe("secondary");
    expect(url.searchParams.has("pietro")).toBe(false);
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.url).toContain("/wycena-mieszkania");

    // Domyślny rynek „all” nie idzie do backendu.
    await c.callTool({ name: "estimate_apartment_value", arguments: { city: "Kielce", area_m2: 38.5 } });
    url = new URL((fetchMock.mock.calls[1] as any)[0]);
    expect(url.searchParams.has("rynek")).toBe(false);
    expect(url.searchParams.get("metraz")).toBe("38.5");
  });

  it("estimate_apartment_value odrzuca metraż spoza 12 do 250 m2 bez wołania backendu", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const r: any = await (await klient()).callTool({ name: "estimate_apartment_value", arguments: { city: "Kraków", area_m2: 900 } });
    expect(r.isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("pomocnicze", () => {
  it("adres backendu bez pustych parametrów", () => {
    expect(zbudujUrl("https://cityon.pl", "kategorie", { miasto: undefined, limit: 10 }))
      .toBe("https://cityon.pl/api/public/mcp/kategorie?limit=10");
  });

  it("limit w pamięci: 2 na okno, potem odmowa, po oknie znowu", () => {
    let t = 0;
    const l = new LimitPamieciowy(2, 1000, () => t);
    expect([l.sprobuj("ip"), l.sprobuj("ip"), l.sprobuj("ip")]).toEqual([true, true, false]);
    expect(l.sprobuj("inny")).toBe(true);
    t = 1000;
    expect(l.sprobuj("ip")).toBe(true);
  });

  it("Worker: /health, 404 poza /mcp, CORS na OPTIONS", async () => {
    const ctx = { waitUntil() {}, passThroughOnException() {} } as any;
    expect((await handler.fetch(new Request("https://mcp.test/health"), env, ctx)).status).toBe(200);
    expect((await handler.fetch(new Request("https://mcp.test/cos"), env, ctx)).status).toBe(404);
    const o = await handler.fetch(new Request("https://mcp.test/mcp", { method: "OPTIONS" }), env, ctx);
    expect(o.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("Worker: token weryfikacji domeny OpenAI tylko po ustawieniu sekretu", async () => {
    const ctx = { waitUntil() {}, passThroughOnException() {} } as any;
    const adres = "https://mcp.test/.well-known/openai-apps-challenge";
    expect((await handler.fetch(new Request(adres), env, ctx)).status).toBe(404);
    const z = await handler.fetch(new Request(adres), { ...env, OPENAI_APPS_CHALLENGE: " abc123\n" } as any, ctx);
    expect(z.status).toBe(200);
    expect(z.headers.get("content-type")).toContain("text/plain");
    expect(await z.text()).toBe("abc123");
  });

  it("Worker: tools/list przez Streamable HTTP pod /mcp", async () => {
    const ctx = { waitUntil() {}, passThroughOnException() {} } as any;
    const odp = await handler.fetch(new Request("https://mcp.test/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }), env, ctx);
    expect(odp.status).toBe(200);
    const d: any = await odp.json();
    expect(d.result.tools).toHaveLength(15);
  });

  it("adres klienta z X-Real-IP tylko przy zgodnym sekrecie proxy", () => {
    const e = { API_BASE: "x", PROXY_SECRET: "sekret-co-najmniej-16" };
    const zProxy = new Request("https://m/mcp", { headers: { "CF-Connecting-IP": "10.0.0.1", "X-Cityon-Proxy": "sekret-co-najmniej-16", "X-Real-IP": "1.2.3.4" } });
    const podrobka = new Request("https://m/mcp", { headers: { "CF-Connecting-IP": "10.0.0.1", "X-Cityon-Proxy": "zly", "X-Real-IP": "1.2.3.4" } });
    expect(adresKlienta(zProxy, e)).toBe("1.2.3.4");
    expect(adresKlienta(podrobka, e)).toBe("10.0.0.1");
    expect(adresKlienta(zProxy, { API_BASE: "x" })).toBe("10.0.0.1");
  });

  it("adres klienta z X-Real-IP, gdy żądanie przyszło z zaufanego serwera cityon.pl", () => {
    const e = { API_BASE: "x", TRUSTED_PROXY_IPS: "83.168.88.238" };
    const odNas = new Request("https://m/mcp", { headers: { "CF-Connecting-IP": "83.168.88.238", "X-Real-IP": "5.6.7.8" } });
    const obcy = new Request("https://m/mcp", { headers: { "CF-Connecting-IP": "9.9.9.9", "X-Real-IP": "5.6.7.8" } });
    expect(adresKlienta(odNas, e)).toBe("5.6.7.8");
    expect(adresKlienta(obcy, e)).toBe("9.9.9.9");
  });

  it("adres /mcp otwarty w przeglądarce dostaje stronę z instrukcją, nie błąd JSON-RPC", async () => {
    const env = { API_BASE: "x", PUBLIC_MCP_URL: "https://cityon.pl/mcp" } as any;
    const ctx = { waitUntil() {}, passThroughOnException() {} } as any;
    const odp = await handler.fetch(new Request("https://m.test/mcp", { headers: { Accept: "text/html,application/xhtml+xml" } }), env, ctx);
    expect(odp.headers.get("content-type")).toContain("text/html");
    expect(await odp.text()).toContain("https://cityon.pl/mcp");
  });
});
