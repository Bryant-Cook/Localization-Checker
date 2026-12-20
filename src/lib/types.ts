// src/lib/types.ts
// Shared types for the localization checks. The checks run in the browser on
// HTML that the Worker fetched (or that the user pasted), so they only need a DOM.

/** A hreflang alternate that a page declares. */
export interface Alternate {
  hreflang: string; // as written, for example "fr-FR" or "x-default"
  href: string; // absolute URL
}

/** One block of visible text, with where it came from. */
export interface TextBlock {
  text: string; // whitespace collapsed
  where: string; // short element description, for example "h1" or "button"
}

export interface ImageFact {
  src: string;
  alt: string | null; // null when the alt attribute is missing
  sized: boolean; // has both width and height attributes, so the page does not jump while it loads
}

/** Accessibility facts that can be read from the HTML alone, without CSS or scripts. */
export interface A11yFacts {
  unnamedLinks: string[]; // short descriptions of links with no text or label
  unnamedButtons: string[];
  unlabeledFields: string[];
  headingSkips: string[]; // for example "h2 then h4: Our story"
  h1Count: number;
  duplicateIds: string[]; // only ids that labels or ARIA attributes point to
  zoomDisabled: boolean; // the viewport meta tag blocks pinch zoom
}

/** The parts of a Google Lighthouse run that the report uses. */
export interface LighthouseAudit {
  id: string;
  title: string;
  score: number;
  displayValue?: string;
  group?: string; // "metrics", "insights", "diagnostics", or an accessibility group
  items: string[]; // the worst offenders: image URLs with sizes, or HTML snippets
}

export interface LighthouseResult {
  performance: number | null; // 0 to 100
  accessibility: number | null;
  failing: { performance: LighthouseAudit[]; accessibility: LighthouseAudit[] };
  error?: string;
}

export interface PriceFact {
  text: string; // the price as shown, for example "€59,95"
  where: string;
}

/** Everything the checks need from one page. */
export interface PageFacts {
  url: string; // final URL after redirects
  requestedUrl: string;
  status: number;
  lang: string | null; // <html lang>
  title: string;
  metaDescription: string | null;
  canonical: string | null;
  alternates: Alternate[];
  textBlocks: TextBlock[];
  images: ImageFact[];
  links: string[]; // absolute URLs of same-site links
  prices: PriceFact[];
  priceCurrencies: string[]; // from JSON-LD offers and itemprop="priceCurrency"
  a11y: A11yFacts;
}

export type Severity = "error" | "warning" | "notice";

export type CheckId =
  | "reachable"
  | "redirect"
  | "html-lang"
  | "hreflang-return"
  | "hreflang-self"
  | "hreflang-set"
  | "x-default"
  | "canonical"
  | "untranslated-text"
  | "wrong-language"
  | "untranslated-meta"
  | "missing-meta"
  | "alt-missing"
  | "alt-untranslated"
  | "currency"
  | "number-format"
  | "cross-locale-link"
  | "broken-link"
  | "a11y-names"
  | "a11y-headings"
  | "a11y-ids"
  | "a11y-zoom"
  | "image-size"
  | "lighthouse-performance"
  | "lighthouse-accessibility";

export interface Issue {
  check: CheckId;
  severity: Severity;
  message: string; // one plain sentence
  detail?: string; // the text, URL, or element involved
  expected?: string; // what the page should show in place of detail
}

/** The result for one language version. */
export interface LocaleReport {
  hreflang: string;
  url: string;
  facts: PageFacts | null; // null when the page could not be loaded
  issues: Issue[];
  lighthouse?: LighthouseResult;
}

export interface Report {
  source: PageFacts;
  sourceIssues: Issue[];
  sourceLighthouse?: LighthouseResult;
  locales: LocaleReport[];
  checkedAt: string; // ISO date
}
