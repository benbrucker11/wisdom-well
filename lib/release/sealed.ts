/**
 * Sealed Letters (Dec 2026) — pure logic, no database, no framework.
 *
 * A sealed letter is a published entry that hasn't opened for a person it is
 * meant for yet. Decided Dec 2026: those intended recipients see a *locked
 * tile* for it — the title and when it opens, never the body or attachments —
 * with either a countdown (age with a known birthday, or a date) or a
 * "Request to open" button that asks the author (or the steward) to approve.
 *
 * Nobody else sees the tile: not cousins, not the steward, not people the
 * rule doesn't reach. The rest of the product (dashboard, Wisdom page, family
 * well) still only ever shows what has opened for the viewer.
 *
 * ./index.ts loads the snapshot and calls these; the release engine stays the
 * only thing that creates Release rows.
 */
import {
  buildGraph,
  candidateRecipientIds,
  type Edge,
  type EngineConfirmation,
  type EngineMember,
  type EngineRelease,
  type EngineRule,
} from "./engine";

const DAY = 86_400_000;

/** A recipient may ask again this long after their last request. */
export const REQUEST_COOLDOWN_DAYS = 14;

export interface SealedMember extends EngineMember {
  givenName: string;
  familyName: string;
}

export interface SealedEntry {
  id: string;
  authorMemberId: string;
  status: "DRAFT" | "SCHEDULED" | "RELEASED";
  title: string;
  openWhenNote: string | null;
}

export interface SealedRule extends EngineRule {
  triggerEventLabel: string | null;
}

export interface SealedRequest {
  id: string;
  entryId: string;
  ruleId: string;
  requesterMemberId: string;
  status: "PENDING" | "APPROVED" | "DECLINED";
  createdAt: Date;
}

export interface SealedSnapshot {
  members: SealedMember[];
  edges: Edge[];
  entries: SealedEntry[];
  rules: SealedRule[];
  confirmations: EngineConfirmation[];
  releases: EngineRelease[];
  requests: SealedRequest[];
  stewardMemberId: string | null;
  now: Date;
}

export type RequestState =
  | { kind: "none" }
  | { kind: "pending"; since: Date }
  | { kind: "declined"; at: Date }
  | { kind: "approved"; at: Date };

export interface SealedTile {
  entryId: string;
  title: string;
  authorMemberId: string;
  authorName: string;
  /** The author's own words for when to open it, if they wrote any. */
  openWhenNote: string | null;
  /** Each rule that reaches the viewer, in their terms: "When you turn 18". */
  conditions: string[];
  /** Soonest automatic opening (age with a known birthday, or a date). */
  countdown: { date: Date; days: number } | null;
  /** The rule a request would ask about, or null when it only opens by itself. */
  requestRuleId: string | null;
  /** The viewer's most recent request for this letter. */
  lastRequest: RequestState;
  /** Whether "Request to open" is available right now. */
  canRequest: boolean;
  /** When the button comes back, if it's on cooldown. */
  canRequestAgainAt: Date | null;
}

export interface ApprovalItem {
  requestId: string;
  entryId: string;
  ruleId: string;
  requesterMemberId: string;
  requesterName: string;
  authorMemberId: string;
  authorName: string;
  /** Only when the approver wrote the letter — the steward never sees it. */
  entryTitle: string | null;
  /** In the requester's terms: "when they marry". */
  condition: string;
  /** What approving does: confirm the rule, or record the author's passing. */
  effect: ApprovalEffect;
  requestedAt: Date;
}

export type ApprovalEffect = "confirm" | "record-death";

export function memberName(m: Pick<SealedMember, "givenName" | "familyName">): string {
  return `${m.givenName} ${m.familyName}`.trim();
}

/** The date someone turns `age`, UTC — matches the engine's `ageInYears`. */
export function birthdayAt(dob: Date, age: number): Date {
  return new Date(
    Date.UTC(dob.getUTCFullYear() + age, dob.getUTCMonth(), dob.getUTCDate()),
  );
}

export function daysUntil(date: Date, now: Date): number {
  return Math.max(0, Math.ceil((date.getTime() - now.getTime()) / DAY));
}

