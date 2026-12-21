// src/lib/checks.ts
// Compares each language version of a page with the source page.
// Every check is a pure function of PageFacts, so the tests can run without a network.

import { canGuess, guessLanguage, latinShare, words } from "./detect";
import { canonicalTag, currencyMarks, decimalSeparator, displayName, expectedCurrency, parseTag, sameLanguage } from "./locales";
import { siteHost } from "./parse";
import type { Alternate, Issue, LighthouseAudit, LighthouseResult, PageFacts } from "./types";

export interface CheckOptions {
  /** Words that stay the same in every language, such as brand and product names. */
  keepTerms: string[];
}

const MAX_PER_CHECK = 50;

/** Compare URLs without case in the host, a trailing slash, or a #fragment. */
export function sameUrl(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return normalizeUrl(a) === normalizeUrl(b);
}

export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, "") || "/";
    return `${u.protocol}//${siteHost(url)}${path}${u.search}`;
  } catch {
    return url;
  }
}

/** Language codes the guesser uses ("nb" and "nn" are both Norwegian). */
function guessCode(language: string): string {
  return language === "nb" || language === "nn" ? "no" : language;
}

function capped(issues: Issue[], label: string): Issue[] {
  if (issues.length <= MAX_PER_CHECK) return issues;
  const kept = issues.slice(0, MAX_PER_CHECK);
  kept.push({ check: issues[0].check, severity: "notice", message: `${issues.length - MAX_PER_CHECK} more ${label} not shown.` });
  return kept;
}

/** Checks that apply to the source page itself. */
export function checkSource(source: PageFacts): Issue[] {
  const issues: Issue[] = [];
  if (!source.alternates.length) {
    issues.push({ check: "hreflang-set", severity: "warning", message: "The page has no hreflang links, so search engines cannot find its language versions." });
    return issues;
  }
  if (!source.alternates.some((a) => a.hreflang.toLowerCase() === "x-default")) {
    issues.push({ check: "x-default", severity: "notice", message: "No x-default hreflang link. Search engines will not know which version to show other countries." });
  }
  if (!source.alternates.some((a) => sameUrl(a.href, source.url))) {
    issues.push({ check: "hreflang-self", severity: "warning", message: "The page's hreflang links do not include the page itself.", detail: source.url });
  }
  for (const alt of source.alternates) {
    if (!canonicalTag(alt.hreflang)) {
      issues.push({ check: "hreflang-set", severity: "error", message: "A hreflang value is not a valid language code.", detail: alt.hreflang });
    }
  }
  issues.push(...altMissing(source), ...pageQuality(source));
  return issues;
}

const list = (items: string[]) => items.slice(0, 5).join("\n");
/** "1 page", "2 pages". */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Accessibility and performance problems that show in the HTML alone. Runs on every page. */
export function pageQuality(page: PageFacts): Issue[] {
  const a = page.a11y;
  const issues: Issue[] = [];
  if (a.zoomDisabled) {
    issues.push({ check: "a11y-zoom", severity: "error", message: "The viewport tag blocks pinch zoom, so people with low vision cannot enlarge the page.", detail: "user-scalable=no or maximum-scale below 2", expected: "No zoom limit in the viewport meta tag" });
  }
  if (a.unnamedLinks.length) {
    issues.push({ check: "a11y-names", severity: "error", message: `${plural(a.unnamedLinks.length, "link has", "links have")} no text or label, so screen readers announce only "link".`, detail: list(a.unnamedLinks), expected: "Visible text, alt text on an image inside, or aria-label" });
  }
  if (a.unnamedButtons.length) {
    issues.push({ check: "a11y-names", severity: "error", message: `${plural(a.unnamedButtons.length, "button has", "buttons have")} no text or label.`, detail: list(a.unnamedButtons), expected: "Visible text or aria-label" });
  }
  if (a.unlabeledFields.length) {
    issues.push({ check: "a11y-names", severity: "error", message: `${plural(a.unlabeledFields.length, "form field has", "form fields have")} no label.`, detail: list(a.unlabeledFields), expected: "A <label> or aria-label" });
  }
  if (a.h1Count === 0) {
    issues.push({ check: "a11y-headings", severity: "warning", message: "The page has no h1 heading." });
  }
  if (a.headingSkips.length) {
    issues.push({ check: "a11y-headings", severity: "notice", message: `Heading levels skip ${plural(a.headingSkips.length, "time", "times")}, which makes the outline harder to follow.`, detail: list(a.headingSkips) });
  }
  if (a.duplicateIds.length) {
    issues.push({ check: "a11y-ids", severity: "warning", message: "Labels or ARIA attributes point to ids that appear more than once, so they can name the wrong element.", detail: list(a.duplicateIds) });
  }
  const unsized = page.images.filter((img) => !img.sized && img.src && !img.src.startsWith("data:"));
  if (unsized.length) {
    issues.push({ check: "image-size", severity: "notice", message: `${plural(unsized.length, "image has", "images have")} no width and height, so the page can jump while it loads.`, detail: list(unsized.map((i) => i.src)), expected: "width and height attributes on each image" });
  }
  return issues;
}

