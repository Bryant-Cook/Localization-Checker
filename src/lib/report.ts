// src/lib/report.ts
// Builds a report from fetched pages, and exports it as CSV or Markdown
// (for pasting into a ticket).

import { brokenLinkIssues, checkLocale, checkSource, lighthouseIssues } from "./checks";
import { displayName } from "./locales";
import type { CheckId, Issue, LighthouseResult, LocaleReport, PageFacts, Report, Severity } from "./types";
import type { CheckOptions } from "./checks";

export const CHECK_LABELS: Record<CheckId, string> = {
  reachable: "Page loads",
  redirect: "Redirects",
  "html-lang": "Page language",
  "hreflang-return": "hreflang return links",
  "hreflang-self": "hreflang self link",
  "hreflang-set": "hreflang set",
  "x-default": "x-default",
  canonical: "Canonical link",
  "untranslated-text": "Untranslated text",
  "wrong-language": "Wrong language",
  "untranslated-meta": "Untranslated title or description",
  "missing-meta": "Missing title or description",
  "alt-missing": "Missing alt text",
  "alt-untranslated": "Untranslated alt text",
  currency: "Currency",
  "number-format": "Number format",
  "cross-locale-link": "Links to another locale",
  "broken-link": "Broken links",
  "a11y-names": "Missing names and labels",
  "a11y-headings": "Headings",
  "a11y-ids": "Duplicate ids",
  "a11y-zoom": "Zoom blocked",
  "image-size": "Images without a size",
  "lighthouse-performance": "Lighthouse performance",
  "lighthouse-accessibility": "Lighthouse accessibility",
};

/** The report grid's columns. Each one groups related checks. */
export const COLUMNS: { id: string; label: string; checks: CheckId[] }[] = [
  { id: "loads", label: "Loads", checks: ["reachable", "redirect", "broken-link"] },
  { id: "lang", label: "Page language", checks: ["html-lang", "wrong-language"] },
  { id: "hreflang", label: "hreflang", checks: ["hreflang-return", "hreflang-self", "hreflang-set", "x-default"] },
  { id: "canonical", label: "Canonical", checks: ["canonical"] },
  { id: "text", label: "Text", checks: ["untranslated-text", "untranslated-meta", "missing-meta"] },
  { id: "alt", label: "Alt text", checks: ["alt-missing", "alt-untranslated"] },
  { id: "prices", label: "Prices", checks: ["currency", "number-format"] },
  { id: "links", label: "Wrong-country links", checks: ["cross-locale-link"] },
  { id: "a11y", label: "Accessibility", checks: ["a11y-names", "a11y-headings", "a11y-ids", "a11y-zoom", "lighthouse-accessibility"] },
  { id: "perf", label: "Performance", checks: ["image-size", "lighthouse-performance"] },
];

/** The worst severity in a list, or null when the list is empty. */
export function worstSeverity(issues: Issue[]): Severity | null {
  for (const s of ["error", "warning", "notice"] as Severity[]) if (issues.some((i) => i.severity === s)) return s;
  return null;
}

const ORDER: Severity[] = ["error", "warning", "notice"];

export function sortIssues(issues: Issue[]): Issue[] {
  return [...issues].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
}

export function countBySeverity(issues: Issue[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { error: 0, warning: 0, notice: 0 };
  for (const issue of issues) counts[issue.severity]++;
  return counts;
}

/** Group issues by check, in severity order. */
export function groupByCheck(issues: Issue[]): Array<{ check: CheckId; issues: Issue[] }> {
  const groups = new Map<CheckId, Issue[]>();
  for (const issue of sortIssues(issues)) groups.set(issue.check, [...(groups.get(issue.check) ?? []), issue]);
  return [...groups].map(([check, list]) => ({ check, issues: list }));
}

export interface FetchedPage {
  hreflang: string;
  url: string;
  facts: PageFacts | null;
  error?: string;
  linkStatuses?: Record<string, number>;
  lighthouse?: LighthouseResult;
}

export function buildReport(source: PageFacts, pages: FetchedPage[], options: CheckOptions, sourceLighthouse?: LighthouseResult): Report {
  const locales: LocaleReport[] = pages.map((page) => {
    if (!page.facts) {
      return {
        hreflang: page.hreflang,
        url: page.url,
        facts: null,
        issues: [{ check: "reachable", severity: "error", message: page.error ?? "The page could not be loaded.", detail: page.url }],
      };
    }
    const issues = checkLocale(source, page.facts, page.hreflang, source.alternates, options);
    if (page.linkStatuses) issues.push(...brokenLinkIssues(page.linkStatuses));
    issues.push(...lighthouseIssues(page.lighthouse));
    return { hreflang: page.hreflang, url: page.url, facts: page.facts, issues: sortIssues(issues), lighthouse: page.lighthouse };
  });
  return {
    source,
    sourceIssues: sortIssues([...checkSource(source), ...lighthouseIssues(sourceLighthouse)]),
    sourceLighthouse,
    locales,
    checkedAt: new Date().toISOString(),
  };
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(report: Report): string {
  const rows = [["Locale", "URL", "Severity", "Check", "Message", "Detail"]];
  const add = (locale: string, url: string, issue: Issue) =>
    rows.push([locale, url, issue.severity, CHECK_LABELS[issue.check], issue.message, issue.detail ?? ""]);
  for (const issue of report.sourceIssues) add("source", report.source.url, issue);
  for (const locale of report.locales) for (const issue of locale.issues) add(locale.hreflang, locale.url, issue);
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

/** Markdown for one locale, ready to paste into a ticket. */
export function toMarkdown(report: Report, locale: LocaleReport): string {
  const counts = countBySeverity(locale.issues);
  const lines = [
    `## Localization issues: ${displayName(locale.hreflang)} (${locale.hreflang})`,
    "",
    `Page: ${locale.url}`,
    `Compared with: ${report.source.url}`,
    `Checked: ${report.checkedAt.slice(0, 10)}`,
    `Found: ${counts.error} errors, ${counts.warning} warnings, ${counts.notice} notices`,
    "",
  ];
  for (const group of groupByCheck(locale.issues)) {
    lines.push(`### ${CHECK_LABELS[group.check]}`, "");
    for (const issue of group.issues) {
      lines.push(`- **${issue.severity}**: ${issue.message}`);
      if (issue.detail) lines.push(`  \`${issue.detail.replace(/`/g, "'").replace(/\n/g, " | ")}\``);
    }
    lines.push("");
  }
  return lines.join("\n");
}
