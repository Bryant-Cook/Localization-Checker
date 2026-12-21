"use client";
// src/components/Checker.tsx
// The whole check flow: find a page's language versions, choose which to check,
// load them through the Worker, and show the report.

import { useEffect, useId, useRef, useState } from "react";
import { linkStatus, loadPage, normalizeUrl, pastedPage, pool, saveSchedule, withWww, type Schedule } from "@/lib/api";
import { runLighthouse } from "@/lib/lighthouse";
import { sameUrl, plural } from "@/lib/checks";
import { displayName } from "@/lib/locales";
import { buildReport, type FetchedPage } from "@/lib/report";
import type { Alternate, LighthouseResult, PageFacts, Report } from "@/lib/types";
import { fromQuery, toQuery } from "@/lib/share";
import Results from "./Results";
import Schedules from "./Schedules";

type Phase = "idle" | "finding" | "choosing" | "checking" | "done";

const LINKS_PER_PAGE = 25;
// A browser key that only works on this site. Without it, the Lighthouse option is hidden.
const PSI_KEY = process.env.NEXT_PUBLIC_PSI_KEY ?? "";

function parseManual(text: string): Alternate[] {
  return text
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length >= 2 && /^https?:\/\//.test(parts[1]))
    .map(([hreflang, href]) => ({ hreflang, href }));
}

