import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { filterParts, partLabel, type Part, type PartRef } from "@/lib/parts";
import { cn } from "@/lib/utils";

/** A searchable dropdown over the Master Part Data: type a part number, part name or customer. */
export default function PartPicker({ id, parts, value, onChange, disabled }: { id: string; parts: Part[]; value: PartRef | null; onChange: (p: Part) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => filterParts(parts, q), [parts, q]);
  const label = partLabel(value);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (p: Part) => {
    onChange(p);
    setOpen(false);
    setQ("");
  };

  return (
    <div ref={box} className="relative">
      <div className="relative">
        <Input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={id + "-list"}
          autoComplete="off"
          disabled={disabled}
          placeholder={label || "Search part number or name"}
          value={open ? q : label}
          onFocus={() => setOpen(true)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, matches.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter" && open) { e.preventDefault(); if (matches[active]) pick(matches[active]); }
            else if (e.key === "Escape") setOpen(false);
          }}
          className="pr-9"
        />
        <ChevronsUpDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden />
      </div>
      {open && (
        <ul id={id + "-list"} role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border bg-popover p-1 text-sm shadow-md">
          {matches.length === 0 && <li className="p-3 text-muted-foreground">No part matches. Ask an admin to add it in Master Part Data.</li>}
          {matches.map((p, i) => {
            const selected = value?.part_no === p.part_no && value?.part_name === p.part_name;
            return (
              <li
                key={p.id}
                role="option"
                aria-selected={selected}
                onMouseDown={(e) => { e.preventDefault(); pick(p); }}
                onMouseEnter={() => setActive(i)}
                className={cn("flex cursor-pointer items-start gap-2 rounded-sm px-2 py-1.5", i === active && "bg-accent")}
              >
                <Check className={cn("mt-0.5 h-4 w-4 shrink-0", selected ? "opacity-100" : "opacity-0")} aria-hidden />
                <span className="min-w-0">
                  <span className="block font-medium tabular-nums">{p.part_no}</span>
                  <span className="block truncate text-xs text-muted-foreground">{p.part_name} · {p.customer}{p.mould_no ? ` · Mould ${p.mould_no}` : ""}{p.source === "product" ? " · Product & Engineering" : ""}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Multi-select: pick parts from the searchable list; chosen parts show as removable chips. */
export function PartMulti({ id, parts, value, onToggle, disabled }: { id: string; parts: Part[]; value: PartRef[]; onToggle: (p: Part) => void; disabled?: boolean }) {
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((v) => (
            <li key={v.part_no + v.part_name} className="flex items-center gap-1 rounded-full border bg-muted px-2 py-0.5 text-xs">
              <span className="max-w-[16rem] truncate">{partLabel(v)}</span>
              {!disabled && (
                <button type="button" aria-label={"Remove " + partLabel(v)} onClick={() => onToggle({ id: "", customer: "", mould_no: "", ...v })} className="rounded-full p-0.5 hover:bg-background">
                  <X className="h-3 w-3" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <PartPicker id={id} parts={parts} value={null} onChange={(p) => { if (!value.some((v) => v.part_no === p.part_no && v.part_name === p.part_name)) onToggle(p); }} disabled={disabled} />
    </div>
  );
}