function formatDate(d: Date): string {
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

const EVENT_FOR_YOU: Record<string, string> = {
  MARRIAGE: "When you marry",
  GRADUATION: "When you graduate",
  BIRTH_OF_FIRST_CHILD: "When your first child is born",
};
const EVENT_FOR_THEM: Record<string, string> = {
  MARRIAGE: "when they marry",
  GRADUATION: "when they graduate",
  BIRTH_OF_FIRST_CHILD: "when their first child is born",
};

/** A rule's opening condition, phrased to the recipient ("you") or about them. */
export function conditionText(
  rule: SealedRule,
  authorName: string,
  voice: "you" | "them",
): string {
  const you = voice === "you";
  switch (rule.triggerType) {
    case "NONE":
      return you ? "Now" : "now";
    case "AGE":
      return you ? `When you turn ${rule.triggerAge}` : `when they turn ${rule.triggerAge}`;
    case "DATE":
      return rule.triggerDate
        ? `${you ? "On" : "on"} ${formatDate(rule.triggerDate)}`
        : you ? "On a set date" : "on a set date";
    case "EVENT": {
      const ev = rule.triggerEvent ?? "CUSTOM";
      if (ev === "DEATH_OF_AUTHOR") {
        return `${you ? "After" : "after"} ${authorName} has passed`;
      }
      if (ev === "CUSTOM") {
        return rule.triggerEventLabel
          ? `${you ? "When" : "when"} ${rule.triggerEventLabel}`
          : you ? "At a milestone" : "at a milestone";
      }
      return (you ? EVENT_FOR_YOU : EVENT_FOR_THEM)[ev] ?? (you ? "At a life event" : "at a life event");
    }
    default:
      return "";
  }
}

/**
 * Who approves a request about `rule`: the steward for letters that wait on the
 * author's death, or when the author has died or left the family; otherwise
 * the author.
 */
export function approverFor(
  rule: SealedRule,
  author: SealedMember | undefined,
  stewardMemberId: string | null,
): string | null {
  const authorGone = !author || author.dateOfDeath != null || author.status === "DEPARTED";
  if (rule.triggerType === "EVENT" && rule.triggerEvent === "DEATH_OF_AUTHOR") {
    return stewardMemberId;
  }
  return authorGone ? stewardMemberId : author.id;
}

export function approvalEffect(rule: SealedRule): ApprovalEffect {
  return rule.triggerType === "EVENT" && rule.triggerEvent === "DEATH_OF_AUTHOR"
    ? "record-death"
    : "confirm";
}

/**
 * Whether a person can ask about this rule at all. Event rules can (the
 * family has to say the event happened), and so can age rules when their
 * birthday isn't recorded. Dates and known birthdays open by themselves.
 */
function isRequestable(
  rule: SealedRule,
  viewer: SealedMember,
  author: SealedMember | undefined,
  confirmed: Set<string>,
): boolean {
  if (confirmed.has(`${rule.id}:${viewer.id}`)) return false;
  if (rule.triggerType === "AGE") return viewer.dateOfBirth == null;
  if (rule.triggerType !== "EVENT") return false;
  if (rule.triggerEvent === "DEATH_OF_AUTHOR") return author?.dateOfDeath == null;
  return true;
}

/** Request priority: a life event first, then an unknown birthday, then a passing. */
function requestPriority(rule: SealedRule): number {
  if (rule.triggerType === "EVENT" && rule.triggerEvent !== "DEATH_OF_AUTHOR") return 0;
  if (rule.triggerType === "AGE") return 1;
  return 2;
}

function automaticDate(rule: SealedRule, viewer: SealedMember): Date | null {
  if (rule.triggerType === "DATE") return rule.triggerDate;
  if (rule.triggerType === "AGE" && rule.triggerAge != null && viewer.dateOfBirth) {
    return birthdayAt(viewer.dateOfBirth, rule.triggerAge);
  }
  return null;
}

function latestRequest(
  requests: SealedRequest[],
  entryId: string,
  requesterId: string,
): SealedRequest | null {
  let latest: SealedRequest | null = null;
  for (const r of requests) {
    if (r.entryId !== entryId || r.requesterMemberId !== requesterId) continue;
    if (!latest || r.createdAt.getTime() > latest.createdAt.getTime()) latest = r;
  }
  return latest;
}

function toState(r: SealedRequest | null): RequestState {
  if (!r) return { kind: "none" };
  if (r.status === "PENDING") return { kind: "pending", since: r.createdAt };
  if (r.status === "DECLINED") return { kind: "declined", at: r.createdAt };
  return { kind: "approved", at: r.createdAt };
}

/** Request cooldown: none pending, and 14 days since the last one. */
export function requestAllowed(
  last: Pick<SealedRequest, "status" | "createdAt"> | null,
  now: Date,
): { allowed: boolean; againAt: Date | null } {
  if (!last) return { allowed: true, againAt: null };
  if (last.status === "PENDING") return { allowed: false, againAt: null };
  const againAt = new Date(last.createdAt.getTime() + REQUEST_COOLDOWN_DAYS * DAY);
  return now.getTime() >= againAt.getTime()
    ? { allowed: true, againAt: null }
    : { allowed: false, againAt };
}

/** For each published entry, the rules that reach `memberId` (not yet opened). */
function sealedRulesFor(
  memberId: string,
  snap: SealedSnapshot,
): Map<string, SealedRule[]> {
  const engineMembers = snap.members;
  const withStep = buildGraph(snap.edges, { includeStep: true });
  const noStep = buildGraph(snap.edges, { includeStep: false });
  const released = new Set(snap.releases.map((r) => `${r.entryId}:${r.recipientMemberId}`));
  const entriesById = new Map(snap.entries.map((e) => [e.id, e]));

  const out = new Map<string, SealedRule[]>();
  for (const rule of snap.rules) {
    const entry = entriesById.get(rule.entryId);
    if (!entry || entry.status === "DRAFT") continue;
    if (entry.authorMemberId === memberId) continue;
    if (released.has(`${entry.id}:${memberId}`)) continue;
    const candidates = candidateRecipientIds(
      rule,
      entry.authorMemberId,
      engineMembers,
      rule.includeStepDescendants ? withStep : noStep,
    );
    if (!candidates.includes(memberId)) continue;
    const list = out.get(entry.id);
    if (list) list.push(rule);
    else out.set(entry.id, [rule]);
  }
  return out;
}

/** The locked tiles `viewerId` should see, soonest-opening first. */
export function sealedTilesFor(viewerId: string, snap: SealedSnapshot): SealedTile[] {
  const membersById = new Map(snap.members.map((m) => [m.id, m]));
  const viewer = membersById.get(viewerId);
  if (!viewer) return [];
  const confirmed = new Set(snap.confirmations.map((c) => `${c.ruleId}:${c.subjectMemberId}`));
  const entriesById = new Map(snap.entries.map((e) => [e.id, e]));

  const tiles: SealedTile[] = [];
  for (const [entryId, rules] of sealedRulesFor(viewerId, snap)) {
    const entry = entriesById.get(entryId)!;
    const author = membersById.get(entry.authorMemberId);
    const authorName = author ? memberName(author) : "the author";

    let countdown: SealedTile["countdown"] = null;
    for (const rule of rules) {
      const date = automaticDate(rule, viewer);
      if (date && (!countdown || date.getTime() < countdown.date.getTime())) {
        countdown = { date, days: daysUntil(date, snap.now) };
      }
    }

    const requestable = rules
      .filter((r) => isRequestable(r, viewer, author, confirmed))
      .sort((a, b) => requestPriority(a) - requestPriority(b));
    const requestRule = requestable[0] ?? null;

    const last = latestRequest(snap.requests, entryId, viewerId);
    const gate = requestAllowed(last, snap.now);

    tiles.push({
      entryId,
      title: entry.title,
      authorMemberId: entry.authorMemberId,
      authorName,
      openWhenNote: entry.openWhenNote?.trim() || null,
      conditions: [...new Set(rules.map((r) => conditionText(r, authorName, "you")))],
      countdown,
      requestRuleId: requestRule?.id ?? null,
      lastRequest: toState(last),
      canRequest: requestRule != null && gate.allowed,
      canRequestAgainAt: requestRule != null ? gate.againAt : null,
    });
  }

  return tiles.sort((a, b) => {
    const ad = a.countdown?.date.getTime() ?? Infinity;
    const bd = b.countdown?.date.getTime() ?? Infinity;
    return ad - bd || a.title.localeCompare(b.title);
  });
}

/**
 * Can `requesterId` ask to open `entryId` right now, and about which rule?
 * The server action re-checks everything through this before saving.
 */
export function checkRequest(
  requesterId: string,
  entryId: string,
  snap: SealedSnapshot,
): { ok: true; ruleId: string } | { ok: false; reason: "not-sealed" | "not-requestable" | "cooldown" } {
  const tile = sealedTilesFor(requesterId, snap).find((t) => t.entryId === entryId);
  if (!tile) return { ok: false, reason: "not-sealed" };
  if (!tile.requestRuleId) return { ok: false, reason: "not-requestable" };
  if (!tile.canRequest) return { ok: false, reason: "cooldown" };
  return { ok: true, ruleId: tile.requestRuleId };
}

/**
 * Pending requests `approverId` should decide. Requests that no longer apply
 * (already opened, rule gone, person no longer a recipient) are left out.
 */
export function approvalsFor(approverId: string, snap: SealedSnapshot): ApprovalItem[] {
  const membersById = new Map(snap.members.map((m) => [m.id, m]));
  const rulesById = new Map(snap.rules.map((r) => [r.id, r]));
  const entriesById = new Map(snap.entries.map((e) => [e.id, e]));
  const sealedCache = new Map<string, Map<string, SealedRule[]>>();

  const out: ApprovalItem[] = [];
  for (const req of snap.requests) {
    if (req.status !== "PENDING") continue;
    const rule = rulesById.get(req.ruleId);
    const entry = entriesById.get(req.entryId);
    const requester = membersById.get(req.requesterMemberId);
    if (!rule || !entry || !requester || rule.entryId !== entry.id) continue;
    const author = membersById.get(entry.authorMemberId);
    if (approverFor(rule, author, snap.stewardMemberId) !== approverId) continue;

    let sealed = sealedCache.get(requester.id);
    if (!sealed) {
      sealed = sealedRulesFor(requester.id, snap);
      sealedCache.set(requester.id, sealed);
    }
    if (!sealed.get(entry.id)?.some((r) => r.id === rule.id)) continue;

    const authorName = author ? memberName(author) : "the author";
    out.push({
      requestId: req.id,
      entryId: entry.id,
      ruleId: rule.id,
      requesterMemberId: requester.id,
      requesterName: memberName(requester),
      authorMemberId: entry.authorMemberId,
      authorName,
      entryTitle: entry.authorMemberId === approverId ? entry.title : null,
      condition: conditionText(rule, authorName, "them"),
      effect: approvalEffect(rule),
      requestedAt: req.createdAt,
    });
  }
  return out.sort((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime());
}
