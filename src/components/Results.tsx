"use client";
// src/components/Results.tsx
// The report: a summary table, then one section per language version with
// issues grouped by check. Severity is always shown as text, not color alone.

import { useId, useState, type RefObject } from "react";
import { displayName } from "@/lib/locales";
import { CHECK_LABELS, countBySeverity, groupByCheck, toCsv, toMarkdown } from "@/lib/report";
import type { CheckId, Issue, LocaleReport, Report, Severity } from "@/lib/types";

interface Props {
  report: Report;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onPaste: (hreflang: string, html: string) => void;
}

const SEVERITY_LABEL: Record<Severity, string> = { error: "Error", warning: "Warning", notice: "Notice" };

// The proof mark each check puts on its quoted text: underline what needs
// translating, strike what is wrong, and put a caret where something is missing.
const MARK: Partial<Record<CheckId, "underline" | "strike" | "caret">> = {
  "untranslated-text": "underline",
  "wrong-language": "underline",
  "untranslated-meta": "underline",
  "alt-untranslated": "underline",
  currency: "strike",
  "number-format": "strike",
  "broken-link": "strike",
  "cross-locale-link": "strike",
  "alt-missing": "caret",
  "hreflang-return": "caret",
  "hreflang-self": "caret",
  "hreflang-set": "caret",
};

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

function IssueList({ issues }: { issues: Issue[] }) {
  return (
    <ul className="issues">
      {issues.map((issue, i) => (
        <li key={i} className={`issue issue--${issue.severity}`}>
          <span className={`badge badge--${issue.severity}`}>{SEVERITY_LABEL[issue.severity]}</span>
          <span className="issue__message">{issue.message}</span>
          {issue.detail && <code className={`issue__detail issue__detail--${MARK[issue.check] ?? "plain"}`}>{issue.detail}</code>}
        </li>
      ))}
    </ul>
  );
}

function Groups({ issues }: { issues: Issue[] }) {
  if (!issues.length) return <p className="clean">No issues found.</p>;
  return (
    <div className="groups">
      {groupByCheck(issues).map((group) => {
        const counts = countBySeverity(group.issues);
        return (
          <details key={group.check} className="group" open={counts.error > 0}>
            <summary>
              <span className="group__name">{CHECK_LABELS[group.check]}</span>
              <span className="group__count">
                {group.issues.length} {group.issues.length === 1 ? "issue" : "issues"}
              </span>
            </summary>
            <IssueList issues={group.issues} />
          </details>
        );
      })}
    </div>
  );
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

export default function Results({ report, headingRef, onPaste }: Props) {
  const [copied, setCopied] = useState("");
  const all = [...report.sourceIssues, ...report.locales.flatMap((l) => l.issues)];
  const total = countBySeverity(all);

  async function copy(locale: LocaleReport) {
    try {
      await navigator.clipboard.writeText(toMarkdown(report, locale));
      setCopied(`Copied the ${displayName(locale.hreflang)} issues as Markdown.`);
    } catch {
      setCopied("Your browser blocked the clipboard. Download the CSV instead.");
    }
  }

  return (
    <section className="results" aria-labelledby="results-title">
      <div className="results__head">
        <h2 id="results-title" ref={headingRef} tabIndex={-1}>
          Report
        </h2>
        <p className="muted">
          {total.error} errors, {total.warning} warnings, and {total.notice} notices across {report.locales.length + 1} pages.
        </p>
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
        <p className="status" role="status" aria-live="polite">
          {copied}
        </p>
      </div>

      <div className="table-wrap">
        <table className="summary">
          <caption className="visually-hidden">Issues by language version</caption>
          <thead>
            <tr>
              <th scope="col">Version</th>
              <th scope="col">Errors</th>
              <th scope="col">Warnings</th>
              <th scope="col">Notices</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                <a href="#locale-source">Source page</a>
              </th>
              <td>{countBySeverity(report.sourceIssues).error}</td>
              <td>{countBySeverity(report.sourceIssues).warning}</td>
              <td>{countBySeverity(report.sourceIssues).notice}</td>
            </tr>
            {report.locales.map((locale) => {
              const c = countBySeverity(locale.issues);
              return (
                <tr key={locale.hreflang}>
                  <th scope="row">
                    <a href={`#locale-${locale.hreflang}`}>{displayName(locale.hreflang)}</a> <code>{locale.hreflang}</code>
                  </th>
                  <td>{c.error}</td>
                  <td>{c.warning}</td>
                  <td>{c.notice}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="locale" id="locale-source" aria-labelledby="locale-source-title">
        <h3 id="locale-source-title">Source page</h3>
        <p className="locale__url">
          <a href={report.source.url}>{report.source.url}</a>
        </p>
        <Groups issues={report.sourceIssues} />
      </section>

      {report.locales.map((locale) => {
        const titleId = `locale-${locale.hreflang}-title`;
        return (
          <section key={locale.hreflang} className="locale" id={`locale-${locale.hreflang}`} aria-labelledby={titleId}>
            <div className="locale__head">
              <h3 id={titleId}>
                {displayName(locale.hreflang)} <code>{locale.hreflang}</code>
              </h3>
              <button type="button" className="button button--small" onClick={() => copy(locale)}>
                Copy as Markdown
                <span className="visually-hidden"> for {displayName(locale.hreflang)}</span>
              </button>
            </div>
            <p className="locale__url">
              <a href={locale.url}>{locale.url}</a>
            </p>
            <Groups issues={locale.issues} />
            {!locale.facts && <PasteForm locale={locale} onPaste={onPaste} />}
          </section>
        );
      })}
    </section>
  );
}
