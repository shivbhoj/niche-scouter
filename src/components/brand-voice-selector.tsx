"use client";

import Link from "next/link";
import { useAppUi } from "@/lib/app-ui";

export function BrandVoiceSelector() {
  const { me, brandVoices, activeVoiceId, selectVoice } = useAppUi();

  if (!me.signedIn) return null;

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        marginTop: 14,
        padding: "6px 12px",
        background: "#fff",
        border: "1px solid var(--hairline)",
        borderRadius: 999,
        fontSize: 12,
      }}
    >
      <span
        className="mono"
        style={{
          fontSize: 9,
          letterSpacing: "0.14em",
          textTransform: "uppercase",
          color: "var(--muted)",
        }}
      >
        Brand voice
      </span>
      <select
        aria-label="Active brand voice profile"
        value={activeVoiceId ?? ""}
        onChange={(e) => selectVoice(e.target.value || null)}
        style={{
          border: "none",
          outline: "none",
          background: "transparent",
          fontSize: 12,
          color: "var(--ink)",
          cursor: "pointer",
        }}
      >
        <option value="">Default editorial voice</option>
        {brandVoices.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
      </select>
      <Link
        href="/dashboard"
        className="mono"
        style={{
          fontSize: 10,
          color: "var(--muted)",
          textDecoration: "underline",
          paddingLeft: 6,
          borderLeft: "1px solid var(--hairline)",
        }}
      >
        Manage
      </Link>
    </div>
  );
}
