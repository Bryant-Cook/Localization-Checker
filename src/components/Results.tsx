"use client";
// src/components/Results.tsx
// The report: a grid of languages by checks, then the details for the language
// you select. Each cell shows a count, and the details always name the
// severity in words, so color is never the only signal.

import { useEffect, useId, useState, type RefObject } from "react";
import { listSchedules, unlock } from "@/lib/api";
import { displayName } from "@/lib/locales";
import { COLUMNS, countBySeverity, sortIssues, toCsv, toMarkdown, worstSeverity } from "@/lib/report";
import type { Issue, LighthouseResult, LocaleReport, Report, Severity } from "@/lib/types";

interface Props {
  report: Report;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onPaste: (hreflang: string, html: string) => void;
  onSchedule: (frequency: "daily" | "weekly", email: string) => Promise<string>;
  onUnlock: () => void;
}

const SEVERITY_LABEL: Record<Severity, string> = { error: "Error", warning: "Warning", notice: "Notice" };
const SEVERITY_WORDS: Record<Severity, [string, string]> = { error: ["error", "errors"], warning: ["warning", "warnings"], notice: ["notice", "notices"] };
const SOURCE = "__source";

/** One row of the grid: the source page or a language version. */
interface Row {
  key: string;
  name: string;
  tag: string;
  url: string;
  issues: Issue[];
  locale: LocaleReport | null;
  lighthouse?: LighthouseResult;
}

function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fileStem(report: Report): string {
  let host = "site";
  try {
    host = new URL(report.source.url).hostname.replace(/^www\./, "");
  } catch {
    // keep the default
  }
  return `localization-${host}-${report.checkedAt.slice(0, 10)}`;
}

function summarize(issues: Issue[]): string {
  const c = countBySeverity(issues);
  const parts = (["error", "warning", "notice"] as Severity[]).filter((s) => c[s]).map((s) => `${c[s]} ${SEVERITY_WORDS[s][c[s] === 1 ? 0 : 1]}`);
  return parts.length ? parts.join(", ") : "No problems found";
}

