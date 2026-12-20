// src/lib/share.ts
// A check's settings as a link, so a bookmark or an email button opens the
// same check and runs it again.

export interface CheckLink {
  /** The source page. */
  url: string;
  /** Language codes to check. Empty means every language the page lists. */
  langs: string[];
  keepTerms: string[];
  checkLinks: boolean;
  lighthouse: boolean;
  /** Language versions added by hand: one "hreflang url" pair per line. */
  manual: string;
}

/** The query string for a check, with only the settings that are on. */
export function toQuery(c: Partial<CheckLink> & { url: string }): string {
  const p = new URLSearchParams({ url: c.url });
  if (c.langs?.length) p.set("langs", c.langs.join(","));
  if (c.keepTerms?.length) p.set("keep", c.keepTerms.join(","));
  if (c.checkLinks) p.set("links", "1");
  if (c.lighthouse) p.set("lighthouse", "1");
  if (c.manual?.trim()) p.set("add", c.manual.trim());
  return `?${p}`;
}

/** Reads a check from a query string, or null when it has no page address. */
export function fromQuery(search: string): CheckLink | null {
  const p = new URLSearchParams(search);
  const url = p.get("url")?.trim();
  if (!url) return null;
  const list = (key: string) => (p.get(key) ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  return {
    url,
    langs: list("langs"),
    keepTerms: list("keep"),
    checkLinks: p.get("links") === "1",
    lighthouse: p.get("lighthouse") === "1",
    manual: p.get("add") ?? "",
  };
}
