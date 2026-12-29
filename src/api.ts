/**
 * Klient publicznego API cityon.pl (/api/public/mcp/*). Tylko GET, tylko odczyt.
 *
 * Odpowiedzi trzymamy w pamięci podręcznej Cloudflare (Cache API, darmowa) przez 5 minut:
 * to samo pytanie od wielu asystentów trafia do backendu raz, a nie za każdym razem.
 */

export interface Env {
  /** Adres backendu, np. https://cityon.pl. Ustawiany w wrangler.jsonc (vars) albo .dev.vars. */
  API_BASE: string;
  /** Opcjonalny limit zapytań na IP (binding Cloudflare Rate Limiting, darmowy). */
  LIMITER?: { limit(opts: { key: string }): Promise<{ success: boolean }> };
  /** Sekret wspólny z nginx na mcp.cityon.pl (wrangler secret). Patrz adresKlienta w server.ts. */
  PROXY_SECRET?: string;
  /** Token weryfikacji domeny z panelu wtyczek OpenAI (wrangler secret, 10.12.2026). */
  OPENAI_APPS_CHALLENGE?: string;
  /**
   * Adresy IP naszych serwerów, oddzielone przecinkami (12.11.2026). Żądanie z takiego adresu to
   * pośrednik `cityon.pl/mcp` (trasa Nitro we froncie), więc limit liczymy po `X-Real-IP` klienta,
   * a nie po wspólnym adresie serwera. Tego nagłówka nie podrobi nikt spoza tych maszyn.
   */
  TRUSTED_PROXY_IPS?: string;
  /** Publiczny adres serwera pokazywany ludziom i w opisie, np. https://cityon.pl/mcp. */
  PUBLIC_MCP_URL?: string;
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

const CACHE_SEKUND = 300;
const LIMIT_CZASU_MS = 8000;
const USER_AGENT = "cityon-mcp/0.7 (+https://cityon.pl/mcp)";

export type Parametry = Record<string, string | number | boolean | undefined | null>;

export function zbudujUrl(base: string, sciezka: string, parametry: Parametry = {}): string {
  const u = new URL("/api/public/mcp/" + sciezka.replace(/^\/+/, ""), base);
  for (const [k, v] of Object.entries(parametry)) {
    if (v === undefined || v === null || v === "") continue;
    u.searchParams.set(k, String(v));
  }
  return u.toString();
}

export async function pobierz(env: Env, sciezka: string, parametry: Parametry = {}, ctx?: ExecutionContext,
  limitCzasuMs: number = LIMIT_CZASU_MS): Promise<any> {
  const url = zbudujUrl(env.API_BASE, sciezka, parametry);
  const cache = typeof caches !== "undefined" ? (caches as any).default as Cache | undefined : undefined;
  const klucz = new Request(url, { method: "GET" });

  if (cache) {
    const trafienie = await cache.match(klucz);
    if (trafienie) return trafienie.json();
  }

  const kontroler = new AbortController();
  const zegar = setTimeout(() => kontroler.abort(), limitCzasuMs);
  let odp: Response;
  try {
    odp = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: kontroler.signal,
    });
  } catch (e) {
    throw new ApiError(503, "cityon.pl is not responding right now. Serwis cityon.pl chwilowo nie odpowiada.");
  } finally {
    clearTimeout(zegar);
  }

  const tekst = await odp.text();
  let dane: any;
  try {
    dane = tekst ? JSON.parse(tekst) : {};
  } catch {
    throw new ApiError(502, "Unexpected response from cityon.pl. Nieoczekiwana odpowiedź z cityon.pl.");
  }
  if (!odp.ok) {
    const komunikat = typeof dane?.error === "string" ? dane.error : `HTTP ${odp.status}`;
    throw new ApiError(odp.status, komunikat);
  }

  // Backend mówi no-store, gdy odpowiedź jest niepełna (rejestr planów milczy): następne pytanie ma dostać nową.
  if (cache && !odp.headers.get("Cache-Control")?.includes("no-store")) {
    const doZapisu = new Response(JSON.stringify(dane), {
      headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${CACHE_SEKUND}` },
    });
    const zapis = cache.put(klucz, doZapisu);
    if (ctx) ctx.waitUntil(zapis); else await zapis;
  }
  return dane;
}
