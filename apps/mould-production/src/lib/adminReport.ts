import { PERMS } from "../../functions/_shared/perms";
import { slotLabel } from "../../functions/_shared/shifts";
import type { Role } from "@/lib/session";
import { printSections } from "@/lib/printPage";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const table = (head: string[], rows: string[][]) =>
  `<table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:12px"><thead><tr>${head
    .map((h) => `<th style="text-align:left;border:1px solid #ccc;padding:6px;background:#f3f4f6">${esc(h)}</th>`)
    .join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td style="border:1px solid #ccc;padding:6px">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

export function printAdminReport(users: { name: string; role: string }[], roles: Role[], settings: Record<string, string>) {
  const roleName = (k: string) => roles.find((r) => r.key === k)?.name ?? k;
  let lunch: number[] = [];
  try {
    lunch = JSON.parse(settings.lunch ?? "[]");
  } catch {}
  const e1 = Number(settings.esc1 ?? 10);
  const e2 = Number(settings.esc2 ?? 10);
  const e3 = Number(settings.esc3 ?? 10);
  const sections = [
    { title: "Users", html: table(["Name", "Role"], users.map((u) => [u.name, roleName(u.role)])) },
    {
      title: "Roles & permissions",
      html: table(
        ["Permission", ...roles.map((r) => `${r.name} (${users.filter((u) => u.role === r.key).length} users)`)],
        PERMS.map((p) => [`${p.group}: ${p.label}`, ...roles.map((r) => (r.permissions.includes(p.key) ? "✔" : ""))]),
      ),
    },
    {
      title: "Escalation & shifts",
      html: table(
        ["Setting", "Value"],
        [
          ["Operator reminded", `${e1} min after the hour closes`],
          ["Manager alerted", `${e1 + e2} min after the hour closes (+${e2})`],
          ["Admin alerted", `${e1 + e2 + e3} min after the hour closes (+${e3})`],
          ["Target", `${settings.target ?? 14} moulds per hour`],
          ["Production day", "07:00 to 07:00, 24 one-hour slots"],
          ["Lunch hours", lunch.length ? lunch.map(slotLabel).join(", ") : "None set"],
          ["Max moulds accepted per hour", settings.max_moulds ?? "60"],
          ["Time zone offset", `UTC${Number(settings.tz ?? 330) >= 0 ? "+" : ""}${(Number(settings.tz ?? 330) / 60).toFixed(1)} h`],
        ],
      ),
    },
  ];
  printSections(sections, "Admin report: users, roles and escalation");
}
