// @vitest-environment node
// tests/live.test.ts
// End-to-end check against a real site through the local Worker. Skipped unless
// LIVE is set: run `npm run preview`, then `LIVE=http://127.0.0.1:8787 LIVE_URL=https://... npx vitest run tests/live.test.ts`.
import { describe, expect, it } from "vitest";
import { checkLocale } from "@/lib/checks";
import { parsePage } from "@/lib/parse";
import { Window } from "happy-dom";

// Node's own fetch (happy-dom's fetch enforces CORS), with happy-dom's DOMParser for parsing.
(globalThis as unknown as { DOMParser: unknown }).DOMParser = new Window().DOMParser;

const base = process.env.LIVE;
const pageUrl = process.env.LIVE_URL ?? "";

async function get(url: string, lang?: string) {
  const q = new URLSearchParams({ url });
  if (lang) q.set("lang", lang);
  const res = await fetch(`${base}/api/page?${q}`, { headers: { "X-Requested-With": "localization-checker" } });
  const body = (await res.json()) as { html: string; url: string; requestedUrl: string; status: number };
  return parsePage(body.html, body.url, body.requestedUrl, body.status);
}

describe.skipIf(!base || !pageUrl)("live site", () => {
  it("checks every alternate", async () => {
    const source = await get(pageUrl);
    expect(source.alternates.length).toBeGreaterThan(0);
    for (const alt of source.alternates.filter((a) => a.href !== source.url)) {
      const page = await get(alt.href, alt.hreflang);
      const issues = checkLocale(source, page, alt.hreflang, source.alternates, { keepTerms: [] });
      console.log(`\n== ${alt.hreflang} ${alt.href}: ${issues.length} issues`);
      for (const i of issues.slice(0, 12)) console.log(`  ${i.severity} ${i.check}: ${i.message} ${i.detail ? "| " + i.detail.slice(0, 90) : ""}`);
    }
  }, 120_000);
});
