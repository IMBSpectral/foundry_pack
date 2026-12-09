import { brand } from "@/brand";
/** Prints the HTML of one or more rendered pages (keeps the app's own styles). Choose "Save as PDF" in the dialog. */
export function printSections(sections: { title: string; html: string }[], heading: string) {
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .map((n) => n.outerHTML)
    .join("\n");
  const body = sections
    .map((s, i) => `<section class="pg" style="${i ? "break-before:page;" : ""}"><h2 class="pg-title">${s.title}</h2>${s.html}</section>`)
    .join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"/><title>${heading}</title><base href="${location.origin}/"/>${styles}
  <style>
  @page{size:A4 landscape;margin:10mm}
  body{background:#fff!important;padding:0;margin:0;zoom:.7;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .pg-title{font-size:20px;font-weight:700;margin:0 0 12px;border-bottom:2px solid #111;padding-bottom:6px}
  .doc-head{margin-bottom:16px}.doc-head p{color:#555;font-size:12px;margin:2px 0}
  svg{max-width:100%}.no-print,button{display:none!important}
  .pg>*{break-inside:auto}.rounded-lg,.rounded-xl,[class*="card"]{break-inside:avoid}
  </style></head><body><div style="padding:8px"><div class="doc-head"><h1 style="font-size:24px;font-weight:700;margin:0">${heading}</h1><p>${brand.title} · generated ${new Date().toLocaleString()}</p></div>${body}</div></body></html>`;
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:1200px;height:0;border:0;visibility:hidden";
  document.body.appendChild(f);
  const d = f.contentDocument!;
  d.open();
  d.write(html);
  d.close();
  setTimeout(() => {
    f.contentWindow?.focus();
    f.contentWindow?.print();
    setTimeout(() => f.remove(), 3000);
  }, 700);
}
