import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, Input, Modal, Select, Table, useAction } from "@/kit/ui";
import { addDays, KIND_LABEL, KIND_UNIT, METER_KINDS, toCsv, type MeterKind } from "@/lib/model";
import { download, RangeBar, type Meter } from "./common";

type Reading = { meter_code: string; date: string; reading: number; reset: boolean; note: string; by: string };
type SheetRow = { meter: Meter; prev: Reading | null; reading: Reading | null; consumption: number | null; days: number | null };
type Sheet = { date: string; today: string; rows: SheetRow[] };
type Val = { value: number; complete: boolean; missing: string[] } | null;
type ReportRow = { date: string; power: Val; water: Val; air: Val; gas: Val; moulds: number | null; heats: number | null; kwh_per_mould: number | null; kwh_per_heat: number | null };
type Report = {
  from: string;
  to: string;
  rows: ReportRow[];
  units: Record<MeterKind, string>;
  production: { moulding: { connected: boolean; error: string | null }; melting: { connected: boolean; error: string | null } };
  meters: Meter[];
};

const fmt = (n: number | null | undefined, dp = 2) => (n === null || n === undefined ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: dp }));
const valText = (v: Val) => (!v ? "—" : `${fmt(v.value)}${v.complete ? "" : " *"}`);

function MeterForm({ value, onClose, onSaved }: { value?: Partial<Meter>; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ id: "", code: "", name: "", kind: "power", unit: "", location: "", multiplier: "1", active: true });
  const save = useAction();
  useEffect(() => {
    if (!value) return;
    save.setError(undefined);
    setV({ id: value.id ?? "", code: value.code ?? "", name: value.name ?? "", kind: value.kind ?? "power", unit: value.unit ?? "", location: value.location ?? "", multiplier: String(value.multiplier ?? 1), active: value.active ?? true });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal
      open={!!value}
      onClose={onClose}
      title={v.id ? `Edit meter ${v.code}` : "Add meter"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void save.run(async () => { await api("meters.save", { ...v, id: v.id || undefined }); toast.success("Meter saved"); onSaved(); })}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Code"><Input value={v.code} onChange={set("code")} placeholder="EM-MAIN" /></Field>
        <Field label="Name"><Input value={v.name} onChange={set("name")} placeholder="Main incomer" /></Field>
        <Field label="Measures">
          <Select value={v.kind} onChange={set("kind")}>
            {METER_KINDS.map((k) => (
              <option key={k} value={k}>{KIND_LABEL[k]}</option>
            ))}
          </Select>
        </Field>
        <Field label="Unit" hint={`Empty: ${KIND_UNIT[v.kind as MeterKind]}`}><Input value={v.unit} onChange={set("unit")} /></Field>
        <Field label="Location"><Input value={v.location} onChange={set("location")} /></Field>
        <Field label="Multiplier" hint="CT/PT or meter factor; 1 when the meter reads directly."><Input inputMode="decimal" value={v.multiplier} onChange={set("multiplier")} /></Field>
        {v.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Active</label>}
      </div>
      <ErrorText>{save.error}</ErrorText>
    </Modal>
  );
}

