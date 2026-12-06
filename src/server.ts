import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import type { Env } from "./api.js";
import { INSTRUKCJE, zarejestrujNarzedzia } from "./tools.js";
import { LimitPamieciowy } from "./limit.js";

export const WERSJA = "0.4.0";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

/** Zapas, gdy binding LIMITER nie jest skonfigurowany (np. lokalnie): limit w pamięci izolatu. */
const zapasowyLimit = new LimitPamieciowy(60, 60_000);

function zCors(odp: Response): Response {
  const n = new Response(odp.body, odp);
  for (const [k, v] of Object.entries(CORS)) n.headers.set(k, v);
  return n;
}

function json(dane: unknown, status = 200, naglowki: Record<string, string> = {}): Response {
  return zCors(new Response(JSON.stringify(dane, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...naglowki },
  }));
}

/**
 * Adres klienta do limitu. Gdy ruch idzie przez nasz nginx (mcp.cityon.pl → workers.dev), Cloudflare widzi
 * adres NASZEGO serwera, więc limit objąłby wszystkich naraz. Nginx dokłada wtedy X-Cityon-Proxy z sekretem
 * (PROXY_SECRET, `wrangler secret put`) i X-Real-IP z adresem klienta. Bez zgodnego sekretu X-Real-IP
 * ignorujemy, bo każdy mógłby go podać i obejść limit.
 */
export function adresKlienta(request: Request, env: Env): string {
  const cf = request.headers.get("CF-Connecting-IP") ?? "lokalny";
  const sekret = env.PROXY_SECRET;
  const zaufane = (env.TRUSTED_PROXY_IPS ?? "").split(",").map(s => s.trim()).filter(Boolean);
  const odNas = zaufane.includes(cf)
    || (!!sekret && sekret.length >= 16 && request.headers.get("X-Cityon-Proxy") === sekret);
  if (odNas) {
    const prawdziwy = request.headers.get("X-Real-IP")?.trim();
    if (prawdziwy && /^[0-9a-fA-F:.]{3,45}$/.test(prawdziwy)) return prawdziwy;
  }
  return cf;
}

/**
 * Klucz limitu zapytań (audyt 06.12.2026, M-01). Klient IPv6 ma zwykle całą podsieć /64, więc licząc po
 * pełnym adresie dostawał praktycznie nieograniczony limit (każde zapytanie z innego adresu). Dla IPv6
 * liczymy więc po prefiksie /64, dla IPv4 (także zapisanego jako ::ffff:a.b.c.d) po pełnym adresie.
 */
export function kluczLimitu(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (v4) return v4[1]!;
  if (!ip.includes(":")) return ip;
  const grupy = (cz: string) => cz ? cz.split(":").flatMap(g => g.includes(".") ? ["0", "0"] : [g]) : [];
  const [glowa = "", ogon] = ip.toLowerCase().split("::", 2);
  const g = grupy(glowa);
  const pelny = ogon === undefined ? g : [...g, ...Array(Math.max(0, 8 - g.length - grupy(ogon).length)).fill("0"), ...grupy(ogon)];
  if (pelny.length < 4 || pelny.slice(0, 4).some(h => !/^[0-9a-f]{1,4}$/.test(h))) return ip;
  return pelny.slice(0, 4).map(h => parseInt(h, 16).toString(16)).join(":") + "::/64";
}

/**
 * Największe ciało żądania /mcp (M-01). Pośrednik cityon.pl/mcp tnie na 256 KB, ale adres *.workers.dev
 * jest publiczny i omija pośrednika. Prawdziwe wywołania narzędzi mają po kilkaset bajtów.
 */
export const MAKS_CIALA = 64 * 1024;

async function cialoZLimitem(request: Request, maks: number): Promise<string | null> {
  const deklarowane = Number(request.headers.get("content-length"));
  if (Number.isFinite(deklarowane) && deklarowane > maks) return null;
  if (!request.body) return "";
  const czytnik = request.body.getReader();
  const czesci: Uint8Array[] = [];
  let razem = 0;
  for (;;) {
    const { done, value } = await czytnik.read();
    if (done) break;
    razem += value.byteLength;
    if (razem > maks) {
      await czytnik.cancel().catch(() => undefined);
      return null;
    }
    czesci.push(value);
  }
  const calosc = new Uint8Array(razem);
  let poz = 0;
  for (const c of czesci) { calosc.set(c, poz); poz += c.byteLength; }
  return new TextDecoder().decode(calosc);
}

/**
 * Klucze, które w argumentach narzędzia dawały błąd JSON-RPC -32603 z tekstem wyjątku JS zamiast zwykłej
 * walidacji (audyt 06.12.2026, FZ-17; źródło w SDK/zod). Żadne narzędzie ich nie przyjmuje, więc je wycinamy.
 */
const ZAKAZANE_KLUCZE = new Set(["__proto__", "constructor", "prototype"]);

function bezZakazanychKluczy(wiadomosc: unknown): unknown {
  if (Array.isArray(wiadomosc)) return wiadomosc.map(bezZakazanychKluczy);
  const params = (wiadomosc as any)?.params;
  const args = params?.arguments;
  if (args && typeof args === "object" && !Array.isArray(args)) {
    params.arguments = Object.fromEntries(Object.entries(args).filter(([k]) => !ZAKAZANE_KLUCZE.has(k)));
  }
  return wiadomosc;
}

