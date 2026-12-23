import ExportPanel from "@/components/ExportPanel";

/** Settings → Export: the company's data, any time. */
export default function ExportPage() {
  return (
    <section>
      <h2 className="text-base font-semibold">Export</h2>
      <p className="mb-4 mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Take a copy of your company&apos;s data whenever you like. It stays available even if the subscription lapses.
      </p>
      <ExportPanel />
    </section>
  );
}
