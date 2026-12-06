import { describe, expect, it, vi, afterEach } from "vitest";
import { handler, kluczLimitu } from "../src/server.js";

const env = { API_BASE: "https://api.test" };
const ctx = { waitUntil() {}, passThroughOnException() {} } as any;

function wywolanie(name: string, args: unknown, extra: RequestInit = {}) {
  return handler.fetch(new Request("https://mcp.test/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    ...extra,
  }), env, ctx);
}

afterEach(() => vi.unstubAllGlobals());

describe("audyt 06.12.2026: odporność Workera MCP", () => {
  it("FZ-08: id_or_slug z samych kropek i spacji nie idzie do backendu", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const id of [" ..", "   ", "...", " . . "]) {
      const d: any = await (await wywolanie("get_business", { id_or_slug: id })).json();
      expect(d.result?.isError).toBe(true);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("FZ-08: spacje wokół sluga są obcinane przed walidacją", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ name: "Roma" })));
    vi.stubGlobal("fetch", fetchMock);
    const d: any = await (await wywolanie("get_business", { id_or_slug: "  roma-krakow  " })).json();
    expect(d.result.isError).toBeFalsy();
    expect(new URL((fetchMock.mock.calls[0] as any)[0]).pathname).toBe("/api/public/mcp/firma/roma-krakow");
  });

  it("FZ-17: argument constructor/__proto__ nie daje błędu protokołu z tekstem wyjątku JS", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ results: [] }))));
    const body = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_businesses",'
      + '"arguments":{"query":"abc","constructor":null,"__proto__":{"x":1}}}}';
    const odp = await handler.fetch(new Request("https://mcp.test/mcp", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body,
    }), env, ctx);
    const d: any = await odp.json();
    expect(d.error).toBeUndefined();
    expect(d.result.isError).toBeFalsy();
  });

  it("FZ-18: backend zwracający null, tablicę albo liczbę daje isError, nie błąd protokołu", async () => {
    for (const zla of ["null", "[]", "42", "\"tekst\""]) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(zla)));
      for (const [name, args] of [["search_businesses", { query: "abc" }], ["get_business", { id_or_slug: "roma" }]] as const) {
        const d: any = await (await wywolanie(name, args)).json();
        expect(d.error).toBeUndefined();
        expect(d.result.isError).toBe(true);
      }
    }
  });

  it("M-01: żądanie większe niż 64 KB dostaje 413 bez parsowania", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const duzy = await wywolanie("search_businesses", { query: "x".repeat(70_000) });
    expect(duzy.status).toBe(413);
    // także bez nagłówka content-length (strumień)
    const strumien = new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode("{\"a\":\"" + "x".repeat(70_000) + "\"}")); c.close(); },
    });
    const odp = await handler.fetch(new Request("https://mcp.test/mcp", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: strumien, duplex: "half",
    } as any), env, ctx);
    expect(odp.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("M-01: klucz limitu dla IPv6 to prefiks /64, dla IPv4 pełny adres", () => {
    expect(kluczLimitu("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(kluczLimitu("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::/64");
    expect(kluczLimitu("2001:DB8:0001:0002::")).toBe("2001:db8:1:2::/64");
    expect(kluczLimitu("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(kluczLimitu("::1")).toBe("0:0:0:0::/64");
    expect(kluczLimitu("::ffff:1.2.3.4")).toBe("1.2.3.4");
    expect(kluczLimitu("1.2.3.4")).toBe("1.2.3.4");
    expect(kluczLimitu("lokalny")).toBe("lokalny");
  });
});
