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
    { media: "(prefers-color-scheme: light)", color: "#f3f5f4" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1317" },
  ],
};

// Runs before the first paint, so the page never flashes the wrong theme.
const themeScript = `try{var t=localStorage.getItem("theme");if(t==="dark"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches))document.body.classList.add("dark-theme")}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/source-sans.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/source-serif.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <div className="sheet">
          <div className="sheet__inner">
            <header className="site-header">
              <p className="site-header__name">Localization Checker</p>
              <ThemeToggle />
            </header>
            <main id="main" className="main">
              {children}
            </main>
            <footer className="site-footer">
              <p className="muted">
                Built by <a href="https://bryantcook.com">Bryant Cook</a>. A Cloudflare Worker fetches each page, and your browser runs the checks. Nothing is stored.
              </p>
            </footer>
          </div>
        </div>
      </body>
    </html>
  );
}
