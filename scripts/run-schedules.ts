// scripts/run-schedules.ts
// The morning run. launchd starts it every day at 6:30 AM (see
// scripts/com.morningreadout.schedules.plist). It reads the saved email
// reports from the Worker, checks each page the same way the app does, and
// asks the Worker to email the results.
//
// Pages load through the Worker (/api/page), because some sites block plain
// Node requests with a bot challenge but let Cloudflare through.
//
// Usage:
//   npx tsx scripts/run-schedules.ts            run the reports that are due today
//   npx tsx scripts/run-schedules.ts --all      run every saved report, daily or weekly
//   npx tsx scripts/run-schedules.ts --dry-run  print the email, send nothing, keep no state

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Window } from "happy-dom";
import { allIssues, buildEmail, fingerprint, stableKey, type EmailSection } from "../src/lib/email";
import { runLighthouse } from "../src/lib/lighthouse";
import { parsePage } from "../src/lib/parse";
import { buildReport, type FetchedPage } from "../src/lib/report";
import { sameUrl } from "../src/lib/checks";
import type { LighthouseResult } from "../src/lib/types";

const API = process.env.MR_API ?? "https://locale.morningreadout.com";
const CREDENTIALS = process.env.MR_CREDENTIALS ?? join(homedir(), "Documents/GitHub/Personal-Scripts/credentials.md");
const STATE_DIR = join(homedir(), ".local/state/morning-readout");
const LINKS_PER_PAGE = 25;
const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry-run");

// The parser needs a DOMParser. happy-dom provides one, and it never runs page scripts.
(globalThis as unknown as { DOMParser: unknown }).DOMParser = new Window().DOMParser;

function secret(name: string, envName: string): string {
  if (process.env[envName]) return process.env[envName]!;
  const text = existsSync(CREDENTIALS) ? readFileSync(CREDENTIALS, "utf8") : "";
  const match = text.match(new RegExp(`${name}:\\*\\*\\s*(\\S+)`));
  if (!match) throw new Error(`${name} is missing. Add it to ${CREDENTIALS} or set ${envName}.`);
  return match[1];
}

const TOKEN = secret("morningReadoutRunnerToken", "MR_TOKEN");
const PSI_KEY = secret("pagespeedApiKey", "PSI_KEY");
const HEADERS = { Authorization: `Bearer ${TOKEN}`, "X-Requested-With": "localization-checker" };

interface Schedule {
  id: string;
  url: string;
  keepTerms: string[];
  checkLinks: boolean;
  lighthouse?: boolean;
  frequency: "daily" | "weekly";
  email: string;
  stopToken?: string;
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...HEADERS, ...(init.headers ?? {}) } });
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(`${path} answered HTTP ${res.status}: ${body.error ?? "no message"}`);
  return body;
}

async function pool<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await task(items[i]);
      }
    }),
  );
  return out;
}

async function loadPage(url: string, lang?: string) {
  const query = new URLSearchParams({ url });
  if (lang) query.set("lang", lang);
  try {
    const body = await api<{ url?: string; requestedUrl?: string; status?: number; blocked?: boolean; html?: string }>(`/api/page?${query}`);
    if (body.blocked) return { facts: null, error: `The site blocked the checker with a bot challenge (HTTP ${body.status}).` };
    if (body.html === undefined) return { facts: null, error: "The page could not be loaded." };
    return { facts: parsePage(body.html, body.url ?? url, body.requestedUrl ?? url, body.status ?? 0) };
  } catch (error) {
    return { facts: null, error: (error as Error).message };
  }
}

async function check(schedule: Schedule) {
  const source = await loadPage(schedule.url);
  if (!source.facts) throw new Error(`${schedule.url}: ${source.error}`);
  const alternates = source.facts.alternates.filter((a) => !sameUrl(a.href, source.facts!.url));
  const lighthouse: Promise<LighthouseResult[]> | null = schedule.lighthouse
    ? pool([source.facts.url, ...alternates.map((a) => a.href)], 4, (u) => runLighthouse(u, PSI_KEY))
    : null;
  const pages = await pool(alternates, 3, async (alt): Promise<FetchedPage> => {
    const result = await loadPage(alt.href, alt.hreflang);
    const page: FetchedPage = { hreflang: alt.hreflang, url: alt.href, facts: result.facts, error: result.error };
    if (result.facts && schedule.checkLinks) {
      const links = result.facts.links.slice(0, LINKS_PER_PAGE);
      const statuses = await pool(links, 4, async (link) => {
        try {
          return (await api<{ status?: number }>(`/api/status?${new URLSearchParams({ url: link })}`)).status ?? 0;
        } catch {
          return 0;
        }
      });
      page.linkStatuses = Object.fromEntries(links.map((link, i) => [link, statuses[i]]));
    }
    return page;
  });
  let sourceLh: LighthouseResult | undefined;
  if (lighthouse) {
    const results = await lighthouse;
    sourceLh = results[0];
    pages.forEach((p, i) => (p.lighthouse = results[i + 1]));
  }
  return buildReport(source.facts, pages, { keepTerms: schedule.keepTerms }, sourceLh);
}

