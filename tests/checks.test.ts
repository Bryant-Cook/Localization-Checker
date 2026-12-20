// tests/checks.test.ts
import { describe, expect, it } from "vitest";
import { checkLocale, checkSource, isSystemPath, lighthouseIssues, localeToken, pageQuality, sameUrl } from "@/lib/checks";
import { readLighthouse } from "@/lib/lighthouse";
import { normalizeUrl, withWww } from "@/lib/api";
import { guessLanguage } from "@/lib/detect";
import { decimalSeparator, expectedCurrency, parseTag } from "@/lib/locales";
import { parsePage } from "@/lib/parse";
import { buildReport, toCsv, toMarkdown } from "@/lib/report";

const ALTERNATES = `
  <link rel="alternate" hreflang="en-us" href="https://shop.example/">
  <link rel="alternate" hreflang="fr-fr" href="https://shop.example/fr-fr/">
  <link rel="alternate" hreflang="de-de" href="https://shop.example/de-de/">
  <link rel="alternate" hreflang="x-default" href="https://shop.example/">`;

const SOURCE = `<!doctype html><html lang="en-US"><head>
  <title>Denim jeans for every day | Shop</title>
  <meta name="description" content="Shop our new denim jeans and jackets.">
  <link rel="canonical" href="https://shop.example/">${ALTERNATES}
</head><body>
  <h1>Denim that lasts for years</h1>
  <p>Free shipping on all orders over fifty dollars, every day of the year.</p>
  <p>Our jeans are made with the strongest cotton in the world.</p>
  <span class="price">$59.95</span>
  <img src="/hero.jpg" alt="A pair of blue jeans on a wooden table">
  <img src="/logo.png">
  <a href="/men/">Men</a>
</body></html>`;

// French page with planted mistakes: one English paragraph copied from the source,
// a price in dollars, a link to the US site, a canonical that points to the US page,
// a lang attribute that says English, and copied alt text.
const FRENCH = `<!doctype html><html lang="en"><head>
  <title>Des jeans pour tous les jours | Shop</title>
  <meta name="description" content="Découvrez nos nouveaux jeans et vestes en denim.">
  <link rel="canonical" href="https://shop.example/">${ALTERNATES}
</head><body>
  <h1>Un denim qui dure des années</h1>
  <p>Free shipping on all orders over fifty dollars, every day of the year.</p>
  <p>Nos jeans sont faits avec le coton le plus solide du monde.</p>
  <p>Shop the new collection and find the jeans that fit you best.</p>
  <span class="price">$59.95</span>
  <img src="/hero.jpg" alt="A pair of blue jeans on a wooden table">
  <a href="/fr-fr/femmes/">Femmes</a>
  <a href="/men/">Hommes</a>
  <a href="/on/demandware.store/Sites-shop/Cart-Show">Panier</a>
  <a href="https://shop.example/de-de/">Deutsch</a>
</body></html>`;

// German page that is correct except for a decimal point and no return link.
const GERMAN = `<!doctype html><html lang="de-DE"><head>
  <title>Jeans für jeden Tag | Shop</title>
  <meta name="description" content="Entdecke unsere neuen Jeans und Jacken.">
  <link rel="canonical" href="https://shop.example/de-de/">
  <link rel="alternate" hreflang="de-de" href="https://shop.example/de-de/">
</head><body>
  <h1>Denim, der jahrelang hält</h1>
  <p>Kostenloser Versand für alle Bestellungen über fünfzig Euro.</p>
  <span class="price">59.95 €</span>
  <a href="/de-de/herren/">Herren</a>
</body></html>`;

const source = parsePage(SOURCE, "https://shop.example/", "https://shop.example/", 200);
const french = parsePage(FRENCH, "https://shop.example/fr-fr/", "https://shop.example/fr-fr/", 200);
const german = parsePage(GERMAN, "https://shop.example/de-de/", "https://shop.example/de-de/", 200);
const options = { keepTerms: ["Shop"] };

function checksFor(issues: { check: string }[]): string[] {
  return issues.map((i) => i.check);
}

describe("parsePage", () => {
  it("reads lang, alternates, canonical, prices, images, and same-site links", () => {
    expect(source.lang).toBe("en-US");
    expect(source.alternates).toHaveLength(4);
    expect(source.canonical).toBe("https://shop.example/");
    expect(source.prices.map((p) => p.text)).toEqual(["$59.95"]);
    expect(source.images.find((i) => i.src.endsWith("/logo.png"))?.alt).toBeNull();
    expect(source.links).toContain("https://shop.example/men/");
  });

  it("reads JSON-LD price currencies", () => {
    const page = parsePage(
      `<html><head><script type="application/ld+json">{"@type":"Product","offers":{"price":"59.95","priceCurrency":"usd"}}</script></head><body></body></html>`,
      "https://shop.example/fr-fr/p/1", "https://shop.example/fr-fr/p/1", 200,
    );
    expect(page.priceCurrencies).toEqual(["USD"]);
  });
});

