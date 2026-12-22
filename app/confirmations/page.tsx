import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  pendingEventConfirmations,
  sealedLettersFor,
  visibleEntriesFor,
  type ApprovalItem,
  type SealedTile,
} from "@/lib/release";
import { describeRule } from "@/lib/release/describe";
import {
  confirmAuthorDeathAction,
  confirmEventAction,
  decideOpenRequestAction,
  requestToOpenAction,
} from "./actions";

const ERRORS: Record<string, string> = {
  forbidden: "Only the steward or the living author can confirm that.",
  cooldown: "You've asked about that letter recently. You can ask again 14 days after your last request.",
  request: "That letter can't be requested right now.",
  decide: "That request has already been answered, or isn't yours to answer.",
};

function longDate(d: Date): string {
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

function LockIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" className="shrink-0 text-well">
      <rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function Tile({ tile }: { tile: SealedTile }) {
  return (
    <li className="card flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <LockIcon />
        <div className="min-w-0">
          <h3 className="font-serif text-lg leading-snug text-ink">{tile.title}</h3>
          <p className="text-sm text-ink-soft">From {tile.authorName}</p>
        </div>
      </div>

      {tile.openWhenNote ? (
        <p className="font-serif italic text-ink">&ldquo;{tile.openWhenNote}&rdquo;</p>
      ) : null}
      <ul className="space-y-0.5 text-sm text-ink-soft">
        {tile.conditions.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>

      <div className="mt-auto space-y-2 border-t border-mist pt-3">
        {tile.countdown ? (
          <p className="text-ink">
            <span className="font-serif text-2xl text-well">
              {tile.countdown.days === 0
                ? "Opening today"
                : `${tile.countdown.days} ${tile.countdown.days === 1 ? "day" : "days"}`}
            </span>
            {tile.countdown.days > 0 ? (
              <span className="block text-sm text-ink-soft">
                until it opens on {longDate(tile.countdown.date)}
              </span>
            ) : null}
          </p>
        ) : null}

        {tile.requestRuleId ? (
          tile.lastRequest.kind === "pending" ? (
            <p className="text-sm text-ink-soft">
              Request sent {longDate(tile.lastRequest.since)} &mdash; waiting for an answer.
            </p>
          ) : (
            <>
              {tile.lastRequest.kind === "declined" ? (
                <p className="text-sm text-ink">
                  <strong>Not yet.</strong>{" "}
                  {tile.canRequestAgainAt ? (
                    <span className="text-ink-soft">
                      You can ask again on {longDate(tile.canRequestAgainAt)}.
                    </span>
                  ) : null}
                </p>
              ) : null}
              {tile.canRequest ? (
                <form action={requestToOpenAction}>
                  <input type="hidden" name="entryId" value={tile.entryId} />
                  <button type="submit" className="btn btn-secondary btn-sm">
                    Request to open
                  </button>
                </form>
              ) : tile.lastRequest.kind !== "declined" && tile.canRequestAgainAt ? (
                <p className="text-sm text-ink-soft">
                  You can ask again on {longDate(tile.canRequestAgainAt)}.
                </p>
              ) : null}
            </>
          )
        ) : null}
      </div>
    </li>
  );
}

function Approval({ item }: { item: ApprovalItem }) {
  return (
    <li className="space-y-3 py-4">
      <p className="text-ink">
        <strong>{item.requesterName}</strong> asked to open{" "}
        {item.entryTitle ? <>your letter &ldquo;{item.entryTitle}&rdquo;</> : <>a letter from {item.authorName}</>}
        {" "}&mdash; set to open {item.condition}.
        <span className="block text-sm text-ink-soft">Asked {longDate(item.requestedAt)}</span>
      </p>
      {item.effect === "record-death" ? (
        <p className="text-sm text-ink-soft">
          Approving records {item.authorName}&rsquo;s passing as today and opens every
          letter that was waiting on it.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <form action={decideOpenRequestAction}>
          <input type="hidden" name="requestId" value={item.requestId} />
          <input type="hidden" name="decision" value="approve" />
          <button
            type="submit"
            className={item.effect === "record-death" ? "btn btn-danger btn-sm" : "btn btn-primary btn-sm"}
          >
            {item.effect === "record-death" ? "Record passing and open" : "Approve — open it"}
          </button>
        </form>
        <form action={decideOpenRequestAction}>
          <input type="hidden" name="requestId" value={item.requestId} />
          <input type="hidden" name="decision" value="decline" />
          <button type="submit" className="btn btn-secondary btn-sm">
            Not yet
          </button>
        </form>
      </div>
    </li>
  );
}

export default async function ConfirmationsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; requested?: string; decided?: string }>;
}) {
  const { member } = await requireMember();
  const sp = await searchParams;

  const family = await prisma.family.findUnique({
    where: { id: member.familyId },
    select: { stewardMemberId: true, name: true },
  });
  const isSteward = family?.stewardMemberId === member.id;

  const [pending, { tiles, approvals }, mine, members] = await Promise.all([
    pendingEventConfirmations(member.familyId, member.id),
    sealedLettersFor(member.familyId, member.id),
    visibleEntriesFor(member.id),
    prisma.member.findMany({
      where: { familyId: member.familyId },
      select: { id: true, givenName: true, familyName: true },
    }),
  ]);

  // Letters this person has sealed: their own published entries with at least
  // one rule that waits for something.
  const ownPublished = mine
    .filter((v) => v.reason === "author" && v.entry.status !== "DRAFT")
    .map((v) => v.entry);
  const ownRules = ownPublished.length
    ? await prisma.releaseRule.findMany({
        where: { entryId: { in: ownPublished.map((e) => e.id) }, triggerType: { not: "NONE" } },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const ownSealed = ownPublished
    .map((e) => ({ entry: e, rules: ownRules.filter((r) => r.entryId === e.id) }))
    .filter((x) => x.rules.length > 0);
  const nameById = new Map(members.map((m) => [m.id, `${m.givenName} ${m.familyName}`.trim()]));
  const nameFor = (id: string) => nameById.get(id) ?? "a family member";

  // Non-stewards only act on their own entries; the living-author check for
  // events is enforced again in the server action.
  const actionable = isSteward
    ? pending
    : pending.filter((p) => p.authorMemberId === member.id);

  return (
    <div className="space-y-12">
      <header>
        <h1 className="font-serif text-h1 text-ink">Sealed Letters</h1>
        <p className="mt-2 text-ink-soft">
          Wisdom written for a particular moment in someone&rsquo;s life &mdash; a
          birthday, a wedding, a graduation, a milestone. Each letter stays sealed
          until its moment comes.
        </p>
      </header>

      {sp.error && ERRORS[sp.error] ? (
        <p className="rounded-field border border-danger/40 bg-danger/5 p-3 text-sm text-danger">
          {ERRORS[sp.error]}
        </p>
      ) : null}
      {sp.requested ? (
        <p className="rounded-field border border-success/40 bg-success/10 p-3 text-sm text-success">
          Request sent. You&rsquo;ll see the answer here.
        </p>
      ) : null}
      {sp.decided ? (
        <p className="rounded-field border border-success/40 bg-success/10 p-3 text-sm text-success">
          {sp.decided === "approved"
            ? "Approved — the letter is open for them now."
            : "Answered “not yet.” They can ask again in 14 days."}
        </p>
      ) : null}

      {approvals.length > 0 ? (
        <section>
          <h2 className="font-serif text-h2 text-ink">Requests to open</h2>
          <ul className="mt-2 divide-y divide-mist border-y border-mist">
            {approvals.map((a) => (
              <Approval key={a.requestId} item={a} />
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h2 className="font-serif text-h2 text-ink">Sealed for you</h2>
        {tiles.length === 0 ? (
          <p className="mt-3 text-ink-soft">
            No sealed letters are waiting for you right now.
          </p>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map((t) => (
              <Tile key={t.entryId} tile={t} />
            ))}
          </ul>
        )}
      </section>

      {ownSealed.length > 0 ? (
        <section>
          <h2 className="font-serif text-h2 text-ink">Letters you&rsquo;ve sealed</h2>
          <ul className="mt-4 divide-y divide-mist border-y border-mist">
            {ownSealed.map(({ entry, rules }) => (
              <li key={entry.id} className="py-3">
                <Link href={`/entries/${entry.id}`} className="font-serif text-lg">
                  {entry.title}
                </Link>
                {entry.openWhenNote ? (
                  <p className="text-sm italic text-ink">&ldquo;{entry.openWhenNote}&rdquo;</p>
                ) : null}
                <ul className="text-sm text-ink-soft">
                  {rules.map((r) => (
                    <li key={r.id}>{describeRule(r, nameFor)}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h2 className="font-serif text-h2 text-ink">Life events to confirm</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Nothing here reveals what a letter says &mdash; only that one is waiting.
        </p>
        {actionable.length === 0 ? (
          <p className="mt-3 text-ink-soft">Nothing is waiting on you.</p>
        ) : (
          <ul className="mt-4 divide-y divide-mist border-y border-mist">
            {actionable.map((item) => (
              <li key={`${item.ruleId}:${item.kind === "EVENT" ? item.subjectMemberId : item.authorMemberId}`} className="py-4">
                {item.kind === "EVENT" ? (
                  <form action={confirmEventAction} className="flex items-center justify-between gap-4">
                    <input type="hidden" name="ruleId" value={item.ruleId} />
                    <input type="hidden" name="subjectMemberId" value={item.subjectMemberId} />
                    <span>
                      <strong>{item.subjectName}</strong> &mdash; {item.label}
                      <span className="block text-sm text-ink-soft">
                        {item.entryTitle
                          ? `for your entry “${item.entryTitle}”`
                          : `wisdom from ${item.authorName}`}
                      </span>
                    </span>
                    <button type="submit" className="btn btn-primary btn-sm shrink-0">
                      This happened
                    </button>
                  </form>
                ) : (
                  <form action={confirmAuthorDeathAction} className="flex items-center justify-between gap-4">
                    <input type="hidden" name="authorMemberId" value={item.authorMemberId} />
                    <span>
                      Death of <strong>{item.authorName}</strong>
                      <span className="block text-sm text-ink-soft">
                        {item.entryTitle
                          ? `releases your entry “${item.entryTitle}”`
                          : "releases sealed wisdom"}
                      </span>
                    </span>
                    {isSteward ? (
                      <button type="submit" className="btn btn-danger btn-sm shrink-0">
                        Record date of death
                      </button>
                    ) : (
                      <span className="shrink-0 text-sm text-ink-soft">
                        steward only
                      </span>
                    )}
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {isSteward ? (
        <p className="text-sm text-ink-soft">
          Aggregate counts and rules that can&rsquo;t run yet are on the{" "}
          <Link href="/steward">stewardship</Link> page.
        </p>
      ) : null}
    </div>
  );
}
