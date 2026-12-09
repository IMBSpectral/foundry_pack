import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Option {
  value: string;
  label: string;
  sub?: string;
}

/** A dropdown with a search box. Filters by value, label and sub text. */
export function SearchSelect({ id, value, onChange, options, placeholder = "Select", searchPlaceholder = "Search…", className }: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter((o) => `${o.value} ${o.label} ${o.sub ?? ""}`.toLowerCase().includes(s)) : options;
  }, [q, options]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => root.current && !root.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    input.current?.focus();
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    setQ("");
  };
  const current = options.find((o) => o.value === value);

  return (
    <div ref={root} className={cn("relative", className)}>
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => { setOpen((o) => !o); setHi(0); }}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className={cn("truncate", !current && "text-muted-foreground")}>{current ? current.label : placeholder}</span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>
      {open && (
        <div className="absolute z-50 mt-1 w-full min-w-[220px] rounded-md border bg-popover text-popover-foreground shadow-lg">
          <div className="flex items-center gap-2 border-b px-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              ref={input}
              value={q}
              placeholder={searchPlaceholder}
              aria-label="Search options"
              onChange={(e) => { setQ(e.target.value); setHi(0); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, list.length - 1)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
                else if (e.key === "Enter") { e.preventDefault(); if (list[hi]) pick(list[hi].value); }
                else if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
              }}
              className="h-9 w-full bg-transparent text-sm outline-none"
            />
          </div>
          <ul role="listbox" className="max-h-56 overflow-auto p-1">
            {list.length === 0 && <li className="px-2 py-3 text-center text-sm text-muted-foreground">No match</li>}
            {list.map((o, i) => (
              <li key={o.value} role="option" aria-selected={o.value === value}>
                <button
                  type="button"
                  onMouseEnter={() => setHi(i)}
                  onClick={() => pick(o.value)}
                  className={cn("flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-sm", i === hi && "bg-accent text-accent-foreground")}
                >
                  <Check className={cn("mt-0.5 h-4 w-4 shrink-0", o.value === value ? "opacity-100" : "opacity-0")} />
                  <span className="min-w-0">
                    <span className="block truncate">{o.label}</span>
                    {o.sub && <span className="block truncate text-xs text-muted-foreground">{o.sub}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
