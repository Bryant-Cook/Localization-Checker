// src/components/IntroArt.tsx
// The icon's tile grid, grown into a wall of language versions. Decorative.

const LOCALES: Array<[code: string, kind?: "source" | "error" | "warning"]> = [
  ["en-US", "source"], ["en-GB"], ["fr-FR"], ["de-DE", "error"], ["es-ES"],
  ["it-IT"], ["nl-NL"], ["fr-CA", "warning"], ["pl-PL"], ["sv-SE"],
  ["da-DK"], ["pt-BR", "warning"], ["cs-CZ"], ["ja-JP", "error"], ["ko-KR"],
  ["en-CA"], ["fi-FI"], ["nb-NO"], ["zh-CN"], ["tr-TR", "warning"],
];

export default function IntroArt() {
  return (
    <div className="art art--locales" aria-hidden="true">
      {LOCALES.map(([code, kind], i) => (
        // Reveal row by row, left to right.
        <span key={code} className={`art__tile art__tile--d${Math.floor(i / 5) * 2 + (i % 5)}${kind ? ` art__tile--${kind}` : ""}`}>
          {code}
        </span>
      ))}
    </div>
  );
}
