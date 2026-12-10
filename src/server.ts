import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import type { Env } from "./api.js";
import { INSTRUKCJE, zarejestrujNarzedzia } from "./tools.js";
import { LimitPamieciowy } from "./limit.js";

export const WERSJA = "0.6.0";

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

async function przepusc(request: Request, env: Env): Promise<boolean> {
  const ip = adresKlienta(request, env);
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
<p>Ten adres jest dla asystentów AI, nie dla przeglądarki. Daje im dostęp do firm, godzin otwarcia, ok. 150 tys. ofert
nieruchomości (mieszkania, domy, działki, lokale, na sprzedaż i wynajem), cen mieszkań i wyceny mieszkania z <a href="https://cityon.pl">cityon.pl</a>.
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

/** Cały routing Workera: /, /health, /.well-known/openai-apps-challenge, /mcp. */
export const handler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return zCors(new Response(null, { status: 204 }));

    if (url.pathname === "/" || url.pathname === "") {
      return json({
        name: "cityon.pl MCP server",
        description: "Real estate in Poland: about 150,000 property listings (for sale and rent, "
          + "updated daily), apartment valuation and local businesses, for AI assistants. "
          + "Firmy, ok. 150 tys. ofert nieruchomości i wycena mieszkania z cityon.pl dla asystentów AI.",
        mcp: env.PUBLIC_MCP_URL || `${url.origin}/mcp`,
        transport: "streamable-http",
        version: WERSJA,
        website: "https://cityon.pl",
        privacy: "https://cityon.pl/polityka-prywatnosci-mcp",
      });
    }
    if (url.pathname === "/health") return json({ ok: true, version: WERSJA });

    // Weryfikacja domeny przy zgłoszeniu do katalogu wtyczek ChatGPT (10.12.2026): OpenAI pobiera
    // sam token jako czysty tekst. cityon.pl/.well-known/openai-apps-challenge przekazuje tu
    // żądanie (trasa Nitro we froncie), a token ustawia się bez wdrażania frontu:
    // `npx wrangler secret put OPENAI_APPS_CHALLENGE`.
    if (url.pathname === "/.well-known/openai-apps-challenge") {
      const token = (env.OPENAI_APPS_CHALLENGE || "").trim();
      if (!token) return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
      return new Response(token, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    }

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
        return zCors(await obsluzMcp(request, env, ctx));
      } catch (e) {
        console.error("mcp", e);
        return json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null }, 500);
      }
    }
    return json({ error: "Not found. Serwer MCP jest pod /mcp." }, 404);
  },
};
