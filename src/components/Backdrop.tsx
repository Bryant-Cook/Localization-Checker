// src/components/Backdrop.tsx
// The tile layer behind the page: a full-width wall of squares at the top that
// fades away down the page. Decorative.

const COLS = 24;
// Column 12 sits at the middle of the page. Colored squares go only where no
// text is: right of the text column (13 and up) or left of the page (0 to 5).
const COLORED: Record<string, "accent" | "error" | "warning"> = {
  "16,1": "accent", "21,3": "accent", "2,2": "accent",
  "19,0": "error", "14,4": "error", "4,5": "error", "22,6": "error",
  "22,1": "warning", "17,3": "warning", "1,4": "warning", "20,5": "warning", "15,7": "warning",
};

function Tiles({ rows, colored }: { rows: number; colored: Record<string, string> }) {
  const tiles = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < COLS; x++) {
      const kind = colored[`${x},${y}`];
      // A steady, uneven texture: some squares lighter than others.
      const shade = (x * 7 + y * 13) % 5 === 0 ? "tile--o1" : (x * 3 + y * 5) % 4 === 0 ? "tile--o2" : "";
      // The wall appears from the middle out, top row first.
      const delay = `tile--d${Math.min(16, Math.abs(x - 12) + y)}`;
      tiles.push(<span key={`${x},${y}`} className={["tile", delay, kind ? `tile--${kind}` : shade].filter(Boolean).join(" ")} />);
    }
  }
  return <div className="backdrop__grid">{tiles}</div>;
}

export default function Backdrop() {
  return (
    <div className="backdrop backdrop--locales backdrop--top" aria-hidden="true">
      <Tiles rows={8} colored={COLORED} />
    </div>
  );
}
