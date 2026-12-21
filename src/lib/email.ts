// src/lib/email.ts
// Builds the Morning Readout email from one or more reports. Email clients
// ignore stylesheets, so the HTML uses inline styles and tables. The colors
// match the app's dark theme.

import { displayName } from "./locales";
import { CHECK_LABELS, countBySeverity } from "./report";
import { toQuery } from "./share";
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
  /** The schedule's settings, so "Open this page in the checker" runs the same check. */
  settings?: { keepTerms: string[]; checkLinks: boolean; lighthouse: boolean };
}

/** The checker link for a report: it opens the page and runs the same check. */
export const openLink = (s: EmailSection) => `${APP_URL}${toQuery({ url: s.report.source.url, ...s.settings })}`;

/**
 * A stable key for an issue, so two runs can be compared. Lighthouse problems
 * carry a measured number ("Speed Index: 6.4 s") that changes on every run:
 * the key leaves the numbers out, so the same slow page is not new each day.
 */
export function fingerprint(where: string, issue: Issue): string {
  return stableKey([where, issue.check, issue.message, issue.detail ?? ""].join("|"));
}

/** Leaves the numbers out of a Lighthouse key. Also reads keys saved before this rule. */
export function stableKey(key: string): string {
  const [, check = ""] = key.split("|", 2);
  return check.startsWith("lighthouse-") ? key.replace(/\d+(?:[.,]\d+)?/g, "#") : key;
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
// No Roboto: a machine with only an italic Roboto installed shows the whole email in italics.
const font = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
// Gmail turns anything that looks like a web address into a link in its own blue.
// Real links in the email's own colors keep that from happening.
const linkify = (text: string, color: string) =>
  esc(text).replace(/https?:\/\/[^\s<>"')]+/g, (u) => `<a href="${u}" style="color:${color};text-decoration:underline">${u}</a>`);
const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const whereName = (where: string) => (where === "source" ? "Source page" : `${displayName(where)} (${where})`);
const SEVERITY_ORDER: Record<string, number> = { error: 0, warning: 1, notice: 2 };
/** The most problems one page's section lists, new ones first. */
export const LISTED = 20;

/** One problem, with every page it was found on. */
export interface IssueGroup {
  issue: Issue;
  /** The message, with a range when the measured number differs by page. */
  message: string;
  wheres: string[];
}

const NUMBER = /\d[\d,]*(?:\.\d+)?/;
// Lighthouse problems group by message alone, numbers left out. Other problems also need
// the same detail: two different untranslated strings are two problems.
const groupKey = (issue: Issue) =>
  issue.check.startsWith("lighthouse-")
    ? `${issue.severity}|${issue.check}|${issue.message.replace(new RegExp(NUMBER.source, "g"), "#")}`
    : `${issue.severity}|${issue.check}|${issue.message}|${issue.detail ?? ""}`;

/** Puts the same problem on several pages into one group, in first-seen order. */
export function groupIssues(items: Array<{ where: string; issue: Issue }>): IssueGroup[] {
  const groups = new Map<string, { issue: Issue; messages: string[]; wheres: string[] }>();
  for (const { where, issue } of items) {
    const key = groupKey(issue);
    const group = groups.get(key) ?? { issue, messages: [], wheres: [] };
    group.messages.push(issue.message);
    if (!group.wheres.includes(where)) group.wheres.push(where);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ issue, messages, wheres }) => {
    const values = messages.map((m) => m.match(NUMBER)?.[0]).filter((v): v is string => !!v);
    const nums = values.map((v) => Number(v.replace(/,/g, "")));
    if (new Set(messages).size < 2 || nums.length !== messages.length) return { issue, message: issue.message, wheres };
    const low = values[nums.indexOf(Math.min(...nums))];
    const high = values[nums.indexOf(Math.max(...nums))];
    return { issue, message: issue.message.replace(NUMBER, low === high ? low : `${low} to ${high}`), wheres };
  });
}

/** The problems a section lists: every new one first, then the ones still open, worst first, up to LISTED. */
export function listedIssues(s: EmailSection): { fresh: IssueGroup[]; open: IssueGroup[]; more: number } {
  const bySeverity = (a: { issue: Issue }, b: { issue: Issue }) => SEVERITY_ORDER[a.issue.severity] - SEVERITY_ORDER[b.issue.severity];
  const newKeys = new Set(s.newIssues.map(({ where, issue }) => fingerprint(where, issue)));
  const freshAll = s.firstRun ? [] : groupIssues(s.newIssues).sort(bySeverity);
  const openAll = groupIssues(allIssues(s.report).filter(({ where, issue }) => !newKeys.has(fingerprint(where, issue)))).sort(bySeverity);
  const fresh = freshAll.slice(0, LISTED);
  const open = openAll.slice(0, LISTED - fresh.length);
  return { fresh, open, more: freshAll.length + openAll.length - fresh.length - open.length };
}

/** The page an issue was found on. */
const pageUrl = (report: Report, where: string) => (where === "source" ? report.source.url : (report.locales.find((l) => l.hreflang === where)?.url ?? report.source.url));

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
  const { fresh, open: still, more } = listedIssues(s);
  const pages = (wheres: string[]) => {
    const shown = wheres.slice(0, 4).map((w) => `<a href="${esc(pageUrl(r, w))}" style="color:${C.accent}">${esc(whereName(w))}</a>`);
    return `${shown.join(", ")}${wheres.length > 4 ? ` and ${n(wheres.length - 4, "more page", "more pages")}` : ""}`;
  };
  const item = ({ issue, message, wheres }: IssueGroup) =>
    `<li style="margin-bottom:10px"><span style="color:${issue.severity === "error" ? C.error : issue.severity === "warning" ? C.warning : C.notice};font-weight:600">${issue.severity === "error" ? "Error" : issue.severity === "warning" ? "Warning" : "Notice"}.</span> ${esc(CHECK_LABELS[issue.check])}: ${linkify(message, C.accent)}${issue.detail ? `<br><span style="color:${C.muted};font-family:Menlo,Consolas,monospace;font-size:12px;word-break:break-all">${linkify(issue.detail.split("\n")[0].slice(0, 160), C.muted)}</span>` : ""}<br><span style="color:${C.muted};font-size:13px">On ${pages(wheres)}</span></li>`;
  const list = (title: string, items: IssueGroup[]) =>
    items.length
      ? `<p style="margin:20px 0 8px;${font};font-size:15px;font-weight:600;color:${C.text}">${title}</p>
<ul style="margin:0;padding-left:20px;${font};font-size:14px;line-height:1.5;color:${C.text}">${items.map(item).join("")}</ul>`
      : "";
  const newList = `${list("New since the last report", fresh)}${list(s.firstRun ? "Problems found" : "Still open", still)}${more > 0 ? `<p style="${font};font-size:13px;color:${C.muted}">${n(more, "more problem is", "more problems are")} in the full report.</p>` : ""}`;
  const open = openLink(s);
  return `<tr><td style="padding:24px;background:${C.surface};border:1px solid ${C.line};border-radius:8px">
<p style="margin:0;${font};font-size:18px;font-weight:600;word-break:break-all"><a href="${esc(open)}" style="color:${C.accent};text-decoration:underline">${esc(r.source.url)}</a></p>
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
    `${n(r.locales.length + 1, "page", "pages")}: ${n(total.error, "error", "errors")}, ${n(total.warning, "warning", "warnings")}, ${n(total.notice, "notice", "notices")}.`,
    s.firstRun ? "First report for this page." : `${s.newIssues.length} new, ${s.fixedCount} fixed since the last report.`,
    ...(() => {
      const { fresh, open, more } = listedIssues(s);
      const line = ({ issue, message, wheres }: IssueGroup) =>
        `- ${issue.severity}: ${CHECK_LABELS[issue.check]}: ${message}\n  On ${wheres.map((w) => `${whereName(w)} (${pageUrl(r, w)})`).join(", ")}`;
      return [
        ...(fresh.length ? ["", "New since the last report:", ...fresh.map(line)] : []),
        ...(open.length ? ["", s.firstRun ? "Problems found:" : "Still open:", ...open.map(line)] : []),
        ...(more > 0 ? [`${more} more in the full report.`] : []),
        "",
      ];
    })(),
    openLink(s),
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
