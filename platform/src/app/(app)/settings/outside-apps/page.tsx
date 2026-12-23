import OutsideApps from "@/components/OutsideApps";

/** Settings → Outside apps: other web apps and websites, connected to the suite. */
export default function OutsideAppsPage() {
  return (
    <section>
      <h2 className="text-base font-semibold">Outside apps</h2>
      <p className="mb-4 mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Web apps and websites from outside the suite: one sign-in, in the sidebar, events both ways, and their analytics here.
      </p>
      <OutsideApps />
    </section>
  );
}
