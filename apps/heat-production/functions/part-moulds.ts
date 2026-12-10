// Reads moulds per part from the Mould Production app's read-only API (parts with moulds + the full master list).
// Optional link, set per client as server secrets:
//   MOULD_API_URL       the Mould Production app's functions/api URL
//   MOULD_ANON_KEY      that project's anon key
//   MOULD_ORIGIN        that app's published address (it answers from its live database for its own site)
//   PART_MOULDS_API_KEY the read-only API key issued by the Mould Production app
// The keys stay here on the server; the browser only calls this function.
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

export default async function (_req: Request) {
  const source = process.env.MOULD_API_URL;
  const anon = process.env.MOULD_ANON_KEY ?? "";
  const origin = process.env.MOULD_ORIGIN ?? "";
  const key = process.env.PART_MOULDS_API_KEY;
  if (!source || !key) return json({ error: "The link to the Mould Production app is not set up (MOULD_API_URL, PART_MOULDS_API_KEY)." }, 503);
  try {
    // On a PC test setup the address is localhost, which inside the function container is the container: use the PC's IP.
    let url = source;
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(?=[:/])/.test(url)) {
      try {
        const dns = await import("node:dns");
        const { address } = await dns.promises.lookup("host.docker.internal", { family: 4 });
        url = url.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1)/, `$1${address}`);
      } catch {}
    }
    const r = await fetch(url, { headers: { apikey: anon, "x-api-key": key, ...(origin ? { origin, referer: origin + "/" } : {}) } });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok) return json({ error: d?.error ?? `Mould Production answered ${r.status}` }, 502);
    const map = (p: any) => ({
      part_no: String(p.part_no ?? ""),
      part_name: String(p.part_name ?? ""),
      customer: p.customer ? String(p.customer) : "",
      total_moulds: Number(p.moulds_ready ?? p.total_moulds) || 0,
    });
    const parts = (Array.isArray(d.parts) ? d.parts : []).map(map);
    const master = (Array.isArray(d.master) ? d.master : []).map(map);
    return json({ count: parts.length, parts, master_count: master.length, master, has_master: Array.isArray(d.master), keys: Object.keys(d) });
  } catch (e: any) {
    return json({ error: e?.message ?? "Could not reach the Mould Production app." }, 502);
  }
}
