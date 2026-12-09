// Shared by the server function and the app. No imports.
export const PERMS = [
  { key: "dashboard.view", label: "View dashboard pages", group: "Dashboard" },
  { key: "recs.view", label: "View AI recommendations", group: "Dashboard" },
  { key: "assistant.use", label: "Use the AI assistant", group: "Dashboard" },
  { key: "pdf.export", label: "Download PDF reports", group: "Dashboard" },
  { key: "plan.view", label: "See the daily goal, alerts and recovery plan", group: "Daily goal" },
  { key: "entry.create", label: "Enter hourly data", group: "Hourly entry" },
  { key: "entry.log", label: "See the entry log", group: "Hourly entry" },
  { key: "entry.edit", label: "Edit and back-fill any entry", group: "Hourly entry" },
  { key: "alerts.l1", label: "See level 1 alerts (operator reminder)", group: "Alerts" },
  { key: "alerts.l2", label: "See level 2 alerts (manager)", group: "Alerts" },
  { key: "alerts.l3", label: "See level 3 alerts (admin)", group: "Alerts" },
  { key: "admin.users", label: "Manage users and their roles", group: "Admin" },
  { key: "admin.roles", label: "Create and edit roles", group: "Admin" },
  { key: "admin.settings", label: "Change escalation, target and shifts", group: "Admin" },
] as const;

export const ALL_PERMS: string[] = PERMS.map((p) => p.key);

export const DEFAULT_ROLES: { key: string; name: string; permissions: string[] }[] = [
  { key: "admin", name: "Admin", permissions: ALL_PERMS },
  {
    key: "manager",
    name: "Manager",
    permissions: ["dashboard.view", "recs.view", "assistant.use", "pdf.export", "plan.view", "entry.create", "entry.log", "entry.edit", "alerts.l1", "alerts.l2"],
  },
  { key: "operator", name: "Operator", permissions: ["entry.create", "plan.view", "alerts.l1"] },
];

export const SETTING_KEYS = [
  "esc1", "esc2", "esc3", "target", "lunch", "lunch_days", "tz", "max_moulds", "go_live",
  "rate", "workers", "shift_hours", "month_target", "admin_email", "whatsapp_to", "notify_level", "shift_assign", "shift_split",
] as const;

// esc1 = minutes after the hour closes until the operator is reminded; esc2 = minutes after that until the manager;
// esc3 = minutes after that until the admin.
// rate = boxes one worker builds per hour; workers = people on the shift; shift_hours = productive hours per day.
// target (boxes per hour) is derived: ceil(rate * workers). month_target = boxes wanted this month.
// admin_email / whatsapp_to receive missed-hour messages from notify_level upwards (1 = the first reminder).
export const DEFAULT_SETTINGS: Record<string, string> = {
  esc1: "10",
  esc2: "10",
  esc3: "10",
  target: "14",
  lunch: "[]",
  lunch_days: "{}",
  tz: "330",
  max_moulds: "60",
  go_live: "0",
  rate: "2",
  workers: "7",
  shift_hours: "8",
  month_target: "800",
  admin_email: "",
  whatsapp_to: "",
  notify_level: "1",
  shift_assign: "{}",
  shift_split: "12",
};
