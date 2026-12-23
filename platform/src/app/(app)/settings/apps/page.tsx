import CompanyApps from "@/components/CompanyApps";

/** Settings → Company apps: who may use each app built in the Builder. */
export default function CompanyAppsPage() {
  return (
    <section>
      <h2 className="text-base font-semibold">Company apps</h2>
      <p className="mb-4 mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Apps built in the Builder, and who in the company may sign in to each.
      </p>
      <CompanyApps />
    </section>
  );
}
