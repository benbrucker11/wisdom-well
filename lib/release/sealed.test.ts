import { describe, expect, it } from "vitest";
import type { Edge } from "../relationships/graph";
import {
  approvalsFor,
  approverFor,
  birthdayAt,
  checkRequest,
  requestAllowed,
  sealedTilesFor,
  type SealedMember,
  type SealedRule,
  type SealedSnapshot,
} from "./sealed";

const NOW = new Date("2026-12-19T12:00:00Z");
const DAY = 86_400_000;

/*
 *   gp (author, steward is "dad")
 *   │
 *   dad ═══ mom
 *   │
 *  ┌┴────┐
 * kid   nodob          cousin (not a descendant)
 */
const m = (id: string, over: Partial<SealedMember> = {}): SealedMember => ({
  id,
  givenName: id[0].toUpperCase() + id.slice(1),
  familyName: "Test",
  dateOfBirth: new Date("2010-06-01"),
  dateOfDeath: null,
  status: "ACTIVE",
  ...over,
});
const members = (over: Record<string, Partial<SealedMember>> = {}): SealedMember[] => [
  m("gp", { dateOfBirth: new Date("1945-01-01"), ...over.gp }),
  m("dad", { dateOfBirth: new Date("1972-01-01"), ...over.dad }),
  m("mom", { dateOfBirth: new Date("1974-01-01"), ...over.mom }),
  m("kid", { dateOfBirth: new Date("2010-06-01"), ...over.kid }), // 16 on NOW
  m("nodob", { dateOfBirth: null, ...over.nodob }),
  m("cousin", over.cousin),
];
const edges: Edge[] = [
  { fromMemberId: "gp", toMemberId: "dad", type: "PARENT_OF" },
  { fromMemberId: "dad", toMemberId: "mom", type: "SPOUSE_OF" },
  { fromMemberId: "dad", toMemberId: "kid", type: "PARENT_OF" },
  { fromMemberId: "dad", toMemberId: "nodob", type: "PARENT_OF" },
];

const rule = (r: Partial<SealedRule> & { id: string; entryId: string }): SealedRule => ({
  targetType: "ROLE",
  targetMemberId: null,
  targetRole: "GRANDCHILD",
  triggerType: "NONE",
  triggerAge: null,
  triggerDate: null,
  triggerEvent: null,
  triggerEventLabel: null,
  includeStepDescendants: true,
  ...r,
});

function snap(over: Partial<SealedSnapshot> & { rules: SealedRule[] }): SealedSnapshot {
  const entryIds = [...new Set(over.rules.map((r) => r.entryId))];
  return {
    members: over.members ?? members(),
    edges: over.edges ?? edges,
    entries:
      over.entries ??
      entryIds.map((id) => ({
        id,
        authorMemberId: "gp",
        status: "SCHEDULED" as const,
        title: `Letter ${id}`,
        openWhenNote: null,
      })),
    rules: over.rules,
    confirmations: over.confirmations ?? [],
    releases: over.releases ?? [],
    requests: over.requests ?? [],
    stewardMemberId: over.stewardMemberId ?? "dad",
    now: over.now ?? NOW,
  };
}

describe("who sees a locked tile", () => {
  const s = snap({ rules: [rule({ id: "r", entryId: "e", triggerType: "AGE", triggerAge: 18 })] });

  it("every intended recipient who hasn't received it", () => {
    expect(sealedTilesFor("kid", s).map((t) => t.entryId)).toEqual(["e"]);
    expect(sealedTilesFor("nodob", s).map((t) => t.entryId)).toEqual(["e"]);
  });

  it("nobody the rule doesn't reach — not the steward, a cousin, or the author", () => {
    expect(sealedTilesFor("dad", s)).toEqual([]);
    expect(sealedTilesFor("cousin", s)).toEqual([]);
    expect(sealedTilesFor("gp", s)).toEqual([]);
  });

  it("disappears once it has opened for them", () => {
    const opened = { ...s, releases: [{ entryId: "e", recipientMemberId: "kid" }] };
    expect(sealedTilesFor("kid", opened)).toEqual([]);
    expect(sealedTilesFor("nodob", opened)).toHaveLength(1);
  });

  it("never shows drafts", () => {
    const draft = {
      ...s,
      entries: s.entries.map((e) => ({ ...e, status: "DRAFT" as const })),
    };
    expect(sealedTilesFor("kid", draft)).toEqual([]);
  });

  it("shows the title and the author's own note, never anything else", () => {
    const noted = {
      ...s,
      entries: s.entries.map((e) => ({ ...e, openWhenNote: "  The day you leave home  " })),
    };
    const [tile] = sealedTilesFor("kid", noted);
    expect(tile.title).toBe("Letter e");
    expect(tile.openWhenNote).toBe("The day you leave home");
    expect(Object.keys(tile)).not.toContain("body");
  });
});