function auditIssue(check: "lighthouse-performance" | "lighthouse-accessibility", audit: LighthouseAudit): Issue {
  const failed = audit.score < 0.5;
  const severity = check === "lighthouse-accessibility" ? "error" : audit.group === "metrics" ? (failed ? "error" : "warning") : failed ? "warning" : "notice";
  return {
    check,
    severity,
    message: audit.displayValue ? `${audit.title}: ${audit.displayValue}` : audit.title,
    detail: audit.items.length ? audit.items.join("\n") : undefined,
  };
}

/** Lighthouse findings as issues: failed accessibility audits, slow metrics, and savings. */
export function lighthouseIssues(result: LighthouseResult | undefined): Issue[] {
  if (!result) return [];
  if (result.error) return [{ check: "lighthouse-performance", severity: "notice", message: `Lighthouse could not test this page: ${result.error}` }];
  return [
    ...result.failing.accessibility.map((a) => auditIssue("lighthouse-accessibility", a)),
    ...result.failing.performance.map((a) => auditIssue("lighthouse-performance", a)),
  ];
}

function altMissing(page: PageFacts): Issue[] {
  const missing = page.images.filter((img) => img.alt === null);
  if (!missing.length) return [];
  return [{
    check: "alt-missing",
    severity: "warning",
    message: `${missing.length} image${missing.length === 1 ? " has" : "s have"} no alt attribute, so screen readers cannot describe them.`,
    detail: missing.slice(0, 5).map((m) => m.src).join("\n"),
  }];
}

/** The path token that marks a locale, such as "en-ca" in /en-ca/home, or "". */
export function localeToken(url: string): string {
  try {
    const first = new URL(url).pathname.split("/").filter(Boolean)[0] ?? "";
    return /^[a-z]{2}([-_][a-z]{2})?$/i.test(first) ? first.toLowerCase() : "";
  } catch {
    return "";
  }
}

// Platform and file paths that are shared by every locale, so they are not
// cross-locale links: Salesforce Commerce Cloud controllers (/on/, /s/),
// Cloudflare (/cdn-cgi/), WordPress (/wp-json/, /wp-content/), and files.
const SYSTEM_SEGMENTS = new Set(["on", "s", "cdn-cgi", "wp-json", "wp-content", "wp-admin", "api", "static", "assets"]);

export function isSystemPath(url: string): boolean {
  try {
    const path = new URL(url).pathname;
    const first = path.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
    return SYSTEM_SEGMENTS.has(first) || (/\.[a-z0-9]{2,5}$/i.test(path) && !/\.html?$/i.test(path));
  } catch {
    return true;
  }
}

function isKept(text: string, keepTerms: string[]): boolean {
  if (!keepTerms.length) return false;
  let rest = text.toLowerCase();
  for (const term of keepTerms) {
    if (term.trim()) rest = rest.split(term.trim().toLowerCase()).join(" ");
  }
  return words(rest).length === 0;
}

