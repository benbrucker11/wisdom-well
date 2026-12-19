/**
 * Reminder cadence (Nov 2026; custom days Dec 2026) — pure, no database.
 * Email only, per person: weekly, every 2 weeks (default), monthly, every N
 * days of their choosing (2–90), or off.
 */

export type ReminderFrequency = "WEEKLY" | "BIWEEKLY" | "MONTHLY" | "CUSTOM" | "OFF";

const DAY = 86_400_000;

export const CUSTOM_INTERVAL_MIN = 2;
export const CUSTOM_INTERVAL_MAX = 90;

export const REMINDER_INTERVAL_DAYS: Record<"WEEKLY" | "BIWEEKLY" | "MONTHLY", number> = {
  WEEKLY: 7,
  BIWEEKLY: 14,
  MONTHLY: 30,
};

export const REMINDER_LABEL: Record<ReminderFrequency, string> = {
  WEEKLY: "Weekly",
  BIWEEKLY: "Every 2 weeks",
  MONTHLY: "Monthly",
  CUSTOM: "Every few days — you choose",
  OFF: "Off",
};

/** A user-entered day count, or null if it isn't a whole number from 2 to 90. */
export function parseCustomInterval(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return n >= CUSTOM_INTERVAL_MIN && n <= CUSTOM_INTERVAL_MAX ? n : null;
}

/**
 * Days between reminders, or null when none are sent. A CUSTOM setting with a
 * missing or out-of-range day count falls back to the 2-week default rather
 * than going silent.
 */
export function reminderIntervalDays(
  frequency: ReminderFrequency,
  customDays: number | null,
): number | null {
  if (frequency === "OFF") return null;
  if (frequency === "CUSTOM") {
    return customDays !== null &&
      Number.isInteger(customDays) &&
      customDays >= CUSTOM_INTERVAL_MIN &&
      customDays <= CUSTOM_INTERVAL_MAX
      ? customDays
      : REMINDER_INTERVAL_DAYS.BIWEEKLY;
  }
  return REMINDER_INTERVAL_DAYS[frequency];
}

/** "weekly", "every 2 weeks", "every 5 days" — for the email footer. */
export function describeCadence(frequency: ReminderFrequency, customDays: number | null): string {
  if (frequency === "WEEKLY") return "weekly";
  if (frequency === "BIWEEKLY") return "every 2 weeks";
  if (frequency === "MONTHLY") return "monthly";
  if (frequency === "OFF") return "never";
  return `every ${reminderIntervalDays(frequency, customDays)} days`;
}

/**
 * Due when a full interval has passed since the last reminder — or, for
 * someone never reminded, since they joined (nobody gets one on day one).
 * The daily job runs once a day, so allow half a day of slack so a reminder
 * doesn't slip a whole extra day because of when the job happened to run.
 */
export function isReminderDue(opts: {
  frequency: ReminderFrequency;
  /** Only read for CUSTOM. */
  customDays?: number | null;
  lastRemindedAt: Date | null;
  createdAt: Date;
  now: Date;
}): boolean {
  const days = reminderIntervalDays(opts.frequency, opts.customDays ?? null);
  if (days === null) return false;
  const since = (opts.lastRemindedAt ?? opts.createdAt).getTime();
  const interval = days * DAY;
  return opts.now.getTime() - since >= interval - DAY / 2;
}
