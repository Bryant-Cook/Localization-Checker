// src/lib/parse.ts
// Turns raw HTML into PageFacts. Uses DOMParser, which exists in browsers and in
// the test environment (happy-dom). Parsed documents never run their scripts.

import type { A11yFacts, Alternate, ImageFact, PageFacts, PriceFact, TextBlock } from "./types";

const SKIP = "script,style,noscript,template,svg,iframe,canvas,code,pre,[hidden]";
const BLOCK = "h1,h2,h3,h4,h5,h6,p,li,button,a,label,th,td,dt,dd,figcaption,summary,legend,blockquote,caption,option";
const MAX_BLOCKS = 2000;
const MAX_PRICES = 60;

export function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function absolute(href: string | null | undefined, base: string): string | null {
  if (!href) return null;
  try {
    return new URL(href.trim(), base).href;
  } catch {
    return null;
  }
}

/** Host without a leading "www.", so www.example.com and example.com match. */
export function siteHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function describe(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const id = el.getAttribute("id");
  const cls = (el.getAttribute("class") || "").trim().split(/\s+/).filter(Boolean)[0];
  return tag + (id ? `#${id}` : cls ? `.${cls}` : "");
}

function textBlocks(doc: Document): TextBlock[] {
  const body = doc.body;
  if (!body) return [];
  const byElement = new Map<Element, string[]>();
  const walker = doc.createTreeWalker(body, 4 /* NodeFilter.SHOW_TEXT */);
  let node = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    const value = node.nodeValue ?? "";
    if (parent && value.trim() && !parent.closest(SKIP)) {
      const block = parent.closest(BLOCK) ?? parent;
      byElement.set(block, [...(byElement.get(block) ?? []), value]);
    }
    node = walker.nextNode();
  }
  const blocks: TextBlock[] = [];
  const seen = new Set<string>();
  for (const [el, parts] of byElement) {
    const text = collapse(parts.join(" "));
    if (!/\p{L}/u.test(text) || seen.has(text)) continue;
    seen.add(text);
    blocks.push({ text, where: describe(el) });
    if (blocks.length >= MAX_BLOCKS) break;
  }
  return blocks;
}

function collectCurrencies(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 8 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectCurrencies(item, out, depth + 1);
    return;
  }
  const obj = value as Record<string, unknown>;
  // A free offer (price 0) says nothing about the shop's currency, so skip it.
  const price = obj.price ?? obj.lowPrice;
  const free = price !== undefined && Number(price) === 0;
  for (const [key, child] of Object.entries(obj)) {
    if (key === "priceCurrency" && typeof child === "string") {
      if (!free) out.add(child.trim().toUpperCase());
    } else collectCurrencies(child, out, depth + 1);
  }
}

function prices(doc: Document): { prices: PriceFact[]; currencies: string[] } {
  const found: PriceFact[] = [];
  const seen = new Set<string>();
  const nodes = doc.querySelectorAll('[itemprop="price"], [class*="price" i], [data-price]');
  for (const el of Array.from(nodes)) {
    // Skip wrappers: keep the innermost element that holds a number.
    if (el.querySelector('[itemprop="price"], [class*="price" i], [data-price]')) continue;
    if (el.closest(SKIP)) continue;
    const text = collapse(el.textContent ?? "");
    if (!/\d/.test(text) || text.length > 40 || seen.has(text)) continue;
    seen.add(text);
    found.push({ text, where: describe(el) });
    if (found.length >= MAX_PRICES) break;
  }
  const currencies = new Set<string>();
  for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      collectCurrencies(JSON.parse(script.textContent ?? ""), currencies);
    } catch {
      // Broken JSON-LD is common and not this tool's concern.
    }
  }
  for (const el of Array.from(doc.querySelectorAll('[itemprop="priceCurrency"]'))) {
    const value = el.getAttribute("content") ?? el.textContent;
    if (value && /^[A-Za-z]{3}$/.test(value.trim())) currencies.add(value.trim().toUpperCase());
  }
  return { prices: found, currencies: [...currencies] };
}

const MAX_A11Y = 25;
const HIDDEN = '[hidden],[aria-hidden="true"],[inert],template,noscript,[style*="display:none" i],[style*="display: none" i]';

function snippet(el: Element): string {
  const html = el.outerHTML.replace(/\s+/g, " ");
  return html.length > 140 ? `${html.slice(0, 137)}...` : html;
}

/** A rough accessible name, from the HTML alone. Empty means a screen reader has nothing to read. */
function accessibleName(el: Element, doc: Document): string {
  const label = el.getAttribute("aria-label");
  if (label?.trim()) return label.trim();
  const ids = el.getAttribute("aria-labelledby");
  if (ids) {
    const text = ids.split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? "").join(" ");
    if (text.trim()) return collapse(text);
  }
  const text = collapse(el.textContent ?? "");
  if (text) return text;
  for (const img of Array.from(el.querySelectorAll("img[alt], [role='img'][aria-label]"))) {
    const alt = img.getAttribute("alt") ?? img.getAttribute("aria-label");
    if (alt?.trim()) return alt.trim();
  }
  const svgTitle = el.querySelector("svg title")?.textContent;
  if (svgTitle?.trim()) return svgTitle.trim();
  const value = el.tagName === "INPUT" ? el.getAttribute("value") : null;
  if (value?.trim()) return value.trim();
  return el.getAttribute("title")?.trim() ?? "";
}

