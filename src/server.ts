import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import type { Env } from "./api.js";
import { INSTRUKCJE, zarejestrujNarzedzia } from "./tools.js";
import { LimitPamieciowy } from "./limit.js";

export const WERSJA = "0.1.0";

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
  if (sekret && sekret.length >= 16 && request.headers.get("X-Cityon-Proxy") === sekret) {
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
    { name: "cityon", title: "cityon.pl", version: WERSJA, websiteUrl: "https://cityon.pl" },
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

/** Cały routing Workera: /, /health, /mcp. */
export const handler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return zCors(new Response(null, { status: 204 }));

    if (url.pathname === "/" || url.pathname === "") {
      return json({
        name: "cityon.pl MCP server",
        description: "Polish local businesses and real estate for AI assistants. Firmy i nieruchomości z cityon.pl dla asystentów AI.",
        mcp: `${url.origin}/mcp`,
        transport: "streamable-http",
        version: WERSJA,
        website: "https://cityon.pl",
        privacy: "https://cityon.pl/polityka-prywatnosci-mcp",
      });
    }
    if (url.pathname === "/health") return json({ ok: true, version: WERSJA });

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
