/**
 * Turning the "Add a person" form's relationship rows into stored
 * relationships. Pure — no Prisma, no Next — so it's tested in `npm test`.
 *
 * Each row is phrased from the NEW person's side ("This person is a child of
 * X"). Storage stays the same as the standalone relationship form: "child of"
 * is flipped into "X is a parent of the new person", so PARENT_OF remains the
 * single source of truth for lineage.
 */

export type NewMemberLinkType =
  | "CHILD_OF"
  | "PARENT_OF"
  | "SPOUSE_OF"
  | "SIBLING_OF"
  | "CUSTOM";

export type ParentKind = "BIOLOGICAL" | "ADOPTIVE" | "STEP" | "GUARDIAN";

/** A row as the form submits it, before validation. */
export type RawLinkRow = {
  type: string;
  otherId: string;
  parentKind?: string;
  customLabel?: string;
};

/** A validated row, still relative to the not-yet-created person. */
export type NewMemberLink = {
  type: NewMemberLinkType;
  otherId: string;
  parentKind: ParentKind | null;
  customLabel: string | null;
};

/** A row ready to store, once the new person's id is known. */
export type StoredLink = {
  fromMemberId: string;
  toMemberId: string;
  type: "PARENT_OF" | "SPOUSE_OF" | "SIBLING_OF" | "CUSTOM";
  parentKind: ParentKind | null;
  customLabel: string | null;
};

const LINK_TYPES = new Set<string>([
  "CHILD_OF",
  "PARENT_OF",
  "SPOUSE_OF",
  "SIBLING_OF",
  "CUSTOM",
]);
const PARENT_KINDS = new Set<string>(["BIOLOGICAL", "ADOPTIVE", "STEP", "GUARDIAN"]);
export const CUSTOM_LABEL_MAX = 40;

/**
 * Read `rel-<n>-<field>` entries from a form. Row numbers need not be
 * contiguous (rows can be removed in the browser); order follows the number.
 */
export function readLinkRows(entries: Iterable<[string, unknown]>): RawLinkRow[] {
  const rows = new Map<number, RawLinkRow>();
  for (const [key, value] of entries) {
    const m = /^rel-(\d+)-(type|otherId|parentKind|customLabel)$/.exec(key);
    if (!m) continue;
    const n = Number(m[1]);
    const row = rows.get(n) ?? { type: "", otherId: "" };
    row[m[2] as keyof RawLinkRow] = String(value ?? "").trim();
    rows.set(n, row);
  }
  return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r);
}

/**
 * Validate rows. Rows with no person chosen are skipped (relationships are
 * optional). Returns an error for a row that can't be stored as asked rather
 * than silently storing something different.
 */
export function validateLinkRows(
  rows: RawLinkRow[],
  familyMemberIds: ReadonlySet<string>,
):
  | { ok: true; links: NewMemberLink[] }
  | { ok: false; error: "custom-label" | "invalid-link" } {
  const links: NewMemberLink[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (!row.otherId) continue;
    if (!LINK_TYPES.has(row.type)) return { ok: false, error: "invalid-link" };
    if (!familyMemberIds.has(row.otherId)) return { ok: false, error: "invalid-link" };

    const type = row.type as NewMemberLinkType;
    const isParentLink = type === "CHILD_OF" || type === "PARENT_OF";
    const parentKind: ParentKind | null = isParentLink
      ? PARENT_KINDS.has(row.parentKind ?? "")
        ? (row.parentKind as ParentKind)
        : "BIOLOGICAL"
      : null;

    let customLabel: string | null = null;
    if (type === "CUSTOM") {
      customLabel = (row.customLabel ?? "").slice(0, CUSTOM_LABEL_MAX);
      if (!customLabel) return { ok: false, error: "custom-label" };
    }

    // The same link twice in one form is one link.
    const key = `${type}:${row.otherId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    links.push({ type, otherId: row.otherId, parentKind, customLabel });
  }

  return { ok: true, links };
}

/** Orient each link now that the new person exists. */
export function toStoredLinks(newMemberId: string, links: NewMemberLink[]): StoredLink[] {
  return links.map((l) => {
    if (l.type === "CHILD_OF") {
      return {
        fromMemberId: l.otherId,
        toMemberId: newMemberId,
        type: "PARENT_OF",
        parentKind: l.parentKind,
        customLabel: null,
      };
    }
    return {
      fromMemberId: newMemberId,
      toMemberId: l.otherId,
      type: l.type,
      parentKind: l.parentKind,
      customLabel: l.customLabel,
    };
  });
}