describe("locale helpers", () => {
  it("parses tags and expected currencies", () => {
    expect(parseTag("fr_FR")).toMatchObject({ language: "fr", region: "FR" });
    expect(parseTag("x-default").isDefault).toBe(true);
    expect(expectedCurrency("fr-fr")).toBe("EUR");
    expect(expectedCurrency("en-gb")).toBe("GBP");
    expect(expectedCurrency("en")).toBeNull();
    expect(decimalSeparator("de-DE")).toBe(",");
  });

  it("finds locale tokens and system paths", () => {
    expect(localeToken("https://shop.example/en-ca/home")).toBe("en-ca");
    expect(localeToken("https://shop.example/men/")).toBe("");
    expect(isSystemPath("https://shop.example/on/demandware.store/Cart-Show")).toBe(true);
    expect(isSystemPath("https://shop.example/men/")).toBe(false);
    expect(sameUrl("https://WWW.shop.example/fr-fr", "https://shop.example/fr-fr/#top")).toBe(true);
  });

  it("guesses the language of a sentence, and declines short text", () => {
    expect(guessLanguage("Free shipping on all orders over fifty dollars, every day of the year.")).toBe("en");
    expect(guessLanguage("Nos jeans sont faits avec le coton le plus solide du monde.")).toBe("fr");
    expect(guessLanguage("Kostenloser Versand für alle Bestellungen über fünfzig Euro und mehr.")).toBe("de");
    expect(guessLanguage("Denim jeans")).toBeNull();
  });
});

describe("checkSource", () => {
  it("passes a source with x-default and a self link, and flags the image with no alt", () => {
    expect(checksFor(checkSource(source))).toEqual(["alt-missing", "image-size"]);
  });
});

describe("checkLocale", () => {
  const issues = checkLocale(source, french, "fr-fr", source.alternates, options);
  const found = checksFor(issues);

  it("finds every planted mistake on the French page", () => {
    expect(found).toContain("html-lang");
    expect(found).toContain("canonical");
    expect(found).toContain("untranslated-text");
    expect(found).toContain("wrong-language");
    expect(found).toContain("alt-untranslated");
    expect(found).toContain("currency");
    expect(found).toContain("cross-locale-link");
  });

  it("calls the canonical an error because it points at another version", () => {
    expect(issues.find((i) => i.check === "canonical")?.severity).toBe("error");
  });

  it("ignores the language switcher and platform paths when it looks for cross-locale links", () => {
    const cross = issues.filter((i) => i.check === "cross-locale-link").map((i) => i.detail);
    expect(cross).toEqual(["https://shop.example/men/"]);
  });

  it("does not report the translated title or description", () => {
    expect(found).not.toContain("untranslated-meta");
  });

  it("finds the German page's missing return link, its hreflang set, and its decimal point", () => {
    const de = checksFor(checkLocale(source, german, "de-de", source.alternates, options));
    expect(de).toContain("hreflang-return");
    expect(de).toContain("hreflang-set");
    expect(de).toContain("number-format");
    expect(de).not.toContain("currency");
    expect(de).not.toContain("html-lang");
    expect(de).not.toContain("untranslated-text");
  });

  it("reports a redirect to another locale as an error", () => {
    const moved = { ...german, requestedUrl: "https://shop.example/de-de/", url: "https://shop.example/fr-fr/" };
    const redirect = checkLocale(source, moved, "de-de", source.alternates, options).find((i) => i.check === "redirect");
    expect(redirect?.severity).toBe("error");
  });
});

describe("report", () => {
  const report = buildReport(source, [
    { hreflang: "fr-fr", url: "https://shop.example/fr-fr/", facts: french },
    { hreflang: "de-de", url: "https://shop.example/de-de/", facts: null, error: "Blocked by a bot challenge (HTTP 403)." },
  ], options);

  it("turns a page that failed to load into an error", () => {
    expect(report.locales[1].issues[0]).toMatchObject({ check: "reachable", severity: "error" });
  });

  it("exports CSV with quoted cells", () => {
    const csv = toCsv(report);
    expect(csv.split("\n")[0]).toBe("Locale,URL,Severity,Check,Message,Detail");
    expect(csv).toContain("fr-fr,https://shop.example/fr-fr/,error");
  });

  it("exports Markdown for a ticket", () => {
    const md = toMarkdown(report, report.locales[0]);
    expect(md).toContain("## Localization issues: French (France) (fr-fr)");
    expect(md).toContain("### Currency");
  });
});