function notify(title: string, message: string) {
  try {
    execFileSync(join(homedir(), "bin/notify"), [title, message, `${API}/`]);
  } catch {
    // No notifier on this machine: the log still has the message.
  }
}

/** Lighthouse checks: measured, so they vary from run to run. */
const measured = (check: string) => check.startsWith("lighthouse-");

async function sendWithRetry(email: { to: string; subject: string; html: string; text: string }) {
  let last: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const result = await api<{ ok?: boolean; id?: string }>("/api/send-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(email),
      });
      if (result.ok) return result.id;
      last = new Error("The Worker did not confirm the send.");
    } catch (error) {
      last = error as Error;
    }
    await new Promise((r) => setTimeout(r, attempt * 5000));
  }
  throw last ?? new Error("The email was not sent.");
}

async function main() {
  const monday = new Date().getDay() === 1;
  const { schedules } = await api<{ schedules: Schedule[] }>("/api/schedules");
  const due = schedules.filter((s) => args.has("--all") || s.frequency === "daily" || monday);
  console.log(`${new Date().toISOString()} ${due.length} of ${schedules.length} reports due.`);
  if (!due.length) return;

  mkdirSync(STATE_DIR, { recursive: true });
  // One email per address, holding every report that goes there.
  const sections = new Map<string, EmailSection[]>();
  const failures: string[] = [];
  const nextState = new Map<string, string[]>();
  const stateOf = new Map<EmailSection, string>();
  for (const schedule of due) {
    try {
      const report = await check(schedule);
      const issues = allIssues(report);
      const keys = issues.map(({ where, issue }) => fingerprint(where, issue));
      const statePath = join(STATE_DIR, `${schedule.id}.json`);
      const before = existsSync(statePath) ? new Set<string>((JSON.parse(readFileSync(statePath, "utf8")) as string[]).map(stableKey)) : null;
      const now = new Set(keys);
      // Two Lighthouse problems on one page can share a key once numbers are left out.
      const uniqueKeys = [...now];
      if (!sections.has(schedule.email)) sections.set(schedule.email, []);
      sections.get(schedule.email)!.push({
        report,
        firstRun: !before,
        // Lighthouse findings come and go between runs as lab timings vary, so only the
        // page's own problems count as new or fixed. Lighthouse ones still show in the list.
        newIssues: before ? issues.filter(({ where, issue }) => !measured(issue.check) && !before.has(fingerprint(where, issue))) : [],
        fixedCount: before ? [...before].filter((k) => !measured(k.split("|", 2)[1] ?? "") && !now.has(k)).length : 0,
        settings: { keepTerms: schedule.keepTerms, checkLinks: schedule.checkLinks, lighthouse: !!schedule.lighthouse },
        stopUrl: schedule.stopToken ? `${API}/stop?${new URLSearchParams({ id: schedule.id, t: schedule.stopToken })}` : undefined,
      });
      nextState.set(statePath, uniqueKeys);
      stateOf.set(sections.get(schedule.email)!.at(-1)!, statePath);
      console.log(`Checked ${schedule.url}: ${report.locales.length + 1} pages, ${issues.length} issues.`);
    } catch (error) {
      failures.push(`${schedule.url}: ${(error as Error).message}`);
      console.error(`Failed ${schedule.url}: ${(error as Error).message}`);
    }
  }

  for (const [to, list] of sections) {
    const email = { to, ...buildEmail(list) };
    if (DRY) {
      console.log(`To: ${to}\nSubject: ${email.subject}\n\n${email.text}`);
      // EMAIL_HTML=<folder> also writes the HTML, to look at it in a browser.
      if (process.env.EMAIL_HTML) writeFileSync(join(process.env.EMAIL_HTML, `email-${sections.size > 1 ? to.replace(/\W+/g, "-") : "preview"}.html`), email.html);
      continue;
    }
    try {
      const id = await sendWithRetry(email);
      console.log(`Sent "${email.subject}" to ${to} (${id}).`);
      // Save the comparison state only after the email went out.
      for (const [path, keys] of nextState) if (list.some((s) => stateOf.get(s) === path)) writeFileSync(path, JSON.stringify(keys));
    } catch (error) {
      failures.push(`Email to ${to}: ${(error as Error).message}. If the address is new, it may not have clicked Cloudflare's confirmation link yet.`);
    }
  }
  if (failures.length) notify("Morning Readout: a check failed", failures.join(" "));
}

main().catch((error) => {
  console.error(`${new Date().toISOString()} ${(error as Error).message}`);
  notify("Morning Readout did not run", (error as Error).message);
  process.exit(1);
});
