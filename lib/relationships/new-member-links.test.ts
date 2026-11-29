import { describe, expect, it } from "vitest";
import { readLinkRows, toStoredLinks, validateLinkRows } from "./new-member-links";

const family = new Set(["mom", "dad", "sis"]);

describe("readLinkRows", () => {
  it("groups indexed fields and orders by row number, ignoring gaps", () => {
    const rows = readLinkRows([
      ["givenName", "Ada"],
      ["rel-3-type", "SPOUSE_OF"],
      ["rel-3-otherId", "dad"],
      ["rel-0-type", "CHILD_OF"],
      ["rel-0-otherId", " mom "],
      ["rel-0-parentKind", "ADOPTIVE"],
    ]);
    expect(rows).toEqual([
      { type: "CHILD_OF", otherId: "mom", parentKind: "ADOPTIVE" },
      { type: "SPOUSE_OF", otherId: "dad" },
    ]);
  });
});

describe("validateLinkRows", () => {
  it("skips rows with no person chosen — relationships are optional", () => {
    expect(validateLinkRows([{ type: "CHILD_OF", otherId: "" }], family)).toEqual({
      ok: true,
      links: [],
    });
  });

  it("defaults parent links to biological and drops parentKind elsewhere", () => {
    const r = validateLinkRows(
      [
        { type: "CHILD_OF", otherId: "mom" },
        { type: "SIBLING_OF", otherId: "sis", parentKind: "STEP" },
      ],
      family,
    );
    expect(r).toEqual({
      ok: true,
      links: [
        { type: "CHILD_OF", otherId: "mom", parentKind: "BIOLOGICAL", customLabel: null },
        { type: "SIBLING_OF", otherId: "sis", parentKind: null, customLabel: null },
      ],
    });
  });

  it("rejects someone outside the family", () => {
    expect(validateLinkRows([{ type: "CHILD_OF", otherId: "stranger" }], family)).toEqual({
      ok: false,
      error: "invalid-link",
    });
  });

  it("rejects an unknown relationship type", () => {
    expect(validateLinkRows([{ type: "COUSIN_OF", otherId: "mom" }], family)).toEqual({
      ok: false,
      error: "invalid-link",
    });
  });

  it("requires a label for custom links and trims it to 40 characters", () => {
    expect(validateLinkRows([{ type: "CUSTOM", otherId: "mom" }], family)).toEqual({
      ok: false,
      error: "custom-label",
    });
    const r = validateLinkRows(
      [{ type: "CUSTOM", otherId: "mom", customLabel: "x".repeat(60) }],
      family,
    );
    expect(r.ok && r.links[0].customLabel).toBe("x".repeat(40));
  });

  it("collapses the same link entered twice", () => {
    const r = validateLinkRows(
      [
        { type: "CHILD_OF", otherId: "mom" },
        { type: "CHILD_OF", otherId: "mom", parentKind: "STEP" },
      ],
      family,
    );
    expect(r.ok && r.links).toHaveLength(1);
  });
});

describe("toStoredLinks", () => {
  it("stores 'child of' as the other person being a parent of the new one", () => {
    const stored = toStoredLinks("new", [
      { type: "CHILD_OF", otherId: "mom", parentKind: "STEP", customLabel: null },
      { type: "PARENT_OF", otherId: "kid", parentKind: "BIOLOGICAL", customLabel: null },
      { type: "SPOUSE_OF", otherId: "dad", parentKind: null, customLabel: null },
    ]);
    expect(stored).toEqual([
      { fromMemberId: "mom", toMemberId: "new", type: "PARENT_OF", parentKind: "STEP", customLabel: null },
      { fromMemberId: "new", toMemberId: "kid", type: "PARENT_OF", parentKind: "BIOLOGICAL", customLabel: null },
      { fromMemberId: "new", toMemberId: "dad", type: "SPOUSE_OF", parentKind: null, customLabel: null },
    ]);
  });
});
