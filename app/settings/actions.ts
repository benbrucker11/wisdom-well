"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseCustomInterval, type ReminderFrequency } from "@/lib/reminders";

const FREQUENCIES = new Set<string>(["WEEKLY", "BIWEEKLY", "MONTHLY", "CUSTOM", "OFF"]);

export async function setReminderFrequency(formData: FormData) {
  const { user } = await requireMember();
  const value = String(formData.get("frequency") ?? "");
  if (!FREQUENCIES.has(value)) redirect("/settings");

  let customDays: number | null = null;
  if (value === "CUSTOM") {
    customDays = parseCustomInterval(String(formData.get("customDays") ?? ""));
    if (customDays === null) redirect("/settings?error=custom-days");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      reminderFrequency: value as ReminderFrequency,
      // Keep the last custom number when switching away, so it's remembered.
      ...(customDays !== null ? { reminderIntervalDays: customDays } : {}),
    },
  });
  revalidatePath("/settings");
  redirect("/settings?saved=1");
}
