import Link from "next/link";

/**
 * The family well (Dec 2026): a stone well, styled after the logo, whose shaft
 * holds every finished piece of wisdom the viewer can read — newest at the
 * surface, oldest at the bottom. The more the family shares, the deeper it
 * gets. Built only from what `visibleEntriesFor` returned, so it never hints
 * at wisdom the viewer can't see.
 */

export interface WellItem {
  id: string;
  title: string;
  authorName: string;
  at: Date;
}

const STONE = "#a8998a";
const STONE_LIGHT = "#cbbfae";
const MORTAR = "#8f8170";

// Staggered bricks for the walls: a 28×40 tile, two courses, offset joints.
const BRICKS = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='28' height='40'>` +
    `<rect width='28' height='40' fill='${STONE}'/>` +
    `<rect y='18' width='28' height='2' fill='${MORTAR}'/>` +
    `<rect y='38' width='28' height='2' fill='${MORTAR}'/>` +
    `<rect x='13' y='0' width='2' height='18' fill='${MORTAR}'/>` +
    `<rect x='0' y='20' width='1' height='18' fill='${MORTAR}'/>` +
    `<rect x='27' y='20' width='1' height='18' fill='${MORTAR}'/>` +
    `</svg>`,
)}")`;

function shortDate(d: Date): string {
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function FamilyWell({ items }: { items: WellItem[] }) {
  const sorted = [...items].sort((a, b) => b.at.getTime() - a.at.getTime());

  // Year markers down the shaft, like depth lines.
  const rows: ({ kind: "year"; year: number } | { kind: "item"; item: WellItem })[] = [];
  let year: number | null = null;
  for (const item of sorted) {
    const y = item.at.getFullYear();
    if (y !== year) {
      rows.push({ kind: "year", year: y });
      year = y;
    }
    rows.push({ kind: "item", item });
  }

  return (
    <section aria-labelledby="family-well" className="lg:sticky lg:top-24">
      <h2 id="family-well" className="font-serif text-h2 text-ink">
        Your family&rsquo;s well
      </h2>
      <p className="mt-1 text-sm text-ink-soft">
        {items.length === 0
          ? "Every piece of wisdom you can read gathers here."
          : `${items.length} ${items.length === 1 ? "piece" : "pieces"} of wisdom, newest at the top. Scroll down to go deeper.`}
      </p>

      <div className="mt-4">
        {/* rim */}
        <div
          className="relative mx-auto h-10 rounded-[50%]"
          style={{ background: STONE_LIGHT, boxShadow: `inset 0 -3px 0 ${MORTAR}` }}
          aria-hidden="true"
        >
          <div className="absolute inset-x-6 inset-y-2 rounded-[50%] bg-well-ink" />
        </div>

        {/* walls + shaft */}
        <div className="-mt-5 flex">
          <div className="w-7 shrink-0 rounded-bl-md" style={{ backgroundImage: BRICKS }} aria-hidden="true" />
          <div
            className="max-h-[34rem] min-h-48 flex-1 overflow-y-auto bg-well-ink px-3 pb-4 pt-7"
            tabIndex={0}
            aria-label="Family wisdom, newest first"
          >
            {rows.length === 0 ? (
              <p className="py-10 text-center text-sm text-water">
                Still and quiet for now.
              </p>
            ) : (
              <ol className="space-y-2">
                {rows.map((row) =>
                  row.kind === "year" ? (
                    <li
                      key={`y${row.year}`}
                      className="flex items-center gap-2 pt-2 text-xs uppercase tracking-wide text-water/80"
                      aria-hidden="true"
                    >
                      <span className="h-px flex-1 bg-water/25" />
                      {row.year}
                      <span className="h-px flex-1 bg-water/25" />
                    </li>
                  ) : (
                    <li key={row.item.id}>
                      <Link
                        href={`/entries/${row.item.id}`}
                        className="block rounded-field bg-well/70 px-3 py-2 no-underline transition-colors hover:bg-well"
                      >
                        <span className="block font-serif leading-snug text-ivory">{row.item.title}</span>
                        <span className="block text-xs text-water">
                          {row.item.authorName} · {shortDate(row.item.at)}
                        </span>
                      </Link>
                    </li>
                  ),
                )}
              </ol>
            )}
            {/* the water at the bottom */}
            <div className="mt-4 h-3 rounded-full bg-well opacity-80" aria-hidden="true" />
          </div>
          <div className="w-7 shrink-0 rounded-br-md" style={{ backgroundImage: BRICKS }} aria-hidden="true" />
        </div>

        {/* base */}
        <div className="h-4 rounded-b-lg" style={{ background: STONE, boxShadow: `inset 0 2px 0 ${MORTAR}` }} aria-hidden="true" />
      </div>
    </section>
  );
}
