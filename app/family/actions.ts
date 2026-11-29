"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { RelationshipType } from "@prisma/client";
import { issueMemberInvite, requireMember } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { sendJoinDeclinedEmail } from "@/lib/mail";
import { evaluateFamily } from "@/lib/release";
import {
  readLinkRows,
  toStoredLinks,
  validateLinkRows,
} from "@/lib/relationships/new-member-links";

async function currentOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}

const RELATIONSHIP_TYPES = new Set<string>(Object.values(RelationshipType));

/**
 * Shaping the tree — adding people, inviting them, recording or removing
 * relationships, marking someone as having left — is the steward's job
 * (decided Nov 2026: steward-only for now). Everyone can still view the tree.
 */
async function requireStewardMember() {
  const ctx = await requireMember();
  if (ctx.member.family.stewardMemberId !== ctx.member.id) {
    redirect("/family?error=steward-only");
  }
  return ctx;
}

const CUSTOM_LABEL_MAX = 40;

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

/**
 * Any change to the family tree can make a role rule newly match someone (a
 * grandchild who didn't exist when the rule was written, a date of birth
 * finally recorded, a death confirmed). Re-run the release engine after each
 * one — spec §4.
 */
async function reevaluate(familyId: string) {
  try {
    await evaluateFamily(familyId);
  } catch (err) {
    console.error("evaluateFamily failed after tree change", err);
  }
}

export async function addMember(formData: FormData) {
  const { member } = await requireStewardMember();

  const givenName = str(formData, "givenName");
  const surname = str(formData, "surname");
  const dateOfBirth = str(formData, "dateOfBirth");
  const dateOfDeath = str(formData, "dateOfDeath");
  const email = str(formData, "email").toLowerCase();

  if (!givenName || !surname) return;

  // Optional relationships to people already in the tree, phrased from the
  // new person's side. Validate them all before saving anything, so a bad row
  // never leaves a half-set-up person behind.
  const familyIds = await prisma.member.findMany({
    where: { familyId: member.familyId },
    select: { id: true },
  });
  const checked = validateLinkRows(
    readLinkRows(formData.entries()),
    new Set(familyIds.map((m) => m.id)),
  );
  if (!checked.ok) redirect(`/family?error=${checked.error}`);

  const created = await prisma.$transaction(async (tx) => {
    const person = await tx.member.create({
      data: {
        familyId: member.familyId,
        givenName,
        familyName: surname,
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
        dateOfDeath: dateOfDeath ? new Date(dateOfDeath) : null,
      },
    });
    const links = toStoredLinks(person.id, checked.links);
    if (links.length) {
      await tx.relationship.createMany({
        data: links.map((l) => ({ familyId: member.familyId, ...l })),
        skipDuplicates: true,
      });
    }
    return person;
  });

  await reevaluate(member.familyId);
  revalidatePath("/family");

  if (email && email.includes("@")) {
    const result = await issueMemberInvite(created.id, email, await currentOrigin());
    redirect(result.ok ? "/family?invited=1" : `/family?inviteError=${result.reason}`);
  }
}

/** Invite (or re-invite) an existing, login-less member by email. */
export async function inviteMember(formData: FormData) {
  const { member } = await requireStewardMember();
  const memberId = str(formData, "memberId");
  const email = str(formData, "email").toLowerCase();

  const target = await prisma.member.findFirst({
    where: { id: memberId, familyId: member.familyId },
    select: { id: true },
  });
  if (!target || !email || !email.includes("@")) {
    redirect("/family?inviteError=invalid");
  }

  const result = await issueMemberInvite(memberId, email, await currentOrigin());
  redirect(result.ok ? "/family?invited=1" : `/family?inviteError=${result.reason}`);
}

export async function updateMember(formData: FormData) {
  const { member } = await requireMember();
  const id = str(formData, "id");
  const dateOfBirth = str(formData, "dateOfBirth");
  const dateOfDeath = str(formData, "dateOfDeath");

  const target = await prisma.member.findFirst({
    where: { id, familyId: member.familyId },
    select: { id: true },
  });
  if (!target) return;
  // The steward can correct anyone; everyone else can correct only themselves.
  const isSteward = member.family.stewardMemberId === member.id;
  if (!isSteward && id !== member.id) redirect("/family?error=steward-only");

  await prisma.member.update({
    where: { id },
    data: {
      dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
      dateOfDeath: dateOfDeath ? new Date(dateOfDeath) : null,
    },
  });

  await reevaluate(member.familyId);
  revalidatePath("/family");
}

const PARENT_KINDS = new Set(["BIOLOGICAL", "ADOPTIVE", "STEP", "GUARDIAN"]);

export async function setMemberStatus(formData: FormData) {
  const { member } = await requireStewardMember();
  const id = str(formData, "id");
  const status = str(formData, "status") === "DEPARTED" ? "DEPARTED" : "ACTIVE";

  const target = await prisma.member.findFirst({
    where: { id, familyId: member.familyId },
    select: { id: true, userId: true },
  });
  if (!target) return;
  // A family always needs its steward present.
  if (status === "DEPARTED" && member.family.stewardMemberId === id) {
    redirect("/family?error=steward-departed");
  }

  await prisma.member.update({
    where: { id },
    data: {
      status,
      departedAt: status === "DEPARTED" ? new Date() : null,
    },
  });
  await reevaluate(member.familyId);
  revalidatePath("/family");
}