export default function Checker() {
  const ids = { url: useId(), keep: useId(), links: useId(), lighthouse: useId(), manual: useId(), paste: useId() };
  const [phase, setPhase] = useState<Phase>("idle");
  const [url, setUrl] = useState("");
  const [keepTerms, setKeepTerms] = useState("");
  const [checkLinks, setCheckLinks] = useState(false);
  const [lighthouse, setLighthouse] = useState(false);
  const [sourceLighthouse, setSourceLighthouse] = useState<LighthouseResult | undefined>();
  const [savedSchedule, setSavedSchedule] = useState<Schedule | null>(null);
  const [manual, setManual] = useState("");
  const [source, setSource] = useState<PageFacts | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [sourceBlocked, setSourceBlocked] = useState(false);
  const [sourceHtml, setSourceHtml] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState("");
  const [pages, setPages] = useState<FetchedPage[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const chooseHeading = useRef<HTMLHeadingElement>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  // Set when a bookmark or email link opened the page: the languages to pick before
  // the check runs by itself.
  const auto = useRef<{ langs: string[] } | null>(null);

  // A bookmark or an email button opens the checker with the check in the address
  // (?url=...&langs=...), so fill in the settings and run the same check again.
  useEffect(() => {
    const link = fromQuery(window.location.search);
    if (!link) return;
    // After the first render, so the static HTML and the first client render match.
    queueMicrotask(() => {
      setUrl(link.url);
      setKeepTerms(link.keepTerms.join(", "));
      setCheckLinks(link.checkLinks);
      setLighthouse(link.lighthouse && !!PSI_KEY);
      setManual(link.manual);
      auto.current = { langs: link.langs };
      void findPage(link.url, link.manual);
    });
    // Runs once, on the first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When the page and its languages are found for a bookmark or email link, run the check.
  useEffect(() => {
    if (phase !== "choosing" || !auto.current) return;
    auto.current = null;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const options = () => ({ keepTerms: keepTerms.split(",").map((t) => t.trim()).filter(Boolean) });

  // Alternates to offer: the source's own hreflang links plus any added by hand.
  const alternates = (facts: PageFacts | null, manualText = manual): Alternate[] => {
    const seen = new Set<string>();
    return [...(facts?.alternates ?? []), ...parseManual(manualText)].filter((a) => {
      const key = `${a.hreflang.toLowerCase()} ${a.href}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  const choosable = (facts: PageFacts | null, manualText = manual) =>
    alternates(facts, manualText).filter((a) => !facts || !sameUrl(a.href, facts.url));

  function acceptSource(facts: PageFacts, manualText = manual) {
    setSource(facts);
    const offered = choosable(facts, manualText).map((a) => a.hreflang);
    // A bookmark or email link names its languages; any the page no longer lists are skipped.
    const asked = new Set(auto.current?.langs.map((l) => l.toLowerCase()) ?? []);
    const wanted = offered.filter((l) => asked.has(l.toLowerCase()));
    setSelected(new Set(wanted.length ? wanted : offered));
    setPhase("choosing");
    setStatus(`Found ${facts.alternates.length} hreflang links on the page.`);
    requestAnimationFrame(() => chooseHeading.current?.focus());
  }

  async function find(event: React.FormEvent) {
    event.preventDefault();
    auto.current = null;
    await findPage(url);
  }

  async function findPage(target: string, manualText = manual) {
    setPhase("finding");
    setSourceError(null);
    setSourceBlocked(false);
    setReport(null);
    setStatus("Loading the page…");
    const typed = normalizeUrl(target);
    let result = await loadPage(typed);
    // Some sites answer only on www, so try that before giving up on "example.com".
    const www = withWww(typed);
    if (!result.facts && !result.blocked && www) {
      const second = await loadPage(www);
      if (second.facts) result = second;
    }
    if (!result.facts) {
      auto.current = null;
      setSourceError(result.error ?? "The page could not be loaded.");
      setSourceBlocked(!!result.blocked);
      setPhase("idle");
      setStatus(result.error ?? "The page could not be loaded.");
      return;
    }
    acceptSource(result.facts, manualText);
  }

  function applyPastedSource() {
    if (!sourceHtml.trim()) return;
    acceptSource(pastedPage(sourceHtml, normalizeUrl(url)));
    setSourceError(null);
  }

  async function run() {
    if (!source) return;
    const all = alternates(source);
    const offered = choosable(source);
    const list = offered.filter((a) => selected.has(a.hreflang));
    // Put the check in the address bar, so a bookmark or a shared link runs it again.
    const langs = list.length === offered.length ? [] : list.map((a) => a.hreflang);
    window.history.replaceState(null, "", toQuery({ url: source.url, langs, keepTerms: options().keepTerms, checkLinks, lighthouse, manual }));
    // The source keeps the alternates added by hand, so the checks know about them.
    const fullSource: PageFacts = { ...source, alternates: all };
    setPhase("checking");
    let done = 0;
    setStatus(`Checking ${list.length} pages…`);
    // Lighthouse runs on Google's servers, about 20 seconds a page, 4 at a time.
    const lighthouseRuns = lighthouse && PSI_KEY ? pool([source.url, ...list.map((a) => a.href)], 4, (u) => runLighthouse(u, PSI_KEY)) : null;
    const fetched = await pool(list, 3, async (alt) => {
      const result = await loadPage(alt.href, alt.hreflang);
      const page: FetchedPage = { hreflang: alt.hreflang, url: alt.href, facts: result.facts, error: result.error };
      if (result.facts && checkLinks) {
        const links = result.facts.links.slice(0, LINKS_PER_PAGE);
        const statuses = await pool(links, 4, (link) => linkStatus(link));
        page.linkStatuses = Object.fromEntries(links.map((link, i) => [link, statuses[i]]));
      }
      done++;
      setStatus(`Checked ${done} of ${list.length}: ${displayName(alt.hreflang)}.`);
      return page;
    });
    let sourceLh: LighthouseResult | undefined;
    if (lighthouseRuns) {
      setStatus(`Waiting for Lighthouse on ${plural(list.length + 1, "page", "pages")}. This takes about 20 seconds a page.`);
      const results = await lighthouseRuns;
      sourceLh = results[0];
      fetched.forEach((page, i) => (page.lighthouse = results[i + 1]));
    }
    setSourceLighthouse(sourceLh);
    setPages(fetched);
    const built = buildReport(fullSource, fetched, options(), sourceLh);
    setSource(fullSource);
    setReport(built);
    setPhase("done");
    const issues = built.locales.reduce((n, l) => n + l.issues.length, built.sourceIssues.length);
    setStatus(`Done. Found ${plural(issues, "issue", "issues")} on ${plural(fetched.length + 1, "page", "pages")}.`);
    requestAnimationFrame(() => resultsHeading.current?.focus());
  }

  function pasteLocale(hreflang: string, html: string) {
    if (!source) return;
    const next = pages.map((p) => (p.hreflang === hreflang ? { ...p, facts: pastedPage(html, p.url), error: undefined } : p));
    setPages(next);
    setReport(buildReport(source, next, options(), sourceLighthouse));
    setStatus(`Checked the pasted HTML for ${displayName(hreflang)}.`);
  }

  async function schedule(frequency: "daily" | "weekly", email: string): Promise<string> {
    if (!source) return "Run a check first.";
    const result = await saveSchedule({ url: source.url, keepTerms: options().keepTerms, checkLinks, lighthouse, frequency, email });
    if (result.error) return result.error;
    if (result.schedule) setSavedSchedule(result.schedule);
    const when = frequency === "daily" ? "every morning" : "every Monday morning";
    if (result.schedule && result.schedule.confirmed === false) {
      return `Saved. Cloudflare sent a confirmation email to ${email}. Click its link, and reports start ${when}.`;
    }
    return result.replaced
      ? `Updated. This page was already saved, so it now emails ${when} with these settings.`
      : `Saved. You will get this report by email ${when}. It is listed under Email reports at the bottom of the page.`;
  }

  function reset() {
    window.history.replaceState(null, "", window.location.pathname);
    setPhase("idle");
    setSource(null);
    setReport(null);
    setPages([]);
    setStatus("");
  }

  const toggle = (hreflang: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(hreflang)) next.delete(hreflang);
      else next.add(hreflang);
      return next;
    });

  const offer = choosable(source);
  const busy = phase === "finding" || phase === "checking";

  return (
    <>
      <form className="form" onSubmit={find} aria-describedby={sourceError ? `${ids.url}-error` : undefined}>
        <div className="field">
          <label htmlFor={ids.url}>Page to check</label>
          <p className="field__hint" id={`${ids.url}-hint`}>
            The page in its main language, for example your US home page. You can type just the address, like example.com. The checker reads its hreflang links to find the other versions.
          </p>
          <input
            id={ids.url}
            type="text"
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            required
            placeholder="example.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-describedby={`${ids.url}-hint`}
            aria-invalid={sourceError ? true : undefined}
          />
          {sourceError && (
            <p className="field__error" id={`${ids.url}-error`}>
              {sourceError}
            </p>
          )}
        </div>

        <div className="field">
          <label htmlFor={ids.keep}>Words that are never translated (optional)</label>
          <p className="field__hint" id={`${ids.keep}-hint`}>
            Brand and product names, separated by commas. Text made only of these words is not reported as untranslated.
          </p>
          <input id={ids.keep} type="text" value={keepTerms} onChange={(e) => setKeepTerms(e.target.value)} aria-describedby={`${ids.keep}-hint`} />
        </div>

        <div className="field field--check">
          <input id={ids.links} type="checkbox" checked={checkLinks} onChange={(e) => setCheckLinks(e.target.checked)} />
          <label htmlFor={ids.links}>Also check up to {LINKS_PER_PAGE} links on each page for errors (slower)</label>
        </div>

        {PSI_KEY && (
          <div className="field field--check">
            <input id={ids.lighthouse} type="checkbox" checked={lighthouse} onChange={(e) => setLighthouse(e.target.checked)} />
            <label htmlFor={ids.lighthouse}>
              Also run Google Lighthouse on each page for speed and accessibility scores (about 20 seconds a page)
            </label>
          </div>
        )}

        <details className="field disclosure">
          <summary>Add pages by hand</summary>
          <label htmlFor={ids.manual}>One page per line: a language code, a space, and the URL</label>
          <textarea
            id={ids.manual}
            rows={4}
            placeholder={"fr-fr https://www.example.com/fr-fr/\nde-de https://www.example.com/de-de/"}
            value={manual}
            onChange={(e) => setManual(e.target.value)}
          />
        </details>

        <div className="actions">
          <button type="submit" className="button button--primary" disabled={busy}>
            {phase === "finding" ? "Loading…" : "Find language versions"}
          </button>
          {phase !== "idle" && (
            <button type="button" className="button button--secondary" onClick={reset} disabled={busy}>
              Start over
            </button>
          )}
        </div>

        {sourceBlocked && (
          <div className="field paste">
            <label htmlFor={ids.paste}>Paste the page&apos;s HTML</label>
            <p className="field__hint">
              Open the page in your browser, choose View Page Source, copy everything, and paste it here.
            </p>
            <textarea id={ids.paste} rows={6} value={sourceHtml} onChange={(e) => setSourceHtml(e.target.value)} />
            <button type="button" className="button button--secondary" onClick={applyPastedSource}>
              Use pasted HTML
            </button>
          </div>
        )}
      </form>

      <p className="status" role="status" aria-live="polite">
        {status}
      </p>

      {source && phase !== "idle" && (
        <section className="block" aria-labelledby="choose-title">
          <h2 id="choose-title" ref={chooseHeading} tabIndex={-1}>
            Language versions
          </h2>
          <p className="muted">
            Source: <a href={source.url}>{source.url}</a> ({source.lang ?? "no lang attribute"})
          </p>
          {offer.length === 0 ? (
            <p>
              The page has no hreflang links to other versions. Add pages by hand above, then find language versions again.
            </p>
          ) : (
            <fieldset className="choices" disabled={busy}>
              <legend>Choose the versions to compare with the source</legend>
              <div className="choices__all">
                <button type="button" className="link-button" onClick={() => setSelected(new Set(offer.map((a) => a.hreflang)))}>
                  Select all
                </button>
                <button type="button" className="link-button" onClick={() => setSelected(new Set())}>
                  Select none
                </button>
              </div>
              <ul className="choices__list">
                {offer.map((alt) => {
                  const id = `alt-${alt.hreflang}`;
                  return (
                    <li key={`${alt.hreflang}-${alt.href}`}>
                      <input id={id} type="checkbox" checked={selected.has(alt.hreflang)} onChange={() => toggle(alt.hreflang)} />
                      <label htmlFor={id}>
                        <span className="choices__name">{displayName(alt.hreflang)}</span>{" "}
                        <code>{alt.hreflang}</code>
                        <span className="choices__url">{alt.href}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="button button--primary" onClick={run} disabled={busy || selected.size === 0}>
                {phase === "checking" ? "Checking…" : `Check ${selected.size} ${selected.size === 1 ? "page" : "pages"}`}
              </button>
            </fieldset>
          )}
        </section>
      )}

      {report && <Results report={report} headingRef={resultsHeading} onPaste={pasteLocale} onSchedule={schedule} />}

      <Schedules saved={savedSchedule} />
    </>
  );
}
