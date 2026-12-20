// src/lib/email.ts
// Builds the Morning Readout email from one or more reports. Email clients
// ignore stylesheets, so the HTML uses inline styles and tables. The colors
// match the app's dark theme.

import { displayName } from "./locales";
import { CHECK_LABELS, countBySeverity } from "./report";
import type { Issue, LighthouseResult, Report } from "./types";

export const APP_URL = "https://locale.morningreadout.com/";

/** One page's run, with what changed since the last email. */
export interface EmailSection {
  report: Report;
  newIssues: Array<{ where: string; issue: Issue }>;
  fixedCount: number;
  firstRun: boolean;
  /** Link that stops this report. */
  stopUrl?: string;
}

/** A stable key for an issue, so two runs can be compared. */
export function fingerprint(where: string, issue: Issue): string {
  return [where, issue.check, issue.message, issue.detail ?? ""].join("|");
}

/** Every issue in a report, with the language it belongs to. */
export function allIssues(report: Report): Array<{ where: string; issue: Issue }> {
  return [
    ...report.sourceIssues.map((issue) => ({ where: "source", issue })),
    ...report.locales.flatMap((l) => l.issues.map((issue) => ({ where: l.hreflang, issue }))),
  ];
}

const C = {
  bg: "#10141a",
  surface: "#171d25",
  line: "#2a3340",
  text: "#e8ecf1",
  muted: "#9aa6b4",
  accent: "#8fbaff",
  error: "#ff9b7a",
  warning: "#ffcf7a",
  notice: "#9cc7ff",
  ok: "#9fe0b4",
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const font = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const whereName = (where: string) => (where === "source" ? "Source page" : `${displayName(where)} (${where})`);

function scores(lh: LighthouseResult | undefined): string {
  if (!lh || lh.error) return "";
  return `${lh.performance ?? "?"} / ${lh.accessibility ?? "?"}`;
}

function sectionHtml(s: EmailSection): string {
  const r = s.report;
  const total = countBySeverity(allIssues(r).map((x) => x.issue));
  const withLh = !!r.sourceLighthouse || r.locales.some((l) => l.lighthouse);
  const change = s.firstRun
    ? "First report for this page."
    : `${n(s.newIssues.length, "new problem", "new problems")} and ${n(s.fixedCount, "fixed problem", "fixed problems")} since the last report.`;
  const cell = `padding:8px 10px;border-bottom:1px solid ${C.line};${font};font-size:14px;color:${C.text}`;
  const head = `padding:8px 10px;border-bottom:1px solid ${C.line};${font};font-size:12px;color:${C.muted};text-align:left`;
  const row = (name: string, issues: Issue[], lh?: LighthouseResult) => {
    const c = countBySeverity(issues);
    return `<tr><td style="${cell}">${esc(name)}</td><td style="${cell};color:${c.error ? C.error : C.muted}">${c.error}</td><td style="${cell};color:${c.warning ? C.warning : C.muted}">${c.warning}</td><td style="${cell};color:${C.muted}">${c.notice}</td>${withLh ? `<td style="${cell}">${scores(lh)}</td>` : ""}</tr>`;
  };
  const rows = [row("Source page", r.sourceIssues, r.sourceLighthouse), ...r.locales.map((l) => row(`${displayName(l.hreflang)} (${l.hreflang})`, l.issues, l.lighthouse))].join("");
  const fresh = s.newIssues.slice(0, 20);
  const newList = fresh.length
    ? `<p style="margin:20px 0 8px;${font};font-size:15px;font-weight:600;color:${C.text}">New since the last report</p>
<ul style="margin:0;padding-left:20px;${font};font-size:14px;line-height:1.5;color:${C.text}">${fresh
        .map(
          ({ where, issue }) =>
            `<li style="margin-bottom:8px"><span style="color:${issue.severity === "error" ? C.error : issue.severity === "warning" ? C.warning : C.notice};font-weight:600">${issue.severity === "error" ? "Error" : issue.severity === "warning" ? "Warning" : "Notice"}.</span> ${esc(whereName(where))}, ${esc(CHECK_LABELS[issue.check])}: ${esc(issue.message)}${issue.detail ? `<br><span style="color:${C.muted};font-family:Menlo,Consolas,monospace;font-size:12px">${esc(issue.detail.split("\n")[0].slice(0, 160))}</span>` : ""}</li>`,
        )
        .join("")}</ul>${s.newIssues.length > fresh.length ? `<p style="${font};font-size:13px;color:${C.muted}">${s.newIssues.length - fresh.length} more new problems are in the full report.</p>` : ""}`
    : "";
  const open = `${APP_URL}?url=${encodeURIComponent(r.source.url)}`;
  return `<tr><td style="padding:24px;background:${C.surface};border:1px solid ${C.line};border-radius:8px">
<p style="margin:0;${font};font-size:18px;font-weight:600;color:${C.text};word-break:break-all">${esc(r.source.url)}</p>
<p style="margin:6px 0 16px;${font};font-size:14px;color:${C.muted}">${n(r.locales.length + 1, "page", "pages")}: ${n(total.error, "error", "errors")}, ${n(total.warning, "warning", "warnings")}, ${n(total.notice, "notice", "notices")}. ${esc(change)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse">
<tr><th style="${head}">Language</th><th style="${head}">Errors</th><th style="${head}">Warnings</th><th style="${head}">Notices</th>${withLh ? `<th style="${head}">Speed / access</th>` : ""}</tr>
${rows}</table>
${newList}
<p style="margin:20px 0 0;${font};font-size:14px"><a href="${esc(open)}" style="color:${C.accent}">Open this page in the checker</a>${s.stopUrl ? `<span style="color:${C.muted}">&nbsp;&nbsp;|&nbsp;&nbsp;</span><a href="${esc(s.stopUrl)}" style="color:${C.muted}">Stop these emails</a>` : ""}</p>
</td></tr><tr><td style="height:16px"></td></tr>`;
}

function sectionText(s: EmailSection): string {
  const r = s.report;
  const total = countBySeverity(allIssues(r).map((x) => x.issue));
  const lines = [
    r.source.url,
    `${r.locales.length + 1} pages: ${total.error} errors, ${total.warning} warnings, ${total.notice} notices.`,
    s.firstRun ? "First report for this page." : `${s.newIssues.length} new, ${s.fixedCount} fixed since the last report.`,
    ...s.newIssues.slice(0, 20).map(({ where, issue }) => `- ${issue.severity}: ${whereName(where)}, ${CHECK_LABELS[issue.check]}: ${issue.message}`),
    `${APP_URL}?url=${encodeURIComponent(r.source.url)}`,
    ...(s.stopUrl ? [`Stop these emails: ${s.stopUrl}`] : []),
  ];
  return lines.join("\n");
}

/** The subject, HTML, and plain text for one morning's email. */
export function buildEmail(sections: EmailSection[], date = new Date()): { subject: string; html: string; text: string } {
  const fresh = sections.reduce((sum, s) => sum + s.newIssues.length, 0);
  const errors = sections.reduce((sum, s) => sum + countBySeverity(allIssues(s.report).map((x) => x.issue)).error, 0);
  const day = date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const subject = sections.every((s) => s.firstRun)
    ? `Morning Readout: first report, ${n(errors, "error", "errors")} on ${n(sections.length, "site", "sites")}`
    : fresh > 0
      ? `Morning Readout: ${n(fresh, "new problem", "new problems")} on ${n(sections.length, "site", "sites")}`
      : `Morning Readout: no new problems (${n(errors, "error", "errors")} still open)`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:${C.bg}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:680px">
<tr><td style="padding:0 0 16px"><p style="margin:0;${font};font-size:14px;font-weight:700;color:${C.accent}">Morning Readout</p>
<p style="margin:4px 0 0;${font};font-size:24px;font-weight:600;color:${C.text}">${esc(day)}</p></td></tr>
${sections.map(sectionHtml).join("\n")}
<tr><td style="${font};font-size:12px;color:${C.muted}">You get this email because someone saved these pages in the Localization Checker with this address, and the address confirmed. Each page above has its own stop link.</td></tr>
</table></td></tr></table></body></html>`;
  const text = [`Morning Readout, ${day}`, "", ...sections.map(sectionText).flatMap((t) => [t, ""])].join("\n");
  return { subject, html, text };
}
