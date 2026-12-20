// src/lib/lighthouse.ts
// Runs Google Lighthouse through the PageSpeed Insights API and keeps only what
// the report needs: the two scores and the audits that failed. The browser
// calls Google directly with a key that only works on this site, and the Mac
// runner uses its own key.

import type { LighthouseAudit, LighthouseResult } from "./types";

const ENDPOINT = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
const MAX_ITEMS = 3;

interface RawAudit {
  id: string;
  title: string;
  score: number | null;
  scoreDisplayMode?: string;
  displayValue?: string;
  details?: { items?: Array<Record<string, unknown>> };
}

interface RawCategory {
  score: number | null;
  auditRefs: Array<{ id: string; group?: string }>;
}

interface RawResponse {
  lighthouseResult?: {
    runtimeError?: { message?: string };
    categories?: { performance?: RawCategory; accessibility?: RawCategory };
    audits?: Record<string, RawAudit>;
  };
  error?: { message?: string };
}

const kb = (bytes: unknown) => (typeof bytes === "number" ? `${Math.round(bytes / 1024)} KB` : "");

function itemText(item: Record<string, unknown>): string | null {
  const node = item.node as { snippet?: string; nodeLabel?: string } | undefined;
  if (node?.snippet) return node.snippet.length > 160 ? `${node.snippet.slice(0, 157)}...` : node.snippet;
  if (typeof item.url === "string" && /^https?:/.test(item.url)) {
    const size = kb(item.totalBytes);
    const saving = kb(item.wastedBytes);
    const extra = [size, saving && `${saving} could be saved`].filter(Boolean).join(", ");
    return extra ? `${item.url} (${extra})` : item.url;
  }
  return null;
}

function failing(category: RawCategory | undefined, audits: Record<string, RawAudit>): LighthouseAudit[] {
  if (!category) return [];
  const out: LighthouseAudit[] = [];
  for (const ref of category.auditRefs) {
    const audit = audits[ref.id];
    if (!audit || audit.score === null || audit.score >= 0.9 || ref.group === "hidden") continue;
    if (!["binary", "numeric", "metricSavings"].includes(audit.scoreDisplayMode ?? "")) continue;
    const items = (audit.details?.items ?? []).map(itemText).filter((t): t is string => !!t).slice(0, MAX_ITEMS);
    out.push({ id: audit.id, title: audit.title, score: audit.score, displayValue: audit.displayValue, group: ref.group, items });
  }
  return out.sort((a, b) => a.score - b.score);
}

/** Turn a PageSpeed Insights response into the parts the report uses. */
export function readLighthouse(body: RawResponse): LighthouseResult {
  const lh = body.lighthouseResult;
  if (!lh || body.error) return { performance: null, accessibility: null, failing: { performance: [], accessibility: [] }, error: body.error?.message ?? "No result." };
  if (lh.runtimeError?.message) return { performance: null, accessibility: null, failing: { performance: [], accessibility: [] }, error: lh.runtimeError.message };
  const audits = lh.audits ?? {};
  const score = (c?: RawCategory) => (c?.score === null || c?.score === undefined ? null : Math.round(c.score * 100));
  return {
    performance: score(lh.categories?.performance),
    accessibility: score(lh.categories?.accessibility),
    failing: { performance: failing(lh.categories?.performance, audits), accessibility: failing(lh.categories?.accessibility, audits) },
  };
}

/** Run Lighthouse on one URL, on a simulated phone. Takes about 20 seconds. */
export async function runLighthouse(url: string, key: string, strategy: "mobile" | "desktop" = "mobile"): Promise<LighthouseResult> {
  const query = new URLSearchParams({ url, strategy, key });
  query.append("category", "performance");
  query.append("category", "accessibility");
  query.set("fields", "lighthouseResult(runtimeError,categories,audits)");
  try {
    const res = await fetch(`${ENDPOINT}?${query}`);
    return readLighthouse((await res.json()) as RawResponse);
  } catch {
    return { performance: null, accessibility: null, failing: { performance: [], accessibility: [] }, error: "Google's PageSpeed service did not answer." };
  }
}
