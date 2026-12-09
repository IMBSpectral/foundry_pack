// Outbound messages for missed hours. Email goes through the platform's email service;
// WhatsApp goes through Twilio (secrets TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM).
// Both return a short status text and never throw, so a failed message can't break the escalation run.

export async function sendEmail(auth: string, to: string, subject: string, text: string): Promise<string> {
  try {
    const r = await fetch(`${process.env.FORGE_CLOUD_URL}/email/send`, {
      method: "POST",
      headers: { apikey: process.env.FORGE_ANON_KEY ?? "", "content-type": "application/json", ...(auth ? { authorization: auth } : {}) },
      body: JSON.stringify({ to, subject, text }),
    });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok) return `Email failed: ${d?.error ?? r.status}`;
    return d?.status === "captured" ? "Email kept in the Cloud outbox (no email account connected yet)" : "Email sent";
  } catch (e: any) {
    return `Email failed: ${e?.message ?? "error"}`;
  }
}

export async function sendWhatsApp(to: string, text: string): Promise<string> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  if (!sid || !token || !from) return "WhatsApp not set up (Twilio secrets missing)";
  try {
    const body = new URLSearchParams({
      From: from.startsWith("whatsapp:") ? from : `whatsapp:${from}`,
      To: `whatsapp:${to}`,
      Body: text.slice(0, 1500),
    });
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { authorization: "Basic " + btoa(`${sid}:${token}`), "content-type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!r.ok) {
      const d: any = await r.json().catch(() => ({}));
      return `WhatsApp failed: ${d?.message ?? r.status}`;
    }
    return "WhatsApp sent";
  } catch (e: any) {
    return `WhatsApp failed: ${e?.message ?? "error"}`;
  }
}