export async function addRelationship(formData: FormData) {
  const { member } = await requireStewardMember();

  let fromMemberId = str(formData, "fromMemberId");
  let toMemberId = str(formData, "toMemberId");
  let type = str(formData, "type");
  const parentKindRaw = str(formData, "parentKind");
  const customLabel = str(formData, "customLabel").slice(0, CUSTOM_LABEL_MAX);

  // "A is a child of B" is stored as "B is a parent of A" — PARENT_OF stays the
  // single source of truth for lineage, so the engines don't change.
  if (type === "CHILD_OF") {
    [fromMemberId, toMemberId] = [toMemberId, fromMemberId];
    type = "PARENT_OF";
  }

  if (!fromMemberId || !toMemberId || fromMemberId === toMemberId) return;
  if (!RELATIONSHIP_TYPES.has(type)) return;
  if (type === "CUSTOM" && !customLabel) redirect("/family?error=custom-label");

  // Both members must belong to the acting user's family.
  const endpoints = await prisma.member.findMany({
    where: { id: { in: [fromMemberId, toMemberId] }, familyId: member.familyId },
    select: { id: true },
  });
  if (endpoints.length !== 2) return;

  const parentKind =
    type === "PARENT_OF" && PARENT_KINDS.has(parentKindRaw)
      ? (parentKindRaw as "BIOLOGICAL" | "ADOPTIVE" | "STEP" | "GUARDIAN")
      : type === "PARENT_OF"
        ? "BIOLOGICAL"
        : null;

  if (type === "CUSTOM") {
    // One custom label per direction per pair; re-recording renames it.
    await prisma.relationship.upsert({
      where: {
        fromMemberId_toMemberId_type: { fromMemberId, toMemberId, type: "CUSTOM" },
      },
      update: { customLabel },
      create: {
        familyId: member.familyId,
        fromMemberId,
        toMemberId,
        type: "CUSTOM",
        customLabel,
      },
    });
    // Descriptive only — no lineage change, so no re-evaluation needed.
    revalidatePath("/family");
    return;
  }

  // Unique constraint on (from, to, type) makes re-adding a no-op.
  await prisma.relationship
    .create({
      data: {
        familyId: member.familyId,
        fromMemberId,
        toMemberId,
        type: type as RelationshipType,
        parentKind,
      },
    })
    .catch(() => {});

  await reevaluate(member.familyId);
  revalidatePath("/family");
}

/** Mark a marriage as ended (divorce). Lineage is unaffected. */
export async function endRelationship(formData: FormData) {
  const { member } = await requireStewardMember();
  const id = str(formData, "id");
  if (!id) return;
  await prisma.relationship.updateMany({
    where: { id, familyId: member.familyId, type: "SPOUSE_OF" },
    data: { endedAt: new Date() },
  });
  await reevaluate(member.familyId);
  revalidatePath("/family");
}

export async function deleteRelationship(formData: FormData) {
  const { member } = await requireStewardMember();
  const id = str(formData, "id");
  if (!id) return;

  // Scope the delete to the user's family.
  await prisma.relationship.deleteMany({
    where: { id, familyId: member.familyId },
  });

  // Deleting a relationship never removes an existing Release (those are
  // permanent) but keeps future evaluation consistent.
  await reevaluate(member.familyId);
  revalidatePath("/family");
}

// --- Join link + join requests (steward) ---------------------------------

/** Create the family's join link if it doesn't exist, or replace it. */
export async function rotateJoinLink() {
  const { member } = await requireStewardMember();
  await prisma.family.update({
    where: { id: member.familyId },
    data: { joinCode: randomBytes(12).toString("base64url") },
  });
  revalidatePath("/family");
}

export async function approveJoinRequest(formData: FormData) {
  const { member } = await requireStewardMember();
  const id = str(formData, "id");
  const request = await prisma.joinRequest.findFirst({
    where: { id, familyId: member.familyId, status: "PENDING" },
  });
  if (!request) redirect("/family");

  const created = await prisma.member.create({
    data: {
      familyId: member.familyId,
      givenName: request.givenName,
      familyName: request.familyName,
    },
  });
  await prisma.joinRequest.update({
    where: { id: request.id },
    data: { status: "APPROVED", memberId: created.id, decidedAt: new Date() },
  });
  await reevaluate(member.familyId);

  const result = await issueMemberInvite(created.id, request.email, await currentOrigin());
  revalidatePath("/family");
  // Land on the new person so the steward can place them in the tree.
  redirect(
    result.ok
      ? `/family?focus=${created.id}&approved=1`
      : `/family?focus=${created.id}&inviteError=${result.reason}`,
  );
}

export async function declineJoinRequest(formData: FormData) {
  const { member } = await requireStewardMember();
  const id = str(formData, "id");
  const request = await prisma.joinRequest.findFirst({
    where: { id, familyId: member.familyId, status: "PENDING" },
  });
  if (!request) redirect("/family");
  await prisma.joinRequest.update({
    where: { id: request.id },
    data: { status: "DECLINED", decidedAt: new Date() },
  });
  await sendJoinDeclinedEmail(request.email, member.family.name).catch((err) =>
    console.error("join decline email failed", err),
  );
  revalidatePath("/family");
}