/** Checks for one language version against the source page. */
export function checkLocale(
  source: PageFacts,
  target: PageFacts,
  hreflang: string,
  alternates: Alternate[],
  options: CheckOptions,
): Issue[] {
  const issues: Issue[] = [];
  const tag = parseTag(hreflang);
  const sourceTag = parseTag(source.lang ?? alternates.find((a) => sameUrl(a.href, source.url))?.hreflang ?? "en");
  const translated = !tag.isDefault && tag.language !== sourceTag.language;
  const inLanguage = `Text in ${displayName(tag.language)}`;

  // Loading and redirects.
  if (target.status !== 200) {
    issues.push({ check: "reachable", severity: "error", message: `The page returned HTTP ${target.status}.`, detail: target.requestedUrl });
  }
  if (tag.isDefault && !sameUrl(target.url, target.requestedUrl)) {
    // x-default often sends visitors to their own language, so a redirect is expected.
    issues.push({ check: "redirect", severity: "notice", message: "The x-default URL redirects, which is normal when it picks a language for the visitor.", detail: `${target.requestedUrl} → ${target.url}` });
  } else if (!sameUrl(target.url, target.requestedUrl)) {
    const other = alternates.find((a) => sameUrl(a.href, target.url) && a.hreflang !== hreflang);
    issues.push(other
      ? { check: "redirect", severity: "error", message: `The page redirects to the ${other.hreflang} version.`, detail: `${target.requestedUrl} → ${target.url}` }
      : { check: "redirect", severity: "warning", message: "The hreflang URL redirects. Point hreflang at the final URL.", detail: `${target.requestedUrl} → ${target.url}` });
  }

  // <html lang>.
  if (!tag.isDefault) {
    if (!target.lang) {
      issues.push({ check: "html-lang", severity: "error", message: `The <html> element has no lang attribute. It should be "${hreflang}".`, detail: "<html>", expected: `<html lang="${hreflang}">` });
    } else if (!sameLanguage(target.lang, hreflang)) {
      issues.push({ check: "html-lang", severity: "error", message: `The page says its language is "${target.lang}", but hreflang says "${hreflang}".`, detail: `lang="${target.lang}"`, expected: `lang="${hreflang}"` });
    } else {
      const langRegion = parseTag(target.lang).region;
      if (langRegion && tag.region && langRegion !== tag.region) {
        issues.push({ check: "html-lang", severity: "warning", message: `The lang attribute names region ${langRegion}, but hreflang names ${tag.region}.`, detail: target.lang });
      }
    }
  }

  // hreflang on the target page.
  if (!target.alternates.length) {
    issues.push({ check: "hreflang-return", severity: "error", message: "The page has no hreflang links, so it does not link back to the other versions." });
  } else {
    if (!target.alternates.some((a) => sameUrl(a.href, source.url))) {
      issues.push({ check: "hreflang-return", severity: "error", message: "The page does not link back to the source page in its hreflang links.", detail: source.url });
    }
    if (!target.alternates.some((a) => sameUrl(a.href, target.url) || sameUrl(a.href, target.requestedUrl))) {
      issues.push({ check: "hreflang-self", severity: "warning", message: "The page's hreflang links do not include the page itself." });
    }
    const want = new Set(alternates.map((a) => a.hreflang.toLowerCase()));
    const have = new Set(target.alternates.map((a) => a.hreflang.toLowerCase()));
    const missing = [...want].filter((h) => !have.has(h));
    const extra = [...have].filter((h) => !want.has(h));
    if (missing.length || extra.length) {
      issues.push({
        check: "hreflang-set",
        severity: "warning",
        message: "The page lists a different set of language versions than the source page.",
        detail: [missing.length ? `Missing: ${missing.join(", ")}` : "", extra.length ? `Extra: ${extra.join(", ")}` : ""].filter(Boolean).join("\n"),
      });
    }
  }

  // Canonical.
  if (!target.canonical) {
    issues.push({ check: "canonical", severity: "warning", message: "The page has no canonical link." });
  } else if (!sameUrl(target.canonical, target.url) && !sameUrl(target.canonical, target.requestedUrl)) {
    const other = alternates.find((a) => sameUrl(a.href, target.canonical));
    issues.push(other
      ? { check: "canonical", severity: "error", message: `The canonical link points to the ${other.hreflang} version, which tells search engines to ignore this page.`, detail: target.canonical, expected: target.url }
      : { check: "canonical", severity: "warning", message: "The canonical link points to a different URL.", detail: target.canonical, expected: target.url });
  }

  // Titles and descriptions.
  if (!target.title) {
    issues.push({ check: "missing-meta", severity: "error", message: "The page has no title." });
  } else if (translated && target.title === source.title) {
    issues.push({ check: "untranslated-meta", severity: "warning", message: "The page title is the same as the source page.", detail: target.title, expected: inLanguage });
  }
  if (!target.metaDescription) {
    issues.push({ check: "missing-meta", severity: "notice", message: "The page has no meta description." });
  } else if (translated && target.metaDescription === source.metaDescription) {
    issues.push({ check: "untranslated-meta", severity: "warning", message: "The meta description is the same as the source page.", detail: target.metaDescription, expected: inLanguage });
  }

  // Text.
  if (translated) {
    const sourceTexts = new Set(source.textBlocks.map((b) => b.text));
    const untranslated: Issue[] = [];
    const wrongLanguage: Issue[] = [];
    const flagged = new Set<string>();
    for (const block of target.textBlocks) {
      if (words(block.text).length < 3 || isKept(block.text, options.keepTerms)) continue;
      // Options in a <select> are often a language or country picker, which
      // shows each name in its own language on purpose.
      if (block.where === "option") continue;
      if (sourceTexts.has(block.text)) {
        flagged.add(block.text);
        untranslated.push({ check: "untranslated-text", severity: "warning", message: `This ${block.where} text is the same as on the source page.`, detail: block.text, expected: inLanguage });
      }
    }
    const targetCode = guessCode(tag.language);
    const nonLatinTarget = !canGuess(targetCode);
    for (const block of target.textBlocks) {
      if (flagged.has(block.text) || isKept(block.text, options.keepTerms)) continue;
      const guess = guessLanguage(block.text);
      if (!guess || guess === targetCode) continue;
      if (canGuess(targetCode) || (nonLatinTarget && latinShare(block.text) > 0.9)) {
        wrongLanguage.push({ check: "wrong-language", severity: "warning", message: `This ${block.where} text looks like it is in ${guess.toUpperCase()}, not ${tag.language.toUpperCase()}.`, detail: block.text, expected: inLanguage });
      }
    }
    issues.push(...capped(untranslated, "untranslated text blocks"), ...capped(wrongLanguage, "wrong-language blocks"));

    // Alt text copied from the source.
    const sourceAlts = new Set(source.images.map((i) => i.alt).filter((a): a is string => !!a && words(a).length >= 2));
    const copiedAlts = target.images
      .map((i) => i.alt)
      .filter((a): a is string => !!a && sourceAlts.has(a) && !isKept(a, options.keepTerms));
    for (const alt of [...new Set(copiedAlts)].slice(0, MAX_PER_CHECK)) {
      issues.push({ check: "alt-untranslated", severity: "warning", message: "This image alt text is the same as on the source page.", detail: alt, expected: inLanguage });
    }
  }
  issues.push(...altMissing(target), ...pageQuality(target));

  // Currency and number format.
  const currency = expectedCurrency(hreflang);
  if (currency && !tag.isDefault) {
    const locale = canonicalTag(hreflang) ?? hreflang;
    const wrongSchema = target.priceCurrencies.filter((c) => c !== currency);
    if (wrongSchema.length) {
      issues.push({ check: "currency", severity: "error", message: `Structured data lists prices in ${wrongSchema.join(", ")}, but shoppers in ${tag.region} expect ${currency}.`, detail: wrongSchema.join(", "), expected: currency });
    }
    const expectedMarks = currencyMarks(currency, locale);
    const otherMarks = ["USD", "EUR", "GBP", "CAD", "AUD", "CHF", "SEK", "NOK", "DKK", "PLN", "JPY", "CNY", "INR", "MXN", "BRL"]
      .filter((c) => c !== currency)
      .flatMap((c) => currencyMarks(c, "en").map((mark) => ({ c, mark })))
      .filter(({ mark }) => !expectedMarks.includes(mark) && mark.length > 0);
    const sep = decimalSeparator(locale);
    const wrongCurrency: Issue[] = [];
    const wrongFormat: Issue[] = [];
    for (const price of target.prices) {
      const hasExpected = expectedMarks.some((m) => price.text.includes(m));
      const other = otherMarks.find(({ mark }) => price.text.includes(mark));
      if (!hasExpected && other) {
        wrongCurrency.push({ check: "currency", severity: "error", message: `A price shows ${other.c}, but shoppers in ${tag.region} expect ${currency}.`, detail: price.text, expected: `A price in ${currency}` });
        continue;
      }
      const m = price.text.match(/\d([.,])(\d{2})(?!\d)/g);
      const used = m?.length ? m[m.length - 1][1] : null;
      if (used && used !== sep) {
        wrongFormat.push({ check: "number-format", severity: "warning", message: `A price uses "${used}" for decimals, but ${locale} uses "${sep}".`, detail: price.text, expected: `"${sep}" before the cents` });
      }
    }
    issues.push(...capped(wrongCurrency, "wrong-currency prices"), ...capped(wrongFormat, "price format issues"));
  }

  // Links that leave this locale.
  const myToken = localeToken(target.url);
  const myHost = siteHost(target.url);
  const otherLocales = alternates.filter((a) => a.hreflang !== hreflang && !sameUrl(a.href, target.url) && siteHost(a.href) === myHost);
  const otherTokens = new Map<string, string>();
  for (const alt of otherLocales) {
    const token = localeToken(alt.href);
    if (token !== myToken && !otherTokens.has(token)) otherTokens.set(token, alt.hreflang);
  }
  if (otherTokens.size) {
    const switcher = new Set(alternates.map((a) => normalizeUrl(a.href)));
    const cross: Issue[] = [];
    for (const link of target.links) {
      if (switcher.has(normalizeUrl(link))) continue; // the language switcher is expected
      if (isSystemPath(link)) continue;
      const token = localeToken(link);
      if (token === myToken) continue;
      const other = otherTokens.get(token);
      if (other) {
        cross.push({ check: "cross-locale-link", severity: "warning", message: `This link goes to the ${other} version of the site.`, detail: link, expected: `A link inside the ${hreflang} site` });
      }
    }
    issues.push(...capped(cross, "cross-locale links"));
  }

  return issues;
}

// Bot protection answers 401, 403, and 429 to automated checks even for working
// pages, so those codes mean "could not verify", not "broken".
const UNVERIFIABLE = new Set([401, 403, 429]);

/** Issues for links that a status check found broken or could not verify. */
export function brokenLinkIssues(statuses: Record<string, number>): Issue[] {
  const broken: Issue[] = [];
  let unverified = 0;
  for (const [url, status] of Object.entries(statuses)) {
    if (UNVERIFIABLE.has(status)) unverified++;
    else if (status === 0 || status >= 400) {
      broken.push({ check: "broken-link", severity: "error", message: status ? `This link returns HTTP ${status}.` : "This link could not be loaded.", detail: url });
    }
  }
  const issues = capped(broken, "broken links");
  if (unverified) {
    issues.push({ check: "broken-link", severity: "notice", message: `The site blocked automated checks of ${unverified} link${unverified === 1 ? "" : "s"}, so they were not verified.` });
  }
  return issues;
}
