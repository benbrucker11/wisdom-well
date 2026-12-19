"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/mail";
import {
  confirmEvent,
  decideOpenRequest,
  evaluateFamily,
  requestToOpen,
} from "@/lib/release";
import { requestOrigin } from "@/lib/request-origin";

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

/** Steward, or the still-living author of the entry the rule belongs to. */
async function assertCanConfirm(ruleId: string) {
  const { user, member } = await requireMember();
  const rule = await prisma.releaseRule.findUnique({
    where: { id: ruleId },
    include: { entry: { include: { author: true, family: true } } },
  });
  if (!rule || rule.entry.familyId !== member.familyId) redirect("/confirmations");

  const isSteward = rule.entry.family.stewardMemberId === member.id;
  const isLivingAuthor =
    rule.entry.authorMemberId === member.id && rule.entry.author.dateOfDeath == null;

  if (!isSteward && !isLivingAuthor) redirect("/confirmations?error=forbidden");
  return { user, member, rule };
}

export async function confirmEventAction(formData: FormData) {
  const ruleId = str(formData, "ruleId");
  const subjectMemberId = str(formData, "subjectMemberId");
  const { member, rule } = await assertCanConfirm(ruleId);

  const subject = await prisma.member.findFirst({
    where: { id: subjectMemberId, familyId: member.familyId },
    select: { id: true },
  });
  if (!subject) redirect("/confirmations");

  await confirmEvent({
    familyId: member.familyId,
    ruleId,
    subjectMemberId,
    confirmedByMemberId: member.id,
  });

  revalidatePath("/confirmations");
  revalidatePath(`/entries/${rule.entryId}`);
}

/**
 * DEATH_OF_AUTHOR is confirmed by recording the author's date of death
 * (spec §4). Steward only.
 */
export async function confirmAuthorDeathAction(formData: FormData) {
  const { member } = await requireMember();
  const authorMemberId = str(formData, "authorMemberId");
  const dateRaw = str(formData, "date");

  const family = await prisma.family.findUnique({
    where: { id: member.familyId },
    select: { stewardMemberId: true },
  });
  if (family?.stewardMemberId !== member.id) {
    redirect("/confirmations?error=forbidden");
  }

  const author = await prisma.member.findFirst({
    where: { id: authorMemberId, familyId: member.familyId },
  });
  if (!author) redirect("/confirmations");
  if (author.dateOfDeath == null) {
    const date = dateRaw ? new Date(dateRaw) : new Date();
    await prisma.member.update({
      where: { id: author.id },
      data: { dateOfDeath: Number.isNaN(date.getTime()) ? new Date() : date },
    });
  }

  await evaluateFamily(member.familyId);
  revalidatePath("/confirmations");
}

// --- Sealed Letters: requests to open (Dec 2026) --------------------------

async function emailMember(memberId: string | null, subject: string, lines: string[]) {
  if (!memberId) return;
  const target = await prisma.member.findUnique({
    where: { id: memberId },
    include: { user: { select: { email: true } } },
  });
  if (!target?.user?.email) return;
  try {
    await sendEmail({ to: target.user.email, subject, text: lines.join("\n") });
  } catch (err) {
    // The request is saved and shown on the page either way.
    console.error("sealed-letter email failed", err);
  }
}

/** A recipient asks to open a sealed letter meant for them. */
export async function requestToOpenAction(formData: FormData) {
  const { member } = await requireMember();
  const entryId = str(formData, "entryId");

  const result = await requestToOpen(member.familyId, member.id, entryId);
  if (!result.ok) {
    redirect(`/confirmations?error=${result.reason === "cooldown" ? "cooldown" : "request"}`);
  }

  if (result.approverMemberId) {
    const origin = await requestOrigin();
    await emailMember(result.approverMemberId, "A request to open a sealed letter", [
      `${member.givenName} ${member.familyName} has asked to open a sealed letter that is meant for them.`,
      "",
      `You can approve it, or say "not yet", on the Sealed Letters page: ${origin}/confirmations`,
    ]);
  }

  revalidatePath("/confirmations");
  redirect("/confirmations?requested=1");
}

/** The author (or steward) approves a request, or answers "Not yet". */
export async function decideOpenRequestAction(formData: FormData) {
  const { member } = await requireMember();
  const requestId = str(formData, "requestId");
  const approve = str(formData, "decision") === "approve";

  const result = await decideOpenRequest({
    familyId: member.familyId,
    deciderMemberId: member.id,
    requestId,
    approve,
  });
  if (!result.ok) redirect("/confirmations?error=decide");

  if (result.approved) {
    const origin = await requestOrigin();
    await emailMember(result.requesterMemberId, "A sealed letter has opened for you", [
      "A letter you asked to open is now waiting for you in Wisdom Well.",
      "",
      `Read it on the Wisdom page: ${origin}/entries`,
    ]);
  }

  revalidatePath("/confirmations");
  revalidatePath("/entries");
  redirect(`/confirmations?decided=${approve ? "approved" : "declined"}`);
}
