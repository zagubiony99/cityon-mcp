/**
 * Prosty limit „ile zapytań na okno czasu” per klucz (IP), w pamięci jednego izolatu Workera.
 * Tylko zapas na wypadek braku bindingu LIMITER (lokalnie, w testach) — na produkcji limit trzyma
 * Cloudflare Rate Limiting, wspólny dla wszystkich izolatów w lokalizacji.
 */
export class LimitPamieciowy {
  private okna = new Map<string, { od: number; ile: number }>();

  constructor(private readonly ile: number, private readonly oknoMs: number, private readonly teraz = () => Date.now()) {}

  sprobuj(klucz: string): boolean {
    const t = this.teraz();
    const o = this.okna.get(klucz);
    if (!o || t - o.od >= this.oknoMs) {
      this.okna.set(klucz, { od: t, ile: 1 });
      if (this.okna.size > 10_000) this.sprzataj(t);
      return true;
    }
    if (o.ile >= this.ile) return false;
    o.ile++;
    return true;
  }

  private sprzataj(t: number): void {
    for (const [k, o] of this.okna) if (t - o.od >= this.oknoMs) this.okna.delete(k);
  }
}