/** Żądanie POST /mcp po sprawdzeniu rozmiaru i oczyszczeniu argumentów; `null` = za duże (413). */
async function przygotujZadanie(request: Request): Promise<Request | null> {
  if (request.method !== "POST") return request;
  const tekst = await cialoZLimitem(request, MAKS_CIALA);
  if (tekst === null) return null;
  let cialo = tekst;
  try {
    cialo = JSON.stringify(bezZakazanychKluczy(JSON.parse(tekst)));
  } catch { /* niepoprawny JSON: SDK odpowie błędem parsowania JSON-RPC */ }
  const naglowki = new Headers(request.headers);
  naglowki.delete("content-length");
  return new Request(request.url, { method: "POST", headers: naglowki, body: cialo });
}

async function przepusc(request: Request, env: Env): Promise<boolean> {
  const ip = kluczLimitu(adresKlienta(request, env));
  if (env.LIMITER) {
    const { success } = await env.LIMITER.limit({ key: ip });
    return success;
  }
  return zapasowyLimit.sprobuj(ip);
}

/**
 * Serwer bez sesji: każde żądanie dostaje świeży McpServer i transport. Na Workers nie ma
 * wspólnej pamięci między izolatami, a narzędzia są czystym odczytem, więc sesja nic nie daje.
 */
export async function obsluzMcp(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const server = new McpServer(
    { name: "cityon", title: "cityon.pl: Poland real estate and local businesses", version: WERSJA, websiteUrl: "https://cityon.pl" },
    { instructions: INSTRUKCJE, jsonSchemaValidator: new CfWorkerJsonSchemaValidator() },
  );
  zarejestrujNarzedzia(server, env, ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}

/**
 * Adres /mcp otwarty w przeglądarce (12.11.2026). Klient MCP zawsze wysyła `Accept` z
 * `text/event-stream` albo `application/json`; przeglądarka prosi o `text/html` i dostawała surowy
 * błąd JSON-RPC „Not Acceptable”. Pokazujemy jej krótką instrukcję, klientom MCP nic się nie zmienia.
 */
export function otwartyWPrzegladarce(request: Request): boolean {
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("text/html") && !accept.includes("text/event-stream");
}

export function stronaDlaLudzi(adres: string): string {
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Serwer MCP cityon.pl</title><meta name="robots" content="noindex">
<style>body{font:16px/1.55 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;color:#0f172a;background:#fff}
code{background:#f1f5f9;padding:2px 6px;border-radius:6px;word-break:break-all}h1{font-size:1.5rem}li{margin:.4rem 0}a{color:#2563eb}</style></head><body>
<h1>Serwer MCP cityon.pl</h1>
<p>Ten adres jest dla asystentów AI, nie dla przeglądarki. Daje im dostęp do firm, godzin otwarcia, ok. 70 tys. ofert
nieruchomości (mieszkania, domy, działki, lokale, na sprzedaż i wynajem) i cen mieszkań z <a href="https://cityon.pl">cityon.pl</a>.
Tylko odczyt, bez logowania.</p>
<p>Adres serwera: <code>${adres}</code></p>
<ul>
<li><b>Claude</b>: Ustawienia, Connectors, Add custom connector, wklej adres.</li>
<li><b>ChatGPT</b>: Ustawienia, Apps &amp; Connectors, tryb deweloperski, Create, wklej adres, bez uwierzytelniania.</li>
<li><b>Claude Code</b>: <code>claude mcp add --transport http cityon ${adres}</code></li>
<li><b>Inne klienty</b>: serwer typu HTTP (Streamable HTTP) z tym adresem.</li>
</ul>
</body></html>`;
}

/** Cały routing Workera: /, /health, /mcp. */
export const handler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return zCors(new Response(null, { status: 204 }));

    if (url.pathname === "/" || url.pathname === "") {
      return json({
        name: "cityon.pl MCP server",
        description: "Real estate in Poland: about 70,000 property listings (for sale and rent, "
          + "updated daily) plus local businesses, for AI assistants. Firmy i ok. 70 tys. ofert nieruchomości z cityon.pl dla asystentów AI.",
        mcp: env.PUBLIC_MCP_URL || `${url.origin}/mcp`,
        transport: "streamable-http",
        version: WERSJA,
        website: "https://cityon.pl",
        privacy: "https://cityon.pl/polityka-prywatnosci-mcp",
      });
    }
    if (url.pathname === "/health") return json({ ok: true, version: WERSJA });

    if (url.pathname === "/mcp" && request.method === "GET" && otwartyWPrzegladarce(request)) {
      return new Response(stronaDlaLudzi(env.PUBLIC_MCP_URL || `${url.origin}/mcp`), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" },
      });
    }
    if (url.pathname === "/mcp") {
      if (!(await przepusc(request, env))) {
        return json({ error: "Too many requests, try again in a minute. Zbyt wiele zapytań, spróbuj za minutę." },
          429, { "Retry-After": "60" });
      }
      try {
        const zadanie = await przygotujZadanie(request);
        if (!zadanie) return json({ error: "Request too large. Za duże zapytanie." }, 413);
        return zCors(await obsluzMcp(zadanie, env, ctx));
      } catch (e) {
        console.error("mcp", e);
        return json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null }, 500);
      }
    }
    return json({ error: "Not found. Serwer MCP jest pod /mcp." }, 404);
  },
};
