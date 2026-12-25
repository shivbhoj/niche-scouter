"use client";

import { useState } from "react";
import Link from "next/link";
import type { EditorialStatus, NicheReport } from "@/lib/types";

function formatDate(d: Date) {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function formatTimestamp(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusPillStyle(status: EditorialStatus) {
  if (status === "APPROVED") {
    return {
      label: "APPROVED",
      color: "var(--ok-fg)",
      background: "var(--ok-bg)",
      border: "1px solid var(--ok-fg)",
    };
  }
  if (status === "IN_REVIEW") {
    return {
      label: "IN REVIEW",
      color: "#92400e",
      background: "#fef3c7",
      border: "1px solid #f59e0b",
    };
  }
  return {
    label: "DRAFT",
    color: "#334155",
    background: "#f1f5f9",
    border: "1px solid #cbd5e1",
  };
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  border: "1px solid var(--hairline)",
  borderRadius: 4,
  background: "#fff",
  color: "var(--ink)",
  fontSize: 14,
  lineHeight: 1.5,
  fontFamily: "inherit",
};

export function ReportView({
  report: initialReport,
  query,
  marketId,
  reviewMode = false,
}: {
  report: NicheReport;
  query: string;
  marketId: string;
  reviewMode?: boolean;
}) {
  const [report, setReport] = useState<NicheReport>(initialReport);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<NicheReport>(initialReport);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const trendMax = Math.max(...report.trend, 1);
  const pill = statusPillStyle(report.editorialStatus);
  const reviewedLabel = formatTimestamp(report.reviewedAt);

  function startEditing() {
    setDraft(structuredClone(report));
    setError(null);
    setNotice(null);
    setIsEditing(true);
  }

  function cancelEditing() {
    setDraft(structuredClone(report));
    setError(null);
    setIsEditing(false);
  }

  async function transitionStatus(action: "start_review" | "approve") {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/niches/${report.id}/editorial`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Failed to update editorial status.");
        return;
      }
      setReport((prev) => ({
        ...prev,
        editorialStatus: data.editorialStatus,
        reviewerId: data.reviewerId ?? null,
        reviewedAt: data.reviewedAt ?? null,
      }));
      setNotice(
        data.editorialStatus === "APPROVED"
          ? "Report approved and unlocked for paid delivery."
          : "Report moved to IN REVIEW."
      );
    } catch {
      setError("Network error while updating editorial status.");
    } finally {
      setSaving(false);
    }
  }

  async function saveEdits() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/niches/${report.id}/editorial`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          edits: {
            name: draft.name,
            teaser: draft.teaser,
            thesis: draft.thesis,
            audience: draft.audience,
            audienceFacts: draft.audienceFacts,
            competitors: draft.competitors,
            playbook: draft.playbook,
            ideas: draft.ideas,
            sourcing: draft.sourcing,
            risks: draft.risks,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Failed to save inline edits.");
        return;
      }
      setReport((prev) => ({
        ...prev,
        ...(data.content ?? {}),
        editorialStatus: data.editorialStatus,
        reviewerId: data.reviewerId ?? null,
        reviewedAt: data.reviewedAt ?? null,
      }));
      setIsEditing(false);
      setNotice("Inline edits saved. Status reset to IN REVIEW — approve to publish.");
    } catch {
      setError("Network error while saving edits.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main style={{ maxWidth: 980, margin: "0 auto", padding: "44px 40px 110px" }}>
      <Link href={`/results?market=${marketId}`} className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
        ← Back to results
      </Link>

      {/* Editorial Review Toolbar */}
      <div
        style={{
          marginTop: 22,
          padding: "18px 22px",
          border: "1px solid var(--hairline)",
          borderRadius: 6,
          background: "#fff",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span
              className="mono"
              style={{
                fontSize: 10,
                letterSpacing: "0.14em",
                padding: "4px 10px",
                borderRadius: 999,
                color: pill.color,
                background: pill.background,
                border: pill.border,
              }}
            >
              {pill.label}
            </span>
            {reviewMode && (
              <span className="mono" style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.1em" }}>
                Editorial review workspace
              </span>
            )}
          </div>
          <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
            {report.editorialStatus === "APPROVED" && reviewedLabel
              ? `Approved by ${report.reviewerId ?? "reviewer"} on ${reviewedLabel}`
              : report.editorialStatus === "IN_REVIEW"
              ? `In review${report.reviewerId ? ` by ${report.reviewerId}` : ""} · approval required before paid unlock`
              : "Unreviewed AI draft · move to In Review before approving"}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {!isEditing ? (
            <>
              <button
                type="button"
                onClick={startEditing}
                disabled={saving}
                className="mono"
                style={{
                  padding: "9px 16px",
                  background: "#fff",
                  color: "var(--ink)",
                  border: "1px solid var(--hairline)",
                  borderRadius: 999,
                  fontSize: 11,
                  cursor: saving ? "not-allowed" : "pointer",
                }}
              >
                Edit report
              </button>

              {report.editorialStatus === "DRAFT" && (
                <button
                  type="button"
                  onClick={() => transitionStatus("start_review")}
                  disabled={saving}
                  className="mono"
                  style={{
                    padding: "9px 16px",
                    background: "var(--ink)",
                    color: "var(--bg)",
                    border: "none",
                    borderRadius: 999,
                    fontSize: 11,
                    cursor: saving ? "not-allowed" : "pointer",
                  }}
                >
                  {saving ? "Updating…" : "Start review"}
                </button>
              )}

              {report.editorialStatus === "IN_REVIEW" && (
                <button
                  type="button"
                  onClick={() => transitionStatus("approve")}
                  disabled={saving}
                  className="mono"
                  style={{
                    padding: "9px 16px",
                    background: "var(--ok-fg)",
                    color: "#fff",
                    border: "none",
                    borderRadius: 999,
                    fontSize: 11,
                    cursor: saving ? "not-allowed" : "pointer",
                  }}
                >
                  {saving ? "Approving…" : "Approve report"}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={cancelEditing}
                disabled={saving}
                className="mono"
                style={{
                  padding: "9px 16px",
                  background: "#fff",
                  color: "var(--muted)",
                  border: "1px solid var(--hairline)",
                  borderRadius: 999,
                  fontSize: 11,
                  cursor: saving ? "not-allowed" : "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveEdits}
                disabled={saving}
                className="mono"
                style={{
                  padding: "9px 18px",
                  background: "var(--ink)",
                  color: "var(--bg)",
                  border: "none",
                  borderRadius: 999,
                  fontSize: 11,
                  cursor: saving ? "not-allowed" : "pointer",
                }}
              >
                {saving ? "Saving…" : "Save edits (set In Review)"}
              </button>
            </>
          )}
        </div>
      </div>

      {isEditing && report.editorialStatus === "APPROVED" && (
        <div
          className="mono"
          style={{
            marginTop: 12,
            padding: "10px 14px",
            background: "#fffbeb",
            border: "1px solid #f59e0b",
            color: "#92400e",
            borderRadius: 4,
            fontSize: 11,
          }}
        >
          Saving inline edits to an approved report will reset its status to IN REVIEW and clear the prior approval timestamp.
        </div>
      )}

      {error && (
        <div
          className="mono"
          style={{
            marginTop: 12,
            padding: "10px 14px",
            background: "#fef2f2",
            border: "1px solid #ef4444",
            color: "#991b1b",
            borderRadius: 4,
            fontSize: 11,
          }}
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          className="mono"
          style={{
            marginTop: 12,
            padding: "10px 14px",
            background: "#f0fdf4",
            border: "1px solid #22c55e",
            color: "#166534",
            borderRadius: 4,
            fontSize: 11,
          }}
        >
          {notice}
        </div>
      )}

      <div style={{ marginTop: 32, paddingBottom: 34, borderBottom: "1px solid var(--ink)" }}>
        <div className="mono" style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)" }}>
          <span>Full report</span><span>·</span><span>{formatDate(new Date())}</span><span>·</span><span>{query}</span>
        </div>
        {isEditing ? (
          <div style={{ marginTop: 18, display: "grid", gap: 12 }}>
            <label className="mono" style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase" }}>
              Report title
              <input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                style={{ ...inputStyle, marginTop: 6, fontSize: 22 }}
              />
            </label>
            <label className="mono" style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase" }}>
              Core thesis
              <textarea
                rows={3}
                value={draft.thesis}
                onChange={(e) => setDraft({ ...draft, thesis: e.target.value })}
                style={{ ...inputStyle, marginTop: 6 }}
              />
            </label>
          </div>
        ) : (
          <>
            <h1 className="serif" style={{ fontWeight: 400, fontSize: 60, lineHeight: 1.06, letterSpacing: "-0.02em", margin: "20px 0 18px" }}>
              {report.name}
            </h1>
            <p style={{ maxWidth: 660, fontSize: 18, lineHeight: 1.6, color: "var(--ink-soft)", margin: 0 }}>{report.thesis}</p>
          </>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 1, background: "var(--hairline)", borderBottom: "1px solid var(--hairline)" }}>
        {report.metrics.map((m) => (
          <div key={m.label} style={{ background: "var(--bg)", padding: "24px 0" }}>
            <div className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)" }}>{m.label}</div>
            <div className="serif" style={{ fontSize: 34, lineHeight: 1, marginTop: 10 }}>{m.value}</div>
          </div>
        ))}
      </div>

      <Section title="Demand trend">
        <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 130, paddingBottom: 12, borderBottom: "1px solid var(--hairline)" }}>
          {report.trend.map((v, i) => (
            <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%" }}>
              <div style={{ background: "var(--ink)", height: `${Math.round((v / trendMax) * 100)}%` }} />
            </div>
          ))}
        </div>
        <div className="mono" style={{ display: "flex", justifyContent: "space-between", marginTop: 10, fontSize: 10, color: "var(--muted)" }}>
          <span>{report.trendStart}</span><span>{report.trendNote}</span><span>{report.trendEnd}</span>
        </div>
      </Section>

      <Section title="Audience profile">
        {isEditing ? (
          <div style={{ display: "grid", gap: 16 }}>
            <textarea
              rows={4}
              value={draft.audience}
              onChange={(e) => setDraft({ ...draft, audience: e.target.value })}
              style={inputStyle}
            />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12 }}>
              {draft.audienceFacts.map((a, idx) => (
                <div key={idx} style={{ display: "grid", gap: 6 }}>
                  <span className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)" }}>{a.k}</span>
                  <input
                    value={a.v}
                    onChange={(e) => {
                      const next = [...draft.audienceFacts];
                      next[idx] = { ...next[idx], v: e.target.value };
                      setDraft({ ...draft, audienceFacts: next });
                    }}
                    style={inputStyle}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            <p style={{ fontSize: 16, lineHeight: 1.7, color: "var(--ink)", margin: "0 0 24px" }}>{report.audience}</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 1, background: "var(--hairline)" }}>
              {report.audienceFacts.map((a) => (
                <div key={a.k} style={{ background: "var(--bg)", padding: "18px 18px 18px 0" }}>
                  <div className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)" }}>{a.k}</div>
                  <div style={{ fontSize: 14, lineHeight: 1.5, marginTop: 8 }}>{a.v}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </Section>

      <Section title="Keyword clusters">
        <div style={{ display: "grid", gap: 14 }}>
          {report.keywords.map((k) => (
            <div key={k.term} style={{ display: "grid", gridTemplateColumns: "1fr 90px 90px 70px", gap: 16, alignItems: "center", paddingBottom: 14, borderBottom: "1px solid var(--hairline-soft)" }}>
              <span style={{ fontSize: 15 }}>{k.term}</span>
              <span className="mono" style={{ fontSize: 12, color: "var(--ink-soft)" }}>{k.vol}</span>
              <span className="mono" style={{ fontSize: 12, color: "var(--ink-soft)" }}>{k.kd}</span>
              <span className="mono" style={{ fontSize: 12, color: "var(--muted)", textAlign: "right" }}>{k.growth}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Competitor breakdown">
        <div style={{ display: "grid", gap: 18 }}>
          {(isEditing ? draft.competitors : report.competitors).map((c, idx) => (
            <div key={idx} style={{ display: "grid", gridTemplateColumns: "200px 1fr", gap: 24, paddingBottom: 18, borderBottom: "1px solid var(--hairline-soft)" }}>
              <div>
                <div style={{ fontSize: 15 }}>{c.name}</div>
                <div className="mono" style={{ fontSize: 10, color: "var(--muted)", marginTop: 6 }}>{c.scale}</div>
              </div>
              {isEditing ? (
                <textarea
                  rows={2}
                  value={c.gap}
                  onChange={(e) => {
                    const next = [...draft.competitors];
                    next[idx] = { ...next[idx], gap: e.target.value };
                    setDraft({ ...draft, competitors: next });
                  }}
                  style={inputStyle}
                />
              ) : (
                <div style={{ fontSize: 14, lineHeight: 1.6, color: "var(--ink-soft)" }}>{c.gap}</div>
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Monetization playbook">
        <div style={{ display: "grid", gap: 1, background: "var(--hairline)" }}>
          {(isEditing ? draft.playbook : report.playbook).map((p, idx) => (
            <div key={p.num} style={{ background: "var(--bg)", display: "grid", gridTemplateColumns: "34px 190px 1fr 110px", gap: 20, padding: "20px 0", alignItems: "start" }}>
              <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>{p.num}</span>
              {isEditing ? (
                <>
                  <input
                    value={p.title}
                    onChange={(e) => {
                      const next = [...draft.playbook];
                      next[idx] = { ...next[idx], title: e.target.value };
                      setDraft({ ...draft, playbook: next });
                    }}
                    style={inputStyle}
                  />
                  <textarea
                    rows={3}
                    value={p.body}
                    onChange={(e) => {
                      const next = [...draft.playbook];
                      next[idx] = { ...next[idx], body: e.target.value };
                      setDraft({ ...draft, playbook: next });
                    }}
                    style={inputStyle}
                  />
                </>
              ) : (
                <>
                  <span style={{ fontSize: 15, lineHeight: 1.35 }}>{p.title}</span>
                  <span style={{ fontSize: 14, lineHeight: 1.6, color: "var(--ink-soft)" }}>{p.body}</span>
                </>
              )}
              <span className="mono" style={{ fontSize: 11, color: "var(--ink)", textAlign: "right" }}>{p.margin}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Product & content ideas">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          {(isEditing ? draft.ideas : report.ideas).map((item, idx) =>
            isEditing ? (
              <textarea
                key={idx}
                rows={2}
                value={item}
                onChange={(e) => {
                  const next = [...draft.ideas];
                  next[idx] = e.target.value;
                  setDraft({ ...draft, ideas: next });
                }}
                style={inputStyle}
              />
            ) : (
              <div key={idx} style={{ padding: 18, border: "1px solid var(--hairline)", borderRadius: 3, background: "#fff", fontSize: 14, lineHeight: 1.55, color: "var(--ink)" }}>
                {item}
              </div>
            )
          )}
        </div>
      </Section>

      <Section title="Sourcing notes">
        <div style={{ display: "grid", gap: 12 }}>
          {(isEditing ? draft.sourcing : report.sourcing).map((s, idx) => (
            <div key={idx} style={{ display: "grid", gridTemplateColumns: "14px 1fr", gap: 12, fontSize: 15, lineHeight: 1.65, color: "var(--ink)" }}>
              <span className="mono" style={{ color: "var(--muted)" }}>/</span>
              {isEditing ? (
                <textarea
                  rows={2}
                  value={s}
                  onChange={(e) => {
                    const next = [...draft.sourcing];
                    next[idx] = e.target.value;
                    setDraft({ ...draft, sourcing: next });
                  }}
                  style={inputStyle}
                />
              ) : (
                <span>{s}</span>
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Risk factors">
        <div style={{ display: "grid", gap: 16 }}>
          {(isEditing ? draft.risks : report.risks).map((r, idx) => (
            <div key={idx} style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: 20, paddingBottom: 16, borderBottom: "1px solid var(--hairline-soft)" }}>
              <span className="mono" style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--muted)" }}>{r.level}</span>
              {isEditing ? (
                <textarea
                  rows={2}
                  value={r.body}
                  onChange={(e) => {
                    const next = [...draft.risks];
                    next[idx] = { ...next[idx], body: e.target.value };
                    setDraft({ ...draft, risks: next });
                  }}
                  style={inputStyle}
                />
              ) : (
                <span style={{ fontSize: 14, lineHeight: 1.6, color: "var(--ink-soft)" }}>{r.body}</span>
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Sources" noBorder>
        <div style={{ display: "grid", gap: 10 }}>
          {report.sources.map((s, i) => (
            <div key={i} className="mono" style={{ display: "grid", gridTemplateColumns: "1fr 130px", gap: 16, paddingBottom: 10, borderBottom: "1px solid var(--hairline-soft)", fontSize: 11, color: "var(--ink-soft)" }}>
              <span>{s.title}</span><span style={{ color: "var(--muted)", textAlign: "right" }}>{s.when}</span>
            </div>
          ))}
        </div>
      </Section>
    </main>
  );
}

function Section({ title, children, noBorder }: { title: string; children: React.ReactNode; noBorder?: boolean }) {
  return (
    <section style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 48, padding: "44px 0", borderBottom: noBorder ? undefined : "1px solid var(--hairline)" }}>
      <h2 className="mono" style={{ fontSize: 10, letterSpacing: "0.16em", textTransform: "uppercase", color: "var(--muted)", margin: 0 }}>{title}</h2>
      <div>{children}</div>
    </section>
  );
}
