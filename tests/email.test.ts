// tests/email.test.ts
import { describe, expect, it } from "vitest";
import { buildEmail, fingerprint, groupIssues, listedIssues, stableKey, type EmailSection } from "@/lib/email";
import type { Issue, Report } from "@/lib/types";

const issue = (severity: Issue["severity"], message: string): Issue => ({ check: "html-lang", severity, message });
const report = {
  source: { url: "https://example.com/" },
  sourceIssues: [issue("notice", "Source notice"), issue("error", "Source error")],
  locales: [{ hreflang: "fr-fr", url: "https://example.com/fr/", facts: null, issues: [issue("warning", "French warning"), issue("error", "French error")] }],
  checkedAt: "2026-12-20T00:00:00Z",
} as unknown as Report;

describe("email problem list", () => {
  it("lists every problem, worst first, on a first report", () => {
    const s: EmailSection = { report, newIssues: [], fixedCount: 0, firstRun: true };
    const { fresh, open, more } = listedIssues(s);
    expect(fresh).toEqual([]);
    expect(open.map((x) => x.issue.message)).toEqual(["Source error", "French error", "French warning", "Source notice"]);
    expect(more).toBe(0);
    const { html, text } = buildEmail([s]);
    expect(html).toContain("Problems found");
    expect(html).toContain('href="https://example.com/fr/"');
    expect(text).toContain("French (France) (fr-fr) (https://example.com/fr/)");
  });
  it("puts new problems first, then the ones still open", () => {
    const newIssues = [{ where: "fr-fr", issue: report.locales[0].issues[0] }];
    const s: EmailSection = { report, newIssues, fixedCount: 1, firstRun: false };
    const { fresh, open } = listedIssues(s);
    expect(fresh.map((x) => x.issue.message)).toEqual(["French warning"]);
    expect(open.map((x) => x.issue.message)).toEqual(["Source error", "French error", "Source notice"]);
    expect(open.some((x) => x.issue.message === "French warning")).toBe(false);
    const { html } = buildEmail([s]);
    expect(html.indexOf("New since the last report")).toBeLessThan(html.indexOf("Still open"));
    expect(html).not.toContain("Roboto");
  });
});

describe("comparing runs", () => {
  it("treats a Lighthouse problem with a new number as the same problem", () => {
    const a = fingerprint("fr-fr", { check: "lighthouse-performance", severity: "error", message: "Speed Index: 6.4 s" });
    const b = fingerprint("fr-fr", { check: "lighthouse-performance", severity: "error", message: "Speed Index: 7.1 s" });
    expect(a).toBe(b);
    expect(stableKey("fr-fr|lighthouse-performance|Speed Index: 6.4 s|")).toBe(a);
    const c = fingerprint("fr-fr", { check: "html-lang", severity: "error", message: "Says 2 languages" });
    expect(c).toContain("2");
  });
});

describe("grouping", () => {
  it("joins the same problem across pages, with a range for measured numbers", () => {
    const lcp = (v: string): Issue => ({ check: "lighthouse-performance", severity: "error", message: `Largest Contentful Paint: ${v} s` });
    const groups = groupIssues([
      { where: "source", issue: lcp("5.9") },
      { where: "fr-fr", issue: lcp("8.2") },
      { where: "de-de", issue: lcp("4.7") },
      { where: "source", issue: issue("error", "2 links have no text") },
      { where: "fr-fr", issue: issue("error", "2 links have no text") },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ message: "Largest Contentful Paint: 4.7 to 8.2 s", wheres: ["source", "fr-fr", "de-de"] });
    expect(groups[1]).toMatchObject({ message: "2 links have no text", wheres: ["source", "fr-fr"] });
  });
});

describe("check links", () => {
  it("round-trips a check through the address", async () => {
    const { toQuery, fromQuery } = await import("../src/lib/share");
    const q = toQuery({ url: "https://www.lee.com/us/en_US/home", langs: ["en-GB", "fr-FR"], keepTerms: ["Lee", "Wrangler"], checkLinks: true, lighthouse: false, manual: "de-DE https://www.lee.com/de" });
    expect(fromQuery(q)).toEqual({ url: "https://www.lee.com/us/en_US/home", langs: ["en-GB", "fr-FR"], keepTerms: ["Lee", "Wrangler"], checkLinks: true, lighthouse: false, manual: "de-DE https://www.lee.com/de" });
    expect(fromQuery("?foo=1")).toBeNull();
    expect(toQuery({ url: "https://a.com/" })).toBe("?url=https%3A%2F%2Fa.com%2F");
  });
});
