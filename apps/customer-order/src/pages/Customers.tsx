import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, Modal, Search, Select, Table, Textarea, useAction } from "@/kit/ui";
import { CUSTOMER_STATUS_LABEL, CUSTOMER_STATUSES, toCsv, type Contact } from "@/lib/model";
import { customerBadge, DispatchNote, download, orderBadge, type Customer, type DispatchState, type Order } from "./common";
import { OrderForm } from "./OrderForm";

type Row = Customer & { open_orders: number; open_pieces: number };

export function Customers() {
  const nav = useNavigate();
  const { can } = useSession();
  const [rows, setRows] = useState<Row[]>();
  const [terms, setTerms] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [adding, setAdding] = useState(false);
  const load = useAction();
  const refresh = useCallback(
    () =>
      load.run(async () => {
        const r = await api<{ customers: Row[]; paymentTerms: string[] }>("customers.list");
        setRows(r.customers);
        setTerms(r.paymentTerms);
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => void refresh(), [refresh]);
  const s = q.trim().toLowerCase();
  const shown = (rows ?? []).filter((r) => (!status || r.status === status) && (!s || [r.customer_id, r.code, r.name, r.tax_id].some((x) => x.toLowerCase().includes(s))));
  const exportCsv = () =>
    download(
      "customers.csv",
      toCsv(shown, [
        { key: "customer_id", label: "Customer ID" },
        { key: "code", label: "Code" },
        { key: "name", label: "Name" },
        { key: "tax_id", label: "GST / tax ID" },
        { key: "payment_terms", label: "Payment terms" },
        { key: "status", label: "Status" },
        { key: "billing_address", label: "Billing address" },
        { key: "shipping_address", label: "Shipping address" },
        { key: "contacts", label: "Contacts", value: (r) => r.contacts.map((c) => [c.name, c.role, c.phone, c.email].filter(Boolean).join(" / ")).join("; ") },
        { key: "open_orders", label: "Open orders" },
        { key: "open_pieces", label: "Pieces still to dispatch" },
      ]),
    );
  return (
    <div className="space-y-4">
      <Card title="Customers" actions={can("customers.edit") && <Button size="sm" onClick={() => setAdding(true)}>New customer</Button>}>
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Search value={q} onChange={setQ} placeholder="Search name, code, ID, GST" />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-36">
            <option value="">All statuses</option>
            {CUSTOMER_STATUSES.map((k) => <option key={k} value={k}>{CUSTOMER_STATUS_LABEL[k]}</option>)}
          </Select>
          <span className="flex-1" />
          <Button tone="outline" disabled={!shown.length} onClick={exportCsv}>Export CSV</Button>
        </div>
        <ErrorText>{load.error}</ErrorText>
        <Table
          rows={shown}
          rowKey="customer_id"
          onRow={(r) => nav(`/customers/${r.customer_id}`)}
          empty={rows ? "No customers yet." : "Loading…"}
          cols={[
            { key: "customer_id", label: "ID", render: (r) => <span className="font-medium">{r.customer_id}</span> },
            { key: "code", label: "Code" },
            { key: "name", label: "Name" },
            { key: "tax_id", label: "GST / tax ID" },
            { key: "payment_terms", label: "Terms" },
            { key: "open_orders", label: "Open orders", className: "text-right" },
            { key: "open_pieces", label: "Pieces to dispatch", className: "text-right", render: (r) => r.open_pieces.toLocaleString() },
            { key: "status", label: "Status", render: (r) => customerBadge(r.status) },
          ]}
        />
      </Card>
      <CustomerForm open={adding} terms={terms} onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); nav(`/customers/${id}`); }} />
    </div>
  );
}

const blankContact = (): Contact => ({ name: "", role: "", phone: "", email: "" });
const blank = (): Omit<Customer, "customer_id" | "updated_at" | "updated_by"> => ({ code: "", name: "", tax_id: "", billing_address: "", shipping_address: "", contacts: [blankContact()], payment_terms: "", status: "active", notes: "" });