export function Utilities() {
  const { can } = useSession();
  const [date, setDate] = useState("");
  const [sheet, setSheet] = useState<Sheet>();
  const [inputs, setInputs] = useState<Record<string, { reading: string; reset: boolean; note: string }>>({});
  const [range, setRange] = useState({ from: "", to: "" });
  const [rep, setRep] = useState<Report>();
  const [meter, setMeter] = useState<Partial<Meter>>();
  const load = useAction();
  const save = useAction();
  const repLoad = useAction();
  const loadSheet = useCallback(
    (d: string) =>
      load.run(async () => {
        const s = await api<Sheet>("readings.day", d ? { date: d } : {});
        setSheet(s);
        setDate(s.date);
        setInputs(Object.fromEntries(s.rows.map((r) => [r.meter.code, { reading: r.reading ? String(r.reading.reading) : "", reset: r.reading?.reset ?? false, note: r.reading?.note ?? "" }])));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const loadReport = useCallback((r: { from: string; to: string }) => repLoad.run(async () => { const x = await api<Report>("utilities.report", r); setRep(x); setRange({ from: x.from, to: x.to }); }), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void loadSheet("");
    void loadReport({ from: "", to: "" });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const edit = can("maint.edit");
  const exportCsv = () =>
    rep &&
    download(
      `utilities-${rep.from}-to-${rep.to}.csv`,
      toCsv(rep.rows, [
        { key: "date", label: "Production date" },
        { key: "power", label: `Power (${rep.units.power})`, value: (r) => r.power?.value ?? "" },
        { key: "power_c", label: "Power complete", value: (r) => (r.power ? (r.power.complete ? "yes" : `no (missing ${r.power.missing.join(" ")})`) : "") },
        { key: "water", label: `Water (${rep.units.water})`, value: (r) => r.water?.value ?? "" },
        { key: "air", label: `Compressed air (${rep.units.air})`, value: (r) => r.air?.value ?? "" },
        { key: "gas", label: `Gas (${rep.units.gas})`, value: (r) => r.gas?.value ?? "" },
        { key: "moulds", label: "Moulds (Moulding)", value: (r) => r.moulds ?? "not connected" },
        { key: "heats", label: "Heats (Melting)", value: (r) => r.heats ?? "not connected" },
        { key: "kwh_per_mould", label: "kWh per mould" },
        { key: "kwh_per_heat", label: "kWh per heat" },
      ]),
    );
  const prodState = (name: string, s: { connected: boolean; error: string | null }) => (!s.connected ? <Badge>{name}: not connected</Badge> : s.error ? <Badge tone="warn">{name}: couldn't be reached</Badge> : <Badge tone="good">{name}: connected</Badge>);
  return (
    <div className="space-y-4">
      <Card
        title="Daily meter readings"
        actions={
          <div className="flex items-center gap-1">
            {sheet && <Button size="sm" tone="ghost" onClick={() => void loadSheet(addDays(date, -1))}>←</Button>}
            <Input type="date" value={date} onChange={(e) => e.target.value && void loadSheet(e.target.value)} className="h-8 w-40" />
            {sheet && date < sheet.today && <Button size="sm" tone="ghost" onClick={() => void loadSheet(addDays(date, 1))}>→</Button>}
          </div>
        }
      >
        <p className="mb-2 text-xs text-muted-foreground">Enter each meter's cumulative reading for the production day. Consumption = (reading − previous reading) × multiplier.</p>
        <ErrorText>{load.error}</ErrorText>
        {sheet && sheet.rows.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No meters yet. {can("maint.approve") ? "Add them below." : "A maintenance manager adds them."}</p>}
        {sheet && sheet.rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-2 py-1.5">Meter</th>
                  <th className="px-2 py-1.5">Measures</th>
                  <th className="px-2 py-1.5 text-right">Previous</th>
                  <th className="px-2 py-1.5">Reading</th>
                  <th className="px-2 py-1.5">Meter reset</th>
                  <th className="px-2 py-1.5">Note</th>
                  <th className="px-2 py-1.5 text-right">Consumption</th>
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((r) => {
                  const x = inputs[r.meter.code] ?? { reading: "", reset: false, note: "" };
                  const setX = (p: Partial<typeof x>) => setInputs({ ...inputs, [r.meter.code]: { ...x, ...p } });
                  return (
                    <tr key={r.meter.code} className="border-b last:border-0">
                      <td className="px-2 py-1"><span className="font-medium">{r.meter.code}</span><span className="block text-xs text-muted-foreground">{r.meter.name}{r.meter.multiplier !== 1 ? ` · ×${r.meter.multiplier}` : ""}</span></td>
                      <td className="px-2 py-1">{KIND_LABEL[r.meter.kind]} ({r.meter.unit})</td>
                      <td className="px-2 py-1 text-right">{r.prev ? <span>{fmt(r.prev.reading, 3)}<span className="block text-[11px] text-muted-foreground">{r.prev.date}</span></span> : "—"}</td>
                      <td className="px-2 py-1"><Input inputMode="decimal" disabled={!edit} value={x.reading} onChange={(e) => setX({ reading: e.target.value })} className="h-8 w-32" /></td>
                      <td className="px-2 py-1"><input type="checkbox" disabled={!edit} checked={x.reset} onChange={(e) => setX({ reset: e.target.checked })} /></td>
                      <td className="px-2 py-1"><Input disabled={!edit} value={x.note} onChange={(e) => setX({ note: e.target.value })} className="h-8" /></td>
                      <td className="px-2 py-1 text-right">{r.consumption === null ? "—" : `${fmt(r.consumption)} ${r.meter.unit}`}{r.days !== null && r.days > 1 && r.consumption !== null && <span className="block text-[11px] text-amber-700">covers {r.days} days</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {edit && (
              <div className="mt-3 flex items-center gap-2">
                <Button
                  disabled={save.busy}
                  onClick={() =>
                    void save.run(async () => {
                      const r = await api<{ saved: number }>("readings.save", { date, readings: Object.entries(inputs).map(([meter_code, x]) => ({ meter_code, ...x })) });
                      toast.success(r.saved ? `${r.saved} reading(s) saved` : "Nothing changed");
                      await loadSheet(date);
                      await loadReport(range);
                    })
                  }
                >
                  Save readings
                </Button>
                <ErrorText>{save.error}</ErrorText>
              </div>
            )}
          </div>
        )}
      </Card>

      <Card title="Consumption per day" actions={<Button size="sm" tone="outline" disabled={!rep?.rows.length} onClick={exportCsv}>Export CSV</Button>}>
        <RangeBar from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} onShow={() => void loadReport(range)} busy={repLoad.busy}>
          {rep && <span className="flex flex-wrap gap-1 pb-2">{prodState("Moulding", rep.production.moulding)}{prodState("Melting", rep.production.melting)}</span>}
        </RangeBar>
        <ErrorText>{repLoad.error}</ErrorText>
        <p className="mb-2 text-xs text-muted-foreground">
          At most 31 days. * = not every meter of that kind has a one-day reading, so the figure is partial and isn't used per unit. kWh per mould and per heat use all power meters and need Moulding / Melting connected.
        </p>
        {rep && (
          <Table
            rows={rep.rows}
            rowKey="date"
            cols={[
              { key: "date", label: "Production date" },
              { key: "power", label: `Power (${rep.units.power})`, className: "text-right", render: (r) => valText(r.power) },
              { key: "water", label: `Water (${rep.units.water})`, className: "text-right", render: (r) => valText(r.water) },
              { key: "air", label: `Air (${rep.units.air})`, className: "text-right", render: (r) => valText(r.air) },
              { key: "gas", label: `Gas (${rep.units.gas})`, className: "text-right", render: (r) => valText(r.gas) },
              { key: "moulds", label: "Moulds", className: "text-right", render: (r) => (r.moulds === null ? <span className="text-xs text-muted-foreground">not connected</span> : fmt(r.moulds, 0)) },
              { key: "heats", label: "Heats", className: "text-right", render: (r) => (r.heats === null ? <span className="text-xs text-muted-foreground">not connected</span> : fmt(r.heats, 0)) },
              { key: "kwh_per_mould", label: "kWh / mould", className: "text-right", render: (r) => fmt(r.kwh_per_mould) },
              { key: "kwh_per_heat", label: "kWh / heat", className: "text-right", render: (r) => fmt(r.kwh_per_heat) },
            ]}
          />
        )}
      </Card>

      <Card title="Meters" actions={can("maint.approve") && <Button size="sm" onClick={() => setMeter({})}>Add meter</Button>}>
        <Table
          rows={rep?.meters ?? []}
          rowKey="code"
          empty="No meters yet."
          onRow={can("maint.approve") ? (m) => setMeter(m) : undefined}
          cols={[
            { key: "code", label: "Code", render: (m) => <span className="font-medium">{m.code}</span> },
            { key: "name", label: "Name" },
            { key: "kind", label: "Measures", render: (m) => KIND_LABEL[m.kind] },
            { key: "unit", label: "Unit" },
            { key: "location", label: "Location" },
            { key: "multiplier", label: "Multiplier", className: "text-right" },
            { key: "active", label: "", render: (m) => (!m.active ? <Badge>Inactive</Badge> : null) },
          ]}
        />
      </Card>
      <MeterForm value={meter} onClose={() => setMeter(undefined)} onSaved={() => { setMeter(undefined); void loadSheet(date); void loadReport(range); }} />
    </div>
  );
}
