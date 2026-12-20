// src/lib/locales.ts
// Language and region helpers built on the browser's Intl APIs.

export interface LocaleTag {
  raw: string;
  language: string; // lowercase, for example "fr"
  region: string | null; // uppercase, for example "FR"
  isDefault: boolean; // x-default
}

/** Parse a hreflang or lang value such as "fr-FR", "en_ca", or "x-default". */
export function parseTag(raw: string): LocaleTag {
  const value = raw.trim().replace(/_/g, "-");
  if (value.toLowerCase() === "x-default") {
    return { raw, language: "", region: null, isDefault: true };
  }
  const parts = value.split("-");
  const language = (parts[0] || "").toLowerCase();
  // The region is the first two-letter or three-digit part after the language.
  const region = parts.slice(1).find((p) => /^[a-z]{2}$|^\d{3}$/i.test(p)) ?? null;
  return { raw, language, region: region ? region.toUpperCase() : null, isDefault: false };
}

/** A tag in canonical BCP 47 form, or null if the browser rejects it. */
export function canonicalTag(raw: string): string | null {
  const tag = parseTag(raw);
  if (tag.isDefault) return "x-default";
  try {
    return Intl.getCanonicalLocales(tag.region ? `${tag.language}-${tag.region}` : tag.language)[0] ?? null;
  } catch {
    return null;
  }
}

/** "French (France)" for "fr-FR". Falls back to the raw tag. */
export function displayName(raw: string, inLocale = "en"): string {
  const tag = parseTag(raw);
  if (tag.isDefault) return "Default (x-default)";
  try {
    const names = new Intl.DisplayNames([inLocale], { type: "language" });
    return names.of(tag.region ? `${tag.language}-${tag.region}` : tag.language) ?? raw;
  } catch {
    return raw;
  }
}

// Currency by region. Eurozone members share EUR.
const EURO = [
  "AT", "BE", "HR", "CY", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV", "LT", "LU",
  "MT", "NL", "PT", "SK", "SI", "ES", "MC", "SM", "VA", "AD", "ME", "XK",
];
const CURRENCY: Record<string, string> = {
  US: "USD", CA: "CAD", MX: "MXN", BR: "BRL", AR: "ARS", CL: "CLP", CO: "COP", PE: "PEN",
  GB: "GBP", CH: "CHF", LI: "CHF", SE: "SEK", NO: "NOK", DK: "DKK", IS: "ISK", PL: "PLN",
  CZ: "CZK", HU: "HUF", RO: "RON", BG: "BGN", TR: "TRY", UA: "UAH", RU: "RUB", IL: "ILS",
  AE: "AED", SA: "SAR", QA: "QAR", KW: "KWD", EG: "EGP", ZA: "ZAR", NG: "NGN", KE: "KES",
  IN: "INR", PK: "PKR", BD: "BDT", LK: "LKR", CN: "CNY", HK: "HKD", TW: "TWD", JP: "JPY",
  KR: "KRW", SG: "SGD", MY: "MYR", TH: "THB", VN: "VND", PH: "PHP", ID: "IDR", AU: "AUD",
  NZ: "NZD",
};

/** The currency a shopper in this region expects, or null if unknown. */
export function expectedCurrency(raw: string): string | null {
  const { region } = parseTag(raw);
  if (!region) return null;
  if (EURO.includes(region)) return "EUR";
  return CURRENCY[region] ?? null;
}

/** Symbols and codes that can stand for a currency in page text. */
export function currencyMarks(code: string, locale: string): string[] {
  const marks = new Set<string>([code]);
  for (const display of ["symbol", "narrowSymbol"] as const) {
    try {
      const parts = new Intl.NumberFormat(locale, { style: "currency", currency: code, currencyDisplay: display }).formatToParts(1);
      const sym = parts.find((p) => p.type === "currency")?.value;
      if (sym) marks.add(sym.trim());
    } catch {
      // Unknown locale or currency: the code alone is enough.
    }
  }
  return [...marks];
}

/** The decimal separator for a locale, for example "," for "de-DE". */
export function decimalSeparator(locale: string): string {
  try {
    return new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === "decimal")?.value ?? ".";
  } catch {
    return ".";
  }
}

/** Two tags that share a language, such as en-US and en-GB. */
export function sameLanguage(a: string, b: string): boolean {
  return parseTag(a).language === parseTag(b).language;
}