export function CustomerForm({ open, customer, terms, onClose, onSaved }: { open: boolean; customer?: Customer; terms: string[]; onClose: () => void; onSaved: (id: string) => void }) {
  const [v, setV] = useState(blank());
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV(customer ? { ...customer, contacts: customer.contacts.length ? customer.contacts : [blankContact()] } : blank());
  }, [open, customer]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const setC = (i: number, k: keyof Contact) => (e: { target: { value: string } }) => setV({ ...v, contacts: v.contacts.map((c, j) => (j === i ? { ...c, [k]: e.target.value } : c)) });
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={customer ? `Edit ${customer.name}` : "New customer"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void save.run(async () => { const r = await api<{ customer_id: string }>("customers.save", { customer_id: customer?.customer_id, data: v }); toast.success(customer ? "Saved" : `${r.customer_id} added`); onSaved(r.customer_id); })}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Code" hint="Short code, e.g. ACME."><Input value={v.code} onChange={set("code")} /></Field>
        <Field label="Name" className="sm:col-span-2"><Input value={v.name} onChange={set("name")} placeholder="Acme Castings" /></Field>
        <Field label="GST / tax ID"><Input value={v.tax_id} onChange={set("tax_id")} placeholder="27ABCDE1234F1Z5" /></Field>
        <Field label="Payment terms">
          {terms.length ? (
            <Select value={v.payment_terms} onChange={set("payment_terms")}>
              <option value="">—</option>
              {[...new Set([...terms, ...(v.payment_terms ? [v.payment_terms] : [])])].map((t) => <option key={t}>{t}</option>)}
            </Select>
          ) : (
            <Input value={v.payment_terms} onChange={set("payment_terms")} />
          )}
        </Field>
        <Field label="Status">
          <Select value={v.status} onChange={set("status")}>
            {CUSTOMER_STATUSES.map((k) => <option key={k} value={k}>{CUSTOMER_STATUS_LABEL[k]}</option>)}
          </Select>
        </Field>
        <Field label="Billing address" className="sm:col-span-3 lg:col-span-1"><Textarea value={v.billing_address} onChange={set("billing_address")} /></Field>
        <Field label="Shipping address" hint="Leave empty when it's the billing address." className="sm:col-span-3 lg:col-span-2"><Textarea value={v.shipping_address} onChange={set("shipping_address")} /></Field>
        <div className="space-y-2 sm:col-span-3">
          <p className="text-xs font-medium text-muted-foreground">Contacts</p>
          {v.contacts.map((c, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-9">
              <Input className="sm:col-span-2" placeholder="Name" value={c.name} onChange={setC(i, "name")} />
              <Input className="sm:col-span-2" placeholder="Role (buyer, quality…)" value={c.role} onChange={setC(i, "role")} />
              <Input className="sm:col-span-2" placeholder="Phone" value={c.phone} onChange={setC(i, "phone")} />
              <Input className="sm:col-span-2" placeholder="Email" value={c.email} onChange={setC(i, "email")} />
              <Button size="sm" tone="ghost" onClick={() => setV({ ...v, contacts: v.contacts.filter((_, j) => j !== i) })} aria-label="Remove contact">✕</Button>
            </div>
          ))}
          <Button size="sm" tone="outline" onClick={() => setV({ ...v, contacts: [...v.contacts, blankContact()] })}>Add contact</Button>
        </div>
        <Field label="Notes" className="sm:col-span-3"><Textarea value={v.notes} onChange={set("notes")} /></Field>
      </div>
      <div className="mt-3"><ErrorText>{save.error}</ErrorText></div>
    </Modal>
  );
}

type Detail = { customer: Customer; orders: Order[]; dispatchState: DispatchState; paymentTerms: string[] };

export function CustomerDetail() {
  const { customerId = "" } = useParams();
  const nav = useNavigate();
  const { can } = useSession();
  const [d, setD] = useState<Detail>();
  const [editing, setEditing] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Detail>("customers.get", { customer_id: customerId }))), [customerId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  if (!d) return load.error ? <ErrorText>{load.error}</ErrorText> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const c = d.customer;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/customers" className="text-sm text-muted-foreground hover:underline">← Customers</Link>
        <h1 className="text-xl font-semibold">{c.name}</h1>
        <span className="text-sm text-muted-foreground">{c.customer_id} · {c.code}</span>
        {customerBadge(c.status)}
        <span className="flex-1" />
        {can("customers.edit") && <Button size="sm" tone="outline" onClick={() => setEditing(true)}>Edit</Button>}
        {can("orders.edit") && c.status !== "inactive" && <Button size="sm" onClick={() => setOrdering(true)}>New order</Button>}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Details">
          <dl className="space-y-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">GST / tax ID</dt><dd>{c.tax_id || "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Payment terms</dt><dd>{c.payment_terms || "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Billing address</dt><dd className="whitespace-pre-wrap">{c.billing_address || "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Shipping address</dt><dd className="whitespace-pre-wrap">{c.shipping_address || "Same as billing"}</dd></div>
            {c.notes && <div><dt className="text-xs text-muted-foreground">Notes</dt><dd className="whitespace-pre-wrap">{c.notes}</dd></div>}
          </dl>
        </Card>
        <Card title="Contacts" className="lg:col-span-2">
          <Table
            rows={c.contacts.map((x, i) => ({ ...x, id: String(i) }))}
            empty="No contacts."
            cols={[
              { key: "name", label: "Name" },
              { key: "role", label: "Role" },
              { key: "phone", label: "Phone" },
              { key: "email", label: "Email" },
            ]}
          />
        </Card>
      </div>
      {can("orders.view") && (
        <Card title="Orders">
          <DispatchNote state={d.dispatchState} />
          <Table
            rows={d.orders}
            rowKey="order_id"
            onRow={(o) => nav(`/orders/${o.order_id}`)}
            empty="No orders yet."
            cols={[
              { key: "order_id", label: "Order", render: (o) => <span className="font-medium">{o.order_id}</span> },
              { key: "order_date", label: "Date" },
              { key: "po_no", label: "Customer PO" },
              { key: "parts", label: "Parts", render: (o) => <span className="text-xs">{[...new Set(o.lines.map((l) => l.part_no))].join(", ")}</span> },
              { key: "pieces_ordered", label: "Pieces", className: "text-right", render: (o) => o.pieces_ordered.toLocaleString() },
              { key: "pieces_balance", label: "Still to dispatch", className: "text-right", render: (o) => (o.status === "approved" ? o.pieces_balance.toLocaleString() : "—") },
              { key: "status", label: "Status", render: (o) => orderBadge(o) },
            ]}
          />
        </Card>
      )}
      <CustomerForm open={editing} customer={c} terms={d.paymentTerms} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void refresh(); }} />
      <OrderForm open={ordering} customerId={c.customer_id} onClose={() => setOrdering(false)} onSaved={(id) => { setOrdering(false); nav(`/orders/${id}`); }} />
    </div>
  );
}
