/**
 * "Your well" (Dec 2026) — pure helpers, no database.
 *
 * The well fills with every piece of wisdom the person saves, drafts included
 * (decided: keep it simple, count everything). No levels, badges or targets —
 * decided Dec 2026: no gamified incentives. The water rises quickly for the
 * first few pieces, then ever more slowly, and never reaches the top.
 *
 * "Areas to explore" shows the 14 core buckets as an invitation — which ones
 * they've shared about, which are still open. No percentages, no "complete".
 */
import { CORE_BUCKETS } from "./prompts";

/** The water never rises above this share of the shaft. */
export const WELL_MAX_FILL = 0.92;
/** Pieces at which the water is half of WELL_MAX_FILL. */
const WELL_HALF_POINT = 10;

export interface WellState {
  total: number;
  /** How full the well looks, 0 to under WELL_MAX_FILL. */
  fill: number;
}

export function wellFill(total: number): number {
  const n = Math.max(0, Math.floor(total));
  return (WELL_MAX_FILL * n) / (n + WELL_HALF_POINT);
}

export function wellState(total: number): WellState {
  const n = Math.max(0, Math.floor(total));
  return { total: n, fill: wellFill(n) };
}

export interface BucketCoverage {
  slug: string;
  title: string;
  blurb: string;
  count: number;
}

/** Core buckets with how much this person has shared in each. */
export function bucketCoverage(promptBuckets: (string | null)[]): BucketCoverage[] {
  const counts = new Map<string, number>();
  for (const b of promptBuckets) if (b) counts.set(b, (counts.get(b) ?? 0) + 1);
  return CORE_BUCKETS.map((b) => ({
    slug: b.slug,
    title: b.title,
    blurb: b.blurb,
    count: counts.get(b.slug) ?? 0,
  }));
}