function a11yFacts(doc: Document): A11yFacts {
  const visible = (el: Element) => !el.closest(HIDDEN);
  const unnamed = (selector: string) =>
    Array.from(doc.querySelectorAll(selector))
      .filter((el) => visible(el) && !accessibleName(el, doc))
      .slice(0, MAX_A11Y)
      .map(snippet);

  const unlabeledFields: string[] = [];
  const fields = doc.querySelectorAll("input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), select, textarea");
  for (const field of Array.from(fields)) {
    if (!visible(field) || unlabeledFields.length >= MAX_A11Y) continue;
    const id = field.getAttribute("id");
    const labelled =
      field.closest("label") ||
      (id && doc.querySelector(`label[for="${id.replace(/["\\]/g, "\\$&")}"]`)?.textContent?.trim()) ||
      field.getAttribute("aria-label")?.trim() ||
      field.getAttribute("aria-labelledby") ||
      field.getAttribute("title")?.trim() ||
      field.getAttribute("placeholder")?.trim();
    if (!labelled) unlabeledFields.push(snippet(field));
  }

  const headingSkips: string[] = [];
  let previous = 0;
  let h1Count = 0;
  for (const h of Array.from(doc.querySelectorAll("h1,h2,h3,h4,h5,h6"))) {
    if (!visible(h)) continue;
    const level = Number(h.tagName[1]);
    if (level === 1) h1Count++;
    if (previous && level > previous + 1 && headingSkips.length < MAX_A11Y) {
      headingSkips.push(`h${previous} then h${level}: ${collapse(h.textContent ?? "").slice(0, 80)}`);
    }
    previous = level;
  }

  const counts = new Map<string, number>();
  for (const el of Array.from(doc.querySelectorAll("[id]"))) counts.set(el.id, (counts.get(el.id) ?? 0) + 1);
  const referenced = new Set<string>();
  for (const el of Array.from(doc.querySelectorAll("label[for], [aria-labelledby], [aria-describedby], [aria-controls]"))) {
    for (const attr of ["for", "aria-labelledby", "aria-describedby", "aria-controls"]) {
      for (const id of (el.getAttribute(attr) ?? "").split(/\s+/)) if (id) referenced.add(id);
    }
  }
  const duplicateIds = [...counts].filter(([id, n]) => n > 1 && referenced.has(id)).map(([id]) => id).slice(0, MAX_A11Y);

  const viewport = doc.querySelector('meta[name="viewport" i]')?.getAttribute("content")?.toLowerCase() ?? "";
  const maxScale = Number(viewport.match(/maximum-scale\s*=\s*([\d.]+)/)?.[1] ?? "5");
  const zoomDisabled = /user-scalable\s*=\s*(no|0)\b/.test(viewport) || maxScale < 2;

  return {
    unnamedLinks: unnamed("a[href]"),
    unnamedButtons: unnamed("button, [role='button'], input[type=submit], input[type=button]"),
    unlabeledFields,
    headingSkips,
    h1Count,
    duplicateIds,
    zoomDisabled,
  };
}

/** Read the facts the checks need from one page. */
export function parsePage(html: string, finalUrl: string, requestedUrl: string, status: number): PageFacts {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const base = absolute(doc.querySelector("base[href]")?.getAttribute("href"), finalUrl) ?? finalUrl;
  const host = siteHost(finalUrl);

  const alternates: Alternate[] = [];
  for (const el of Array.from(doc.querySelectorAll('link[rel~="alternate"][hreflang]'))) {
    const href = absolute(el.getAttribute("href"), base);
    const hreflang = el.getAttribute("hreflang")?.trim();
    if (href && hreflang) alternates.push({ hreflang, href });
  }

  const images: ImageFact[] = [];
  for (const img of Array.from(doc.querySelectorAll("img"))) {
    if (img.closest(SKIP)) continue;
    const src = absolute(img.getAttribute("src") ?? img.getAttribute("data-src"), base) ?? "";
    images.push({
      src,
      alt: img.hasAttribute("alt") ? collapse(img.getAttribute("alt") ?? "") : null,
      sized: img.hasAttribute("width") && img.hasAttribute("height"),
    });
  }

  const links = new Set<string>();
  for (const a of Array.from(doc.querySelectorAll("a[href]"))) {
    const href = absolute(a.getAttribute("href"), base);
    if (!href || !/^https?:/.test(href)) continue;
    if (siteHost(href) !== host) continue;
    links.add(href.split("#")[0]);
  }

  const { prices: priceList, currencies } = prices(doc);

  return {
    url: finalUrl,
    requestedUrl,
    status,
    lang: doc.documentElement.getAttribute("lang")?.trim() || null,
    title: collapse(doc.querySelector("title")?.textContent ?? ""),
    metaDescription: doc.querySelector('meta[name="description" i]')?.getAttribute("content")?.trim() ?? null,
    canonical: absolute(doc.querySelector('link[rel~="canonical"]')?.getAttribute("href"), base),
    alternates,
    textBlocks: textBlocks(doc),
    images,
    links: [...links],
    prices: priceList,
    priceCurrencies: currencies,
    a11y: a11yFacts(doc),
  };
}
