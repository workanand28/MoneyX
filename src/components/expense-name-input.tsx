"use client";

import { useId, useMemo, useState } from "react";
import { History, Search } from "lucide-react";
import {
  normalizeExpenseName,
  suggestExpenseNames,
  type ExpenseHistoryEntry,
} from "@/lib/expense-suggestions";

/** The typed part of a suggestion in normal weight, the rest in bold. */
function Highlighted({ name, query }: { name: string; query: string }) {
  const typed = query.trim().toLowerCase();
  const lower = name.toLowerCase();
  // Prefer a match at the start of a word, as "trim" in "Beard trimmer".
  const at = typed
    ? [
        0,
        ...[...lower.matchAll(/\s+/g)].map((m) => m.index + m[0].length),
      ].find((start) => lower.startsWith(typed, start))
    : undefined;
  if (at === undefined) return <span className="font-semibold">{name}</span>;
  return (
    <span>
      <span className="font-semibold">{name.slice(0, at)}</span>
      {name.slice(at, at + typed.length)}
      <span className="font-semibold">{name.slice(at + typed.length)}</span>
    </span>
  );
}

/**
 * "What was it for?" with suggestions as you type: the user's own past
 * expenses first, then everyday ones. A combobox, so arrow keys move through
 * the list, Enter picks, Escape closes, and screen readers announce it.
 */
export function ExpenseNameInput({
  className,
  history,
  label,
  onChange,
  placeholder,
  value,
}: {
  className: string;
  history: ExpenseHistoryEntry[];
  label: string;
  onChange: (value: string) => void;
  placeholder?: string;
  value: string;
}) {
  const id = useId();
  const listId = `${id}-suggestions`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const suggestions = useMemo(
    () => suggestExpenseNames(value, history),
    [value, history],
  );
  const showing = open && suggestions.length > 0;

  function pick(name: string) {
    onChange(name);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div className="relative text-sm font-medium">
      <label htmlFor={id}>{label}</label>
      <input
        aria-activedescendant={
          showing && active >= 0 ? `${listId}-${active}` : undefined
        }
        aria-autocomplete="list"
        // Only while the list exists: a reference to a missing id is invalid.
        aria-controls={showing ? listId : undefined}
        aria-expanded={showing}
        autoComplete="off"
        autoFocus
        className={className}
        id={id}
        maxLength={200}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
        onChange={(event) => {
          onChange(event.currentTarget.value);
          setOpen(true);
          setActive(-1);
        }}
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!showing) {
              setOpen(true);
              return;
            }
            // Cycles through the suggestions and back to what was typed (-1).
            const step = event.key === "ArrowDown" ? 1 : -1;
            const positions = suggestions.length + 1;
            setActive(
              (current) => ((current + 1 + step + positions) % positions) - 1,
            );
          } else if (event.key === "Enter" && showing && active >= 0) {
            // Picks the suggestion instead of submitting the form.
            event.preventDefault();
            pick(suggestions[active]!.name);
          } else if (event.key === "Escape" && showing) {
            event.preventDefault();
            setOpen(false);
            setActive(-1);
          }
        }}
        placeholder={placeholder}
        required
        role="combobox"
        value={value}
      />
      {showing ? (
        <ul
          aria-label={`Suggestions for ${label}`}
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
          id={listId}
          role="listbox"
        >
          {suggestions.map((suggestion, index) => {
            const Icon = suggestion.fromHistory ? History : Search;
            return (
              <li
                aria-selected={index === active}
                className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 font-normal ${
                  index === active ? "bg-secondary" : "hover:bg-secondary"
                }`}
                id={`${listId}-${index}`}
                key={normalizeExpenseName(suggestion.name)}
                // Keeps focus in the box, so blur does not close the list first.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(suggestion.name)}
                onMouseEnter={() => setActive(index)}
                role="option"
              >
                <Icon
                  aria-hidden="true"
                  className="shrink-0 text-muted-foreground"
                  size={16}
                />
                <span className="min-w-0 flex-1 truncate">
                  <Highlighted name={suggestion.name} query={value} />
                </span>
                {suggestion.uses > 1 ? (
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {suggestion.uses}×
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
