import { describe, expect, it } from "vitest";
import { describeCadence, isReminderDue, parseCustomInterval } from "./reminders";
import { WELL_MAX_FILL, bucketCoverage, wellState } from "./well";

describe("wellState", () => {
  it("is empty at zero", () => {
    expect(wellState(0)).toEqual({ total: 0, fill: 0 });
  });

  it("rises with every piece, quickly at first and then more slowly", () => {
    let prev = 0;
    let prevStep = Infinity;
    for (let n = 1; n <= 200; n++) {
      const { fill } = wellState(n);
      const step = fill - prev;
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThan(prevStep);
      prev = fill;
      prevStep = step;
    }
  });

  it("is visibly non-empty after the first piece", () => {
    expect(wellState(1).fill).toBeGreaterThan(0.05);
  });

  it("never shows as full", () => {
    expect(wellState(1_000_000).fill).toBeLessThan(WELL_MAX_FILL);
  });
});

describe("bucketCoverage", () => {
  it("lists the 14 core buckets with counts, ignoring unknown and optional", () => {
    const cov = bucketCoverage([
      "relationships",
      "relationships",
      "faith-and-beliefs",
      "politics-and-current-events",
      null,
      "not-a-bucket",
    ]);
    expect(cov).toHaveLength(14);
    expect(cov.find((c) => c.slug === "relationships")?.count).toBe(2);
    expect(cov.find((c) => c.slug === "faith-and-beliefs")?.count).toBe(1);
    expect(cov.find((c) => c.slug === "politics-and-current-events")).toBeUndefined();
  });
});

describe("isReminderDue", () => {
  const created = new Date("2026-10-01T09:00:00Z");
  const at = (iso: string) => new Date(iso);

  it("never sends when off", () => {
    expect(
      isReminderDue({ frequency: "OFF", lastRemindedAt: null, createdAt: created, now: at("2027-01-01T00:00:00Z") }),
    ).toBe(false);
  });

  it("waits a full interval after joining", () => {
    expect(isReminderDue({ frequency: "BIWEEKLY", lastRemindedAt: null, createdAt: created, now: at("2026-10-10T09:00:00Z") })).toBe(false);
    expect(isReminderDue({ frequency: "BIWEEKLY", lastRemindedAt: null, createdAt: created, now: at("2026-10-15T09:00:00Z") })).toBe(true);
  });

  it("respects each cadence from the last reminder, with half a day of slack", () => {
    const last = at("2026-11-01T12:00:00Z");
    const due = (frequency: "WEEKLY" | "BIWEEKLY" | "MONTHLY", now: string) =>
      isReminderDue({ frequency, lastRemindedAt: last, createdAt: created, now: at(now) });
    expect(due("WEEKLY", "2026-11-07T23:00:00Z")).toBe(false);
    expect(due("WEEKLY", "2026-11-08T06:00:00Z")).toBe(true); // job ran a few hours "early"
    expect(due("BIWEEKLY", "2026-11-08T12:00:00Z")).toBe(false);
    expect(due("BIWEEKLY", "2026-11-15T12:00:00Z")).toBe(true);
    expect(due("MONTHLY", "2026-11-20T12:00:00Z")).toBe(false);
    expect(due("MONTHLY", "2026-12-01T12:00:00Z")).toBe(true);
  });

  it("uses the person's own day count for CUSTOM", () => {
    const last = at("2026-11-01T12:00:00Z");
    const due = (customDays: number | null, now: string) =>
      isReminderDue({ frequency: "CUSTOM", customDays, lastRemindedAt: last, createdAt: created, now: at(now) });
    expect(due(3, "2026-11-03T12:00:00Z")).toBe(false);
    expect(due(3, "2026-11-04T12:00:00Z")).toBe(true);
    expect(due(90, "2027-01-29T00:00:00Z")).toBe(false);
    expect(due(90, "2027-01-30T12:00:00Z")).toBe(true);
    // Missing or out-of-range falls back to every 2 weeks, never silence.
    expect(due(null, "2026-11-15T12:00:00Z")).toBe(true);
    expect(due(500, "2026-11-08T12:00:00Z")).toBe(false);
  });
});

describe("parseCustomInterval", () => {
  it("accepts whole numbers from 2 to 90 only", () => {
    expect(parseCustomInterval("2")).toBe(2);
    expect(parseCustomInterval(" 90 ")).toBe(90);
    for (const bad of ["1", "91", "0", "-5", "3.5", "", "ten", "1e1"]) {
      expect(parseCustomInterval(bad)).toBeNull();
    }
  });
});

describe("describeCadence", () => {
  it("reads naturally in the email footer", () => {
    expect(describeCadence("WEEKLY", null)).toBe("weekly");
    expect(describeCadence("CUSTOM", 5)).toBe("every 5 days");
  });
});
