"use client";

import { useState } from "react";

type LinkType = "CHILD_OF" | "PARENT_OF" | "SPOUSE_OF" | "SIBLING_OF" | "CUSTOM";
type Row = { key: number; type: LinkType };

/**
 * "Add a person" — the person's details plus any number of relationships to
 * people already in the tree, saved together by the `addMember` server action.
 * Each row reads from the new person's side ("This person is a child of …").
 * Fields are named `rel-<n>-<field>`; see `lib/relationships/new-member-links`.
 */
export function AddPersonForm({
  action,
  members,
  defaultSurname,
}: {
  action: (formData: FormData) => Promise<void>;
  members: { id: string; name: string }[];
  defaultSurname: string;
}) {
  const [rows, setRows] = useState<Row[]>(
    members.length ? [{ key: 0, type: "CHILD_OF" }] : [],
  );
  const [nextKey, setNextKey] = useState(1);

  function addRow() {
    setRows((r) => [...r, { key: nextKey, type: "CHILD_OF" }]);
    setNextKey((k) => k + 1);
  }
  function removeRow(key: number) {
    setRows((r) => r.filter((row) => row.key !== key));
  }
  function setType(key: number, type: LinkType) {
    setRows((r) => r.map((row) => (row.key === key ? { ...row, type } : row)));
  }

  return (
    <form action={action} className="mt-4 grid gap-8 md:grid-cols-2">
      <div className="space-y-3">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-ink-soft">
          About them
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <input name="givenName" required placeholder="Given name" className="field" />
          <input
            name="surname"
            required
            placeholder="Family name"
            defaultValue={defaultSurname}
            className="field"
          />
        </div>
        <label className="block text-sm text-ink-soft">
          Date of birth
          <input type="date" name="dateOfBirth" className="field mt-1" />
        </label>
        <label className="block text-sm text-ink-soft">
          Date of death (if applicable)
          <input type="date" name="dateOfDeath" className="field mt-1" />
        </label>
        <label className="block text-sm text-ink-soft">
          Email (optional — invite them to sign in)
          <input
            type="email"
            name="email"
            placeholder="their.email@example.com"
            className="field mt-1"
          />
        </label>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-ink-soft">
          How they fit in the family{" "}
          <span className="font-normal normal-case tracking-normal">(optional)</span>
        </h3>

        {members.length === 0 ? (
          <p className="text-sm text-ink-soft">
            Nobody else is in the tree yet &mdash; you can link people once
            there are two.
          </p>
        ) : null}

        {rows.map((row, i) => {
          const showParentKind = row.type === "PARENT_OF" || row.type === "CHILD_OF";
          return (
            <fieldset
              key={row.key}
              className="space-y-2 rounded-field border border-mist bg-parchment-deep/40 p-3"
            >
              <legend className="sr-only">Relationship {i + 1}</legend>
              <div className="flex items-center justify-between text-sm text-ink-soft">
                <span>This person&hellip;</span>
                <button
                  type="button"
                  onClick={() => removeRow(row.key)}
                  className="underline hover:text-ink"
                >
                  Remove
                </button>
              </div>

              <select
                name={`rel-${row.key}-type`}
                value={row.type}
                onChange={(e) => setType(row.key, e.target.value as LinkType)}
                className="field"
                aria-label="Relationship"
              >
                <option value="CHILD_OF">is a child of</option>
                <option value="PARENT_OF">is a parent of</option>
                <option value="SPOUSE_OF">is married to</option>
                <option value="SIBLING_OF">is a sibling of</option>
                <option value="CUSTOM">something else (custom)&hellip;</option>
              </select>

              {showParentKind ? (
                <select
                  name={`rel-${row.key}-parentKind`}
                  defaultValue="BIOLOGICAL"
                  className="field text-sm"
                  aria-label="Parent type"
                >
                  <option value="BIOLOGICAL">— parent type: biological</option>
                  <option value="ADOPTIVE">— parent type: adoptive</option>
                  <option value="STEP">— parent type: step</option>
                  <option value="GUARDIAN">— parent type: guardian</option>
                </select>
              ) : null}

              {row.type === "CUSTOM" ? (
                <label className="block text-sm text-ink-soft">
                  &hellip;is their
                  <input
                    name={`rel-${row.key}-customLabel`}
                    required
                    maxLength={40}
                    placeholder="e.g. godfather, like a sister, family friend"
                    className="field mt-1"
                  />
                </label>
              ) : null}

              <select
                name={`rel-${row.key}-otherId`}
                required
                defaultValue=""
                className="field"
                aria-label="Family member"
              >
                <option value="" disabled>
                  Choose a person&hellip;
                </option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </fieldset>
          );
        })}

        {members.length > 0 ? (
          <button type="button" onClick={addRow} className="btn btn-secondary btn-sm">
            + Add {rows.length ? "another" : "a"} relationship
          </button>
        ) : null}

        {rows.length ? (
          <p className="text-sm text-ink-soft">
            Parents and children are what count as lineage &mdash; grandparents,
            cousins, and descendants are worked out automatically. Most children
            need two rows, one for each parent.
          </p>
        ) : null}
      </div>

      <div className="md:col-span-2">
        <button type="submit" className="btn btn-primary">
          Add person
        </button>
      </div>
    </form>
  );
}