describe("countdowns and the request button", () => {
  it("age with a known birthday counts down to the birthday, no button", () => {
    const [tile] = sealedTilesFor(
      "kid",
      snap({ rules: [rule({ id: "r", entryId: "e", triggerType: "AGE", triggerAge: 18 })] }),
    );
    expect(tile.countdown?.date.toISOString()).toBe("2028-06-01T00:00:00.000Z");
    expect(tile.countdown?.days).toBe(Math.ceil((Date.parse("2028-06-01") - NOW.getTime()) / DAY));
    expect(tile.requestRuleId).toBeNull();
    expect(tile.canRequest).toBe(false);
    expect(tile.conditions).toEqual(["When you turn 18"]);
  });

  it("age with no birthday on file offers the request button instead", () => {
    const [tile] = sealedTilesFor(
      "nodob",
      snap({ rules: [rule({ id: "r", entryId: "e", triggerType: "AGE", triggerAge: 18 })] }),
    );
    expect(tile.countdown).toBeNull();
    expect(tile.requestRuleId).toBe("r");
    expect(tile.canRequest).toBe(true);
  });

  it("a date counts down", () => {
    const [tile] = sealedTilesFor(
      "kid",
      snap({
        rules: [
          rule({ id: "r", entryId: "e", triggerType: "DATE", triggerDate: new Date("2027-01-01T00:00:00Z") }),
        ],
      }),
    );
    expect(tile.countdown?.days).toBe(13);
    expect(tile.conditions).toEqual(["On January 1, 2027"]);
  });

  it("several rules: soonest automatic countdown plus a button for the event", () => {
    const [tile] = sealedTilesFor(
      "kid",
      snap({
        rules: [
          rule({ id: "age", entryId: "e", triggerType: "AGE", triggerAge: 25 }),
          rule({ id: "date", entryId: "e", triggerType: "DATE", triggerDate: new Date("2030-01-01") }),
          rule({ id: "wed", entryId: "e", triggerType: "EVENT", triggerEvent: "MARRIAGE" }),
        ],
      }),
    );
    expect(tile.countdown?.date.toISOString()).toBe("2030-01-01T00:00:00.000Z");
    expect(tile.requestRuleId).toBe("wed");
    expect(tile.conditions).toEqual(["When you turn 25", "On January 1, 2030", "When you marry"]);
  });

  it("an event already confirmed for them isn't requestable again", () => {
    const [tile] = sealedTilesFor(
      "kid",
      snap({
        rules: [rule({ id: "wed", entryId: "e", triggerType: "EVENT", triggerEvent: "MARRIAGE" })],
        confirmations: [{ ruleId: "wed", subjectMemberId: "kid" }],
      }),
    );
    expect(tile.requestRuleId).toBeNull();
  });

  it("custom milestones read in the author's words", () => {
    const [tile] = sealedTilesFor(
      "kid",
      snap({
        rules: [
          rule({
            id: "c",
            entryId: "e",
            triggerType: "EVENT",
            triggerEvent: "CUSTOM",
            triggerEventLabel: "you buy your first house",
          }),
        ],
      }),
    );
    expect(tile.conditions).toEqual(["When you buy your first house"]);
    expect(tile.requestRuleId).toBe("c");
  });
});

