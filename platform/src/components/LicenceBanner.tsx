"use client";

import { useEffect, useState } from "react";

/**
 * The subscription reminder at the bottom of the suite: admins see it in the
 * last week before renewal; everyone sees it once payment is overdue.
 */
export default function LicenceBanner({ state, date, days, admin }: { state: "due" | "grace"; date: string; days: number; admin: boolean }) {
  const key = `iotx-licence-banner-${state}-${date}`;
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try {
      setHidden(state === "due" && sessionStorage.getItem(key) === "1");
    } catch {
      setHidden(false);
    }
  }, [key, state]);
  if (hidden) return null;
  const when = new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  const text =
    state === "due"
      ? `Your subscription renews on ${when} (${days} day${days === 1 ? "" : "s"} left).`
      : `Payment is overdue. Apps built in the Builder are paused, and the suite closes on ${when} (${days} day${days === 1 ? "" : "s"} left). Your data is safe and can be exported any time.`;
  return (
    <div
      role="status"
      style={{
        position: "fixed",
        left: "50%",
        bottom: 16,
        transform: "translateX(-50%)",
        zIndex: 60,
        maxWidth: "min(720px, calc(100vw - 32px))",
        display: "flex",
        gap: 12,
        alignItems: "center",
        padding: "10px 14px",
        borderRadius: 12,
        fontSize: 13,
        lineHeight: 1.4,
        color: state === "due" ? "#1f2937" : "#fff",
        background: state === "due" ? "#fef3c7" : "#b91c1c",
        boxShadow: "0 8px 24px rgba(0,0,0,.18)",
      }}
    >
      <span style={{ flex: 1 }}>{text}</span>
      {admin && (
        <a href="/licence" style={{ fontWeight: 600, textDecoration: "underline", whiteSpace: "nowrap", color: "inherit" }}>
          {state === "due" ? "Renew" : "Pay now"}
        </a>
      )}
      {state === "due" && (
        <button
          aria-label="Hide until next time"
          onClick={() => {
            try {
              sessionStorage.setItem(key, "1");
            } catch {}
            setHidden(true);
          }}
          style={{ background: "none", border: 0, cursor: "pointer", fontSize: 16, color: "inherit" }}
        >
          ×
        </button>
      )}
    </div>
  );
}