describe("brokenLinkIssues", () => {
  it("reports 404s as errors and bot blocks as one notice", async () => {
    const { brokenLinkIssues } = await import("@/lib/checks");
    const issues = brokenLinkIssues({ "https://a.example/x": 404, "https://a.example/y": 403, "https://a.example/z": 200, "https://a.example/w": 429 });
    expect(issues.map((i) => i.severity)).toEqual(["error", "notice"]);
    expect(issues[1].message).toContain("2 links");
  });
});

describe("false alarms", () => {
  it("ignores the currency of free offers", () => {
    const page = parsePage(
      `<html><head><script type="application/ld+json">{"@type":"SoftwareApplication","offers":{"price":"0","priceCurrency":"USD"}}</script></head><body></body></html>`,
      "https://shop.example/en-gb/", "https://shop.example/en-gb/", 200,
    );
    expect(page.priceCurrencies).toEqual([]);
  });

  it("treats an x-default redirect as a notice", () => {
    const moved = { ...german, requestedUrl: "https://shop.example/", url: "https://shop.example/fr-fr/" };
    const redirect = checkLocale(source, moved, "x-default", source.alternates, options).find((i) => i.check === "redirect");
    expect(redirect?.severity).toBe("notice");
  });
});

describe("accessibility and performance", () => {
  const page = (body: string, head = "") =>
    parsePage(`<html lang="en"><head>${head}</head><body>${body}</body></html>`, "https://shop.example/", "https://shop.example/", 200);

  it("flags links, buttons, and fields with no name, but not named ones", () => {
    const facts = page(
      `<h1>Shop</h1><a href="/cart"><svg></svg></a><a href="/home">Home</a><a href="/x" aria-label="Close"></a>
       <button></button><button><img src="/i.png" alt="Search"></button>
       <input type="email"><label>Name <input type="text"></label><input type="search" placeholder="Search">`,
    );
    expect(facts.a11y.unnamedLinks).toHaveLength(1);
    expect(facts.a11y.unnamedButtons).toHaveLength(1);
    expect(facts.a11y.unlabeledFields).toHaveLength(1);
    expect(pageQuality(facts).filter((i) => i.check === "a11y-names")).toHaveLength(3);
  });

  it("flags blocked zoom, a missing h1, and skipped heading levels", () => {
    const facts = page(`<h2>One</h2><h4>Two</h4>`, `<meta name="viewport" content="width=device-width, maximum-scale=1">`);
    const checks = pageQuality(facts).map((i) => i.check);
    expect(checks).toContain("a11y-zoom");
    expect(checks.filter((c) => c === "a11y-headings")).toHaveLength(2);
  });

  it("reads failing Lighthouse audits and skips passing ones", () => {
    const result = readLighthouse({
      lighthouseResult: {
        categories: {
          performance: { score: 0.51, auditRefs: [{ id: "largest-contentful-paint", group: "metrics" }, { id: "image-delivery-insight", group: "insights" }, { id: "speed-index", group: "metrics" }] },
          accessibility: { score: 0.96, auditRefs: [{ id: "aria-dialog-name" }] },
        },
        audits: {
          "largest-contentful-paint": { id: "largest-contentful-paint", title: "Largest Contentful Paint", score: 0.02, scoreDisplayMode: "numeric", displayValue: "9.1 s" },
          "image-delivery-insight": { id: "image-delivery-insight", title: "Improve image delivery", score: 0.5, scoreDisplayMode: "metricSavings", details: { items: [{ url: "https://cdn.example/hero.jpg", totalBytes: 1048576, wastedBytes: 524288 }] } },
          "speed-index": { id: "speed-index", title: "Speed Index", score: 0.95, scoreDisplayMode: "numeric" },
          "aria-dialog-name": { id: "aria-dialog-name", title: "Dialogs have accessible names", score: 0, scoreDisplayMode: "binary", details: { items: [{ node: { snippet: '<div role="dialog">' } }] } },
        },
      },
    });
    expect(result.performance).toBe(51);
    expect(result.failing.performance.map((a) => a.id)).toEqual(["largest-contentful-paint", "image-delivery-insight"]);
    expect(result.failing.performance[1].items[0]).toBe("https://cdn.example/hero.jpg (1024 KB, 512 KB could be saved)");
    const issues = lighthouseIssues(result);
    expect(issues.find((i) => i.check === "lighthouse-accessibility")?.severity).toBe("error");
    expect(issues.find((i) => i.message.startsWith("Largest Contentful Paint"))?.severity).toBe("error");
  });
});

describe("typed addresses", () => {
  it("adds https and keeps paths", () => {
    expect(normalizeUrl("example.com")).toBe("https://example.com/");
    expect(normalizeUrl(" www.example.com/en-ca ")).toBe("https://www.example.com/en-ca");
    expect(normalizeUrl("http://eu.example.com/")).toBe("http://eu.example.com/");
  });
  it("offers www only for bare domains", () => {
    expect(withWww("https://example.com/")).toBe("https://www.example.com/");
    expect(withWww("https://eu.example.com/")).toBeNull();
  });
});
