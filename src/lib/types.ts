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
  | "broken-link";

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
}

export interface Report {
  source: PageFacts;
  sourceIssues: Issue[];
  locales: LocaleReport[];
  checkedAt: string; // ISO date
}
