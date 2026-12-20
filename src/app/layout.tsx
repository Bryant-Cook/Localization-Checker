// src/app/layout.tsx
import type { Metadata, Viewport } from "next";
import ThemeToggle from "@/components/ThemeToggle";
import "@/styles/main.scss";

export const metadata: Metadata = {
  title: "Localization Checker",
  description:
    "Compare every language version of a page with the original: hreflang links, page language, untranslated text, currency, number formats, and links that send shoppers to the wrong country.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f8" },
    { media: "(prefers-color-scheme: dark)", color: "#10141a" },
  ],
};

// Runs before the first paint, so the page never flashes the wrong theme.
// Dark is the default. The light theme shows only after you turn dark mode off.
const themeScript = `try{if(localStorage.getItem("theme")!=="light")document.body.classList.add("dark-theme")}catch(e){document.body.classList.add("dark-theme")}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/plex-sans.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <header className="site-header">
          <div className="container site-header__inner">
            <p className="site-header__name">Localization Checker</p>
            <ThemeToggle />
          </div>
        </header>
        <main id="main" className="container main">
          {children}
        </main>
        <footer className="container site-footer">
          <p className="muted">A Cloudflare Worker fetches each page, and your browser runs the checks. Nothing is stored.</p>
        </footer>
      </body>
    </html>
  );
}