describe("request cooldown (14 days, one pending at a time)", () => {
  const at = (days: number) => new Date(NOW.getTime() - days * DAY);

  it("allows a first request", () => {
    expect(requestAllowed(null, NOW)).toEqual({ allowed: true, againAt: null });
  });

  it("blocks while one is pending", () => {
    expect(requestAllowed({ status: "PENDING", createdAt: at(30) }, NOW).allowed).toBe(false);
  });

  it("after 'Not yet', waits 14 days from the last request", () => {
    const r = requestAllowed({ status: "DECLINED", createdAt: at(10) }, NOW);
    expect(r.allowed).toBe(false);
    expect(r.againAt?.getTime()).toBe(at(10).getTime() + 14 * DAY);
    expect(requestAllowed({ status: "DECLINED", createdAt: at(14) }, NOW).allowed).toBe(true);
  });

  it("is reflected on the tile and enforced by checkRequest", () => {
    const s = snap({
      rules: [rule({ id: "wed", entryId: "e", triggerType: "EVENT", triggerEvent: "MARRIAGE" })],
      requests: [
        { id: "q", entryId: "e", ruleId: "wed", requesterMemberId: "kid", status: "DECLINED", createdAt: at(3) },
      ],
    });
    const [tile] = sealedTilesFor("kid", s);
    expect(tile.lastRequest.kind).toBe("declined");
    expect(tile.canRequest).toBe(false);
    expect(checkRequest("kid", "e", s)).toEqual({ ok: false, reason: "cooldown" });
    expect(checkRequest("nodob", "e", s)).toEqual({ ok: true, ruleId: "wed" });
    expect(checkRequest("cousin", "e", s)).toEqual({ ok: false, reason: "not-sealed" });
  });

  it("refuses to request a letter that only opens by itself", () => {
    const s = snap({ rules: [rule({ id: "r", entryId: "e", triggerType: "AGE", triggerAge: 18 })] });
    expect(checkRequest("kid", "e", s)).toEqual({ ok: false, reason: "not-requestable" });
  });
});

describe("who approves", () => {
  const wed = rule({ id: "wed", entryId: "e", triggerType: "EVENT", triggerEvent: "MARRIAGE" });
  const death = rule({ id: "rip", entryId: "e", triggerType: "EVENT", triggerEvent: "DEATH_OF_AUTHOR" });

  it("the living author", () => {
    expect(approverFor(wed, m("gp"), "dad")).toBe("gp");
  });

  it("the steward when the author has died or left", () => {
    expect(approverFor(wed, m("gp", { dateOfDeath: new Date("2026-01-01") }), "dad")).toBe("dad");
    expect(approverFor(wed, m("gp", { status: "DEPARTED" }), "dad")).toBe("dad");
  });

  it("always the steward for letters that wait on the author's passing", () => {
    expect(approverFor(death, m("gp"), "dad")).toBe("dad");
  });

  it("approvalsFor routes requests and hides the title from the steward", () => {
    const at = new Date(NOW.getTime() - DAY);
    const base = snap({
      rules: [wed],
      requests: [
        { id: "q", entryId: "e", ruleId: "wed", requesterMemberId: "kid", status: "PENDING", createdAt: at },
      ],
    });
    const forAuthor = approvalsFor("gp", base);
    expect(forAuthor).toHaveLength(1);
    expect(forAuthor[0]).toMatchObject({
      requesterName: "Kid Test",
      entryTitle: "Letter e",
      condition: "when they marry",
      effect: "confirm",
    });
    expect(approvalsFor("dad", base)).toEqual([]);

    const authorDied = { ...base, members: members({ gp: { dateOfDeath: new Date("2026-06-01") } }) };
    expect(approvalsFor("gp", authorDied)).toEqual([]);
    expect(approvalsFor("dad", authorDied)[0]).toMatchObject({ entryTitle: null });
  });

  it("approvalsFor drops requests for letters that have since opened", () => {
    const s = snap({
      rules: [wed],
      releases: [{ entryId: "e", recipientMemberId: "kid" }],
      requests: [
        { id: "q", entryId: "e", ruleId: "wed", requesterMemberId: "kid", status: "PENDING", createdAt: NOW },
      ],
    });
    expect(approvalsFor("gp", s)).toEqual([]);
  });

  it("a passing letter's request asks the steward to record the death", () => {
    const s = snap({
      rules: [death],
      requests: [
        { id: "q", entryId: "e", ruleId: "rip", requesterMemberId: "kid", status: "PENDING", createdAt: NOW },
      ],
    });
    expect(approvalsFor("dad", s)[0]).toMatchObject({
      effect: "record-death",
      condition: "after Gp Test has passed",
    });
  });
});

describe("birthdayAt", () => {
  it("matches the engine's leap-day handling (Feb 29 → Mar 1 in other years)", () => {
    expect(birthdayAt(new Date("2008-02-29T00:00:00Z"), 18).toISOString()).toBe(
      "2026-03-01T00:00:00.000Z",
    );
  });
});