function IssueRow({ issue }: { issue: Issue }) {
  return (
    <li className={`finding finding--${issue.severity}`}>
      <p className="finding__title">
        <span className="finding__severity">{SEVERITY_LABEL[issue.severity]}.</span> {issue.message}
      </p>
      {issue.detail && (
        <div className={issue.expected ? "finding__compare" : "finding__single"}>
          <div>
            {issue.expected && <p className="finding__label">Found</p>}
            <p className="finding__found">
              <mark>{issue.detail}</mark>
            </p>
          </div>
          {issue.expected && (
            <div>
              <p className="finding__label">Expected</p>
              <p className="finding__expected">{issue.expected}</p>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** Saves this check as a daily or weekly email. The owner code unlocks it in a new browser. */
function ScheduleForm({ onSchedule, owner, onUnlock }: { onSchedule: Props["onSchedule"]; owner: boolean; onUnlock: () => void }) {
  const ids = { email: useId(), when: useId(), code: useId(), hint: useId() };
  const [frequency, setFrequency] = useState<"daily" | "weekly">("daily");
  const [email, setEmail] = useState(() => (typeof window === "undefined" ? "" : (localStorage.getItem("reportEmail") ?? "")));
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    if (!owner) {
      const error = await unlock(code);
      if (error) {
        setMessage(error);
        setBusy(false);
        return;
      }
      setCode("");
      onUnlock();
    }
    localStorage.setItem("reportEmail", email.trim());
    setMessage(await onSchedule(frequency, email.trim()));
    setBusy(false);
  }

  return (
    <form className="schedule" onSubmit={submit} aria-labelledby={ids.hint}>
      <h3 className="schedule__title" id={ids.hint}>
        Email me this report
      </h3>
      <div className="schedule__row">
        <div className="schedule__field schedule__field--wide">
          <label htmlFor={ids.email}>Send to</label>
          <input id={ids.email} type="email" autoComplete="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="schedule__field">
          <label htmlFor={ids.when}>How often</label>
          <span className="select">
            <select id={ids.when} value={frequency} onChange={(e) => setFrequency(e.target.value as "daily" | "weekly")}>
              <option value="daily">Every morning</option>
              <option value="weekly">Every Monday morning</option>
            </select>
          </span>
        </div>
        {!owner && (
          <div className="schedule__field">
            <label htmlFor={ids.code}>Owner code</label>
            <input id={ids.code} type="password" autoComplete="current-password" required value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
        )}
        <button type="submit" className="button button--secondary schedule__save" disabled={busy}>
          {busy ? "Saving…" : "Save email report"}
        </button>
      </div>
      <p className="field__hint">
        A new address gets one confirmation email from Cloudflare first. Reports start after you click its link.
      </p>
      <p className="status" role="status" aria-live="polite">
        {message}
      </p>
    </form>
  );
}

function scoreText(lh: LighthouseResult | undefined): string | null {
  if (!lh) return null;
  if (lh.error) return "Lighthouse could not test this page.";
  return `Lighthouse: speed ${lh.performance ?? "?"}, accessibility ${lh.accessibility ?? "?"}`;
}

function PasteForm({ locale, onPaste }: { locale: LocaleReport; onPaste: Props["onPaste"] }) {
  const id = useId();
  const [html, setHtml] = useState("");
  return (
    <div className="paste">
      <label htmlFor={id}>Paste this page&apos;s HTML to check it anyway</label>
      <p className="field__hint">Open the page, choose View Page Source, copy everything, and paste it here.</p>
      <textarea id={id} rows={5} value={html} onChange={(e) => setHtml(e.target.value)} />
      <button type="button" className="button button--secondary" onClick={() => html.trim() && onPaste(locale.hreflang, html)}>
        Check pasted HTML
      </button>
    </div>
  );
}

export default function Results({ report, headingRef, onPaste, onSchedule, onUnlock }: Props) {
  const rows: Row[] = [
    { key: SOURCE, name: "Source page", tag: report.source.lang ?? "", url: report.source.url, issues: report.sourceIssues, locale: null, lighthouse: report.sourceLighthouse },
    ...report.locales.map((l) => ({ key: l.hreflang, name: displayName(l.hreflang), tag: l.hreflang, url: l.url, issues: l.issues, locale: l, lighthouse: l.lighthouse })),
  ];
  // Only the owner (who opened the private link) can save email reports.
  const [owner, setOwner] = useState(false);
  useEffect(() => {
    let live = true;
    listSchedules().then((list) => live && setOwner(list !== null));
    return () => {
      live = false;
    };
  }, []);
  // Open on the language with the most errors, then the most issues. Skip x-default.
  const ranked = rows
    .filter((r) => r.locale && r.tag !== "x-default" && r.issues.length)
    .sort((a, b) => countBySeverity(b.issues).error - countBySeverity(a.issues).error || b.issues.length - a.issues.length);
  const firstPick = ranked[0] ?? rows.find((r) => r.issues.length) ?? rows[0];
  const [picked, setPicked] = useState(firstPick.key);
  const [status, setStatus] = useState("");
  const detailId = useId();
  const selected = rows.find((r) => r.key === picked) ?? rows[0];

  function pick(row: Row) {
    setPicked(row.key);
    setStatus(`Showing ${row.name}: ${summarize(row.issues)}.`);
  }

  async function copy(locale: LocaleReport) {
    try {
      await navigator.clipboard.writeText(toMarkdown(report, locale));
      setStatus(`Copied the ${displayName(locale.hreflang)} issues as Markdown.`);
    } catch {
      setStatus("Your browser blocked the clipboard. Download the CSV instead.");
    }
  }

  const groups = COLUMNS.map((col) => ({ ...col, issues: sortIssues(selected.issues.filter((i) => col.checks.includes(i.check))) })).filter(
    (g) => g.issues.length,
  );

  return (
    <section className="results" aria-labelledby="results-title">
      <div className="results__head">
        <div>
          <h2 id="results-title" ref={headingRef} tabIndex={-1}>
            Report
          </h2>
          <p className="muted">
            {summarize(rows.flatMap((r) => r.issues))} on {rows.length} pages. Select a language to see its problems.
          </p>
        </div>
        <div className="actions">
          <button type="button" className="button button--secondary" onClick={() => download(`${fileStem(report)}.csv`, "text/csv", toCsv(report))}>
            Download CSV
          </button>
          <button
            type="button"
            className="button button--secondary"
            onClick={() => download(`${fileStem(report)}.json`, "application/json", JSON.stringify(report, null, 2))}
          >
            Download JSON
          </button>
        </div>
      </div>

      <ScheduleForm
        onSchedule={onSchedule}
        owner={owner}
        onUnlock={() => {
          setOwner(true);
          onUnlock();
        }}
      />

      <ul className="legend" aria-label="What the colors mean">
        <li>
          <span className="legend__swatch cell--error" aria-hidden="true" />
          Has errors
        </li>
        <li>
          <span className="legend__swatch cell--warning" aria-hidden="true" />
          Warnings only
        </li>
        <li>
          <span className="legend__swatch cell--notice" aria-hidden="true" />
          Notices only
        </li>
        <li>
          <span className="legend__swatch legend__swatch--pass" aria-hidden="true" />
          Passed
        </li>
      </ul>

      <div className="grid-wrap">
        <table className="grid">
          <caption className="visually-hidden">Issues found, by language and by check. Select a language to show its details below the table.</caption>
          <thead>
            <tr>
              <th scope="col" className="grid__lang">
                Language
              </th>
              {COLUMNS.map((col) => (
                <th key={col.id} scope="col">
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className={row.key === picked ? "is-picked" : undefined}>
                <th scope="row">
                  <button type="button" className="grid__pick" aria-pressed={row.key === picked} aria-controls={detailId} onClick={() => pick(row)}>
                    <span className="grid__name">{row.name}</span> <span className="grid__tag">{row.tag}</span>
                  </button>
                </th>
                {COLUMNS.map((col) => {
                  const issues = row.issues.filter((i) => col.checks.includes(i.check));
                  const worst = worstSeverity(issues);
                  return (
                    <td key={col.id} className={worst ? `cell--${worst}` : undefined}>
                      {worst ? (
                        <>
                          <span aria-hidden="true">{issues.length}</span>
                          <span className="visually-hidden">{summarize(issues)}</span>
                        </>
                      ) : (
                        <span className="visually-hidden">Passed</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="status" role="status" aria-live="polite">
        {status}
      </p>

      <section id={detailId} className="detail" aria-labelledby={`${detailId}-title`}>
        <div className="detail__head">
          <div>
            <h3 id={`${detailId}-title`}>
              {selected.name} <span className="detail__tag">{selected.tag}</span>
            </h3>
            <p className="detail__url">
              <a href={selected.url}>{selected.url}</a>
            </p>
          </div>
          <div className="actions">
            <p className="muted">
              {summarize(selected.issues)}
              {scoreText(selected.lighthouse) && (
                <>
                  <br />
                  {scoreText(selected.lighthouse)}
                </>
              )}
            </p>
            {selected.locale && (
              <button type="button" className="button button--small" onClick={() => copy(selected.locale!)}>
                Copy for a ticket
                <span className="visually-hidden"> ({selected.name})</span>
              </button>
            )}
          </div>
        </div>
        {groups.length === 0 && <p className="detail__clean">Every check passed for this page.</p>}
        {groups.map((g) => (
          <section key={g.id} className="detail__group" aria-labelledby={`${detailId}-${g.id}`}>
            <h4 id={`${detailId}-${g.id}`}>{g.label}</h4>
            <ul className="findings">
              {g.issues.map((issue, i) => (
                <IssueRow key={i} issue={issue} />
              ))}
            </ul>
          </section>
        ))}
        {selected.locale && !selected.locale.facts && <PasteForm locale={selected.locale} onPaste={onPaste} />}
      </section>
    </section>
  );
}
