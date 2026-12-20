// src/lib/detect.ts
// A small language guesser for short shop text. It counts common function words
// ("the", "und", "les"), which is reliable for sentences of five words or more
// and needs no model or network call. It returns null when it is not sure.

const STOPWORDS: Record<string, string[]> = {
  en: ["the", "and", "of", "to", "in", "for", "with", "on", "your", "you", "is", "our", "are", "this", "that", "from", "by", "at", "or", "be", "all", "new", "shop", "free", "more", "now", "it", "we", "an", "as"],
  fr: ["le", "la", "les", "et", "de", "des", "du", "un", "une", "pour", "avec", "sur", "dans", "votre", "vos", "nous", "est", "sont", "en", "au", "aux", "ce", "cette", "plus", "par", "pas", "qui", "que"],
  de: ["der", "die", "das", "und", "mit", "für", "von", "zu", "den", "dem", "ist", "sind", "ein", "eine", "auf", "im", "in", "nicht", "sie", "ihre", "ihr", "wir", "unsere", "auch", "oder", "bei", "aus", "noch"],
  es: ["el", "la", "los", "las", "y", "de", "del", "en", "para", "con", "por", "un", "una", "tu", "tus", "su", "sus", "es", "son", "nuestro", "nuestra", "al", "más", "que", "se", "lo", "o"],
  it: ["il", "lo", "la", "gli", "le", "e", "di", "del", "della", "per", "con", "su", "un", "una", "tuo", "tua", "è", "sono", "nel", "nella", "al", "alla", "più", "che", "non", "da", "dei"],
  nl: ["de", "het", "een", "en", "van", "voor", "met", "op", "in", "je", "jouw", "uw", "is", "zijn", "wij", "onze", "ons", "naar", "bij", "niet", "ook", "of", "aan", "dit", "deze"],
  pt: ["o", "a", "os", "as", "e", "de", "do", "da", "dos", "das", "em", "para", "com", "por", "um", "uma", "seu", "sua", "é", "são", "nosso", "nossa", "no", "na", "mais", "que", "não"],
  sv: ["och", "att", "det", "för", "med", "på", "av", "en", "ett", "är", "som", "till", "din", "dina", "vi", "våra", "den", "inte", "om", "från", "eller", "har", "nu"],
  da: ["og", "at", "det", "for", "med", "på", "af", "en", "et", "er", "som", "til", "din", "dine", "vi", "vores", "den", "ikke", "om", "fra", "eller", "har", "nu"],
  no: ["og", "å", "det", "for", "med", "på", "av", "en", "et", "er", "som", "til", "din", "dine", "vi", "våre", "den", "ikke", "om", "fra", "eller", "har", "nå"],
  fi: ["ja", "on", "ovat", "että", "tai", "sekä", "kanssa", "sinun", "meidän", "tämä", "se", "ei", "kun", "myös", "nyt", "kaikki", "uusi", "ilmainen"],
  pl: ["i", "w", "z", "na", "do", "dla", "jest", "są", "się", "nie", "to", "od", "po", "przez", "twój", "twoje", "nasz", "nasze", "lub", "oraz", "za", "o"],
};

const LOOKUP: Map<string, string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const [lang, words] of Object.entries(STOPWORDS)) {
    for (const w of words) map.set(w, [...(map.get(w) ?? []), lang]);
  }
  return map;
})();

/** Words in a block, lowercase, letters only. */
export function words(text: string): string[] {
  return text.toLowerCase().match(/\p{L}+/gu) ?? [];
}

/** Share of letters in the block that are Latin script. */
export function latinShare(text: string): number {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (!letters.length) return 0;
  return (text.match(/\p{Script=Latin}/gu) ?? []).length / letters.length;
}

/**
 * Guess the language of a block. Returns a language code from STOPWORDS,
 * or null for blocks under five words and for close calls.
 */
export function guessLanguage(text: string): string | null {
  const list = words(text);
  if (list.length < 5) return null;
  const score: Record<string, number> = {};
  for (const w of list) {
    for (const lang of LOOKUP.get(w) ?? []) score[lang] = (score[lang] ?? 0) + 1;
  }
  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return null;
  const [best, bestScore] = ranked[0];
  const second = ranked[1]?.[1] ?? 0;
  // At least two function words, a fifth of all words, and a clear lead.
  if (bestScore < 2 || bestScore / list.length < 0.2 || bestScore - second < 2) return null;
  return best;
}

/** True when the guesser knows this language well enough to judge it. */
export function canGuess(language: string): boolean {
  return language in STOPWORDS;
}
