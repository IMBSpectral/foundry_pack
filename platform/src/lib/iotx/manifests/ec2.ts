import type { AppManifest } from "../types";

/**
 * EC2, the Executive Command Centre of an industry pack: one screen for owners and managers
 * with the headline numbers of every module (see lib/iotx/packs.ts). Each module reports
 * its own summary; EC2 only reads them.
 */
export const ec2: AppManifest = {
  id: "ec2",
  name: "EC2",
  desc: "Executive Command Centre",
  color: "linear-gradient(135deg,#111827,#f59e0b)",
  icon: "dashboard",
  status: "live",
  href: "/ec2",
  order: 0.5,
  features: [{ key: "ec2.view", label: "See the command centre", group: "EC2", defaults: ["owner", "admin"] }],
};
