// src/app/page.tsx
import IntroArt from "@/components/IntroArt";
import Checker from "@/components/Checker";

export default function Home() {
  return (
    <>
      <section className="intro" aria-labelledby="page-title">
        <div className="intro__text">
          <h1 id="page-title">Check every language version of a page</h1>
          <p className="intro__lede">
            Enter a page in its main language. The checker finds its other versions through hreflang links and compares each one with the
            original: page language, hreflang return links, canonical links, untranslated text and alt text, currency, number formats, and
            links that send shoppers to another country&apos;s site.
          </p>
        </div>
        <IntroArt />
      </section>
      <Checker />
    </>
  );
}
