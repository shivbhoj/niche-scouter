"use client";

import { useState } from "react";
import Link from "next/link";
import type { NicheReport } from "@/lib/types";
import { ContentStudioEditor } from "@/components/content-studio-editor";
import { CHANNEL_CONFIGS } from "@/lib/content-studio/formatters";
import { APPROVAL_LABELS } from "@/lib/content-studio/workflow";
import type {
  AdapterStatusSummary,
  ChannelType,
  SerializedDraft,
  SourceSeed,
} from "@/lib/content-studio/types";

function formatDate(d: Date) {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

interface ReportViewProps {
  report: NicheReport;
  query: string;
  marketId: string;
  initialDrafts?: SerializedDraft[];
  initialDraftId?: string | null;
  adapters?: AdapterStatusSummary;
}

const DEFAULT_ADAPTERS: AdapterStatusSummary = {
  webhook: { configured: false, label: "Generic Webhook" },
  cms: { configured: false, provider: "ghost", label: "CMS Adapter (Ghost / REST)" },
};

export function ReportView({
  report,
  query,
  marketId,
  initialDrafts = [],
  initialDraftId = null,
  adapters = DEFAULT_ADAPTERS,
}: ReportViewProps) {
  const trendMax = Math.max(...report.trend, 1);

  const [drafts, setDrafts] = useState<SerializedDraft[]>(initialDrafts);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(
    initialDraftId && initialDrafts.some((d) => d.id === initialDraftId)
      ? initialDraftId
      : initialDrafts.length > 0
        ? initialDrafts[0].id
        : null
  );
  const [studioOpen, setStudioOpen] = useState<boolean>(
    Boolean(initialDraftId) || initialDrafts.length > 0
  );
  const [creatingKey, setCreatingKey] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  const handleSeedDraft = async (
    key: string,
    sourceSeed: SourceSeed,
    channelType: ChannelType = "blog"
  ) => {
    setCreatingKey(key);
    setCreateError(null);
    try {
      const res = await fetch("/api/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nicheId: report.id,
          channelType,
          sourceSeed,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.error || "Could not create draft.");
        return;
      }
      const created = data.draft as SerializedDraft;
      setDrafts((prev) => [created, ...prev]);
      setActiveDraftId(created.id);
      setStudioOpen(true);
      requestAnimationFrame(() => {
        document.getElementById("content-studio")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch {
      setCreateError("Network error while creating draft. Please try again.");
    } finally {
      setCreatingKey(null);
    }
  };

  const handleDraftUpdated = (updated: SerializedDraft) => {
    setDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
  };

  const handleDraftDeleted = (deletedId: string) => {
    setDrafts((prev) => {
      const remaining = prev.filter((d) => d.id !== deletedId);
      setActiveDraftId(remaining[0]?.id ?? null);
      if (remaining.length === 0) setStudioOpen(false);
      return remaining;
    });
  };

  const topKeywords = report.keywords.slice(0, 5).map((k) => k.term);

  return (
    <main style={{ maxWidth: 1080, margin: "0 auto", padding: "44px 40px 110px" }}>
      <Link href={`/results?market=${marketId}`} className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
        ← Back to results
      </Link>

      <div style={{ marginTop: 32, paddingBottom: 34, borderBottom: "1px solid var(--ink)" }}>
        <div className="mono" style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)" }}>
          <span>Full report</span><span>·</span><span>{formatDate(new Date())}</span><span>·</span><span>{query}</span>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 24, flexWrap: "wrap" }}>
          <h1 className="serif" style={{ fontWeight: 400, fontSize: 60, lineHeight: 1.06, letterSpacing: "-0.02em", margin: "20px 0 18px" }}>
            {report.name}
          </h1>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
            {drafts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setStudioOpen((v) => !v);
                  if (!activeDraftId && drafts[0]) setActiveDraftId(drafts[0].id);
                }}
                className="chip-hover"
                style={{
                  padding: "9px 16px",
                  background: "var(--white)",
                  color: "var(--ink)",
                  border: "1px solid var(--hairline)",
                  borderRadius: 999,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                {studioOpen ? "Hide Content Studio" : `Open Content Studio (${drafts.length})`}
              </button>
            )}
            <button
              type="button"
              disabled={creatingKey !== null}
              onClick={() =>
                void handleSeedDraft("header-quick", {
                  sourceType: "idea",
                  sourceLabel: report.ideas[0] ?? `${report.name} Launch Guide`,
                  sourceDetail: report.thesis,
                  targetKeywords: topKeywords,
                  checkedKeywords: [],
                })
              }
              className="btn-hover"
              style={{
                padding: "9px 18px",
                background: "var(--ink)",
                color: "var(--bg)",
                border: "none",
                borderRadius: 999,
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              {creatingKey === "header-quick" ? "Seeding draft…" : "+ New content draft"}
            </button>
          </div>
        </div>
        <p style={{ maxWidth: 660, fontSize: 18, lineHeight: 1.6, color: "var(--ink-soft)", margin: 0 }}>{report.thesis}</p>
      </div>

      {createError && (
        <div
          role="alert"
          style={{
            marginTop: 18,
            padding: "10px 14px",
            background: "#fdf1ef",
            color: "#9f2b1c",
            border: "1px solid #f2c9c2",
            borderRadius: 3,
            fontSize: 13,
          }}
        >
          {createError}
        </div>
      )}

      {/* Saved Drafts Quick Bar when studio is collapsed */}
      {!studioOpen && drafts.length > 0 && (
        <div
          style={{
            marginTop: 20,
            padding: "14px 18px",
            background: "var(--white)",
            border: "1px solid var(--hairline)",
            borderRadius: 4,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className="mono" style={{ fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)" }}>
              Saved drafts ({drafts.length})
            </span>
            {drafts.slice(0, 3).map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  setActiveDraftId(d.id);
                  setStudioOpen(true);
                }}
                className="chip-hover"
                style={{
                  padding: "5px 11px",
                  borderRadius: 999,
                  border: "1px solid var(--hairline)",
                  background: "var(--bg)",
                  color: "var(--ink)",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                {d.title.slice(0, 34)}{d.title.length > 34 ? "…" : ""} ·{" "}
                <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                  {CHANNEL_CONFIGS[d.channelType].shortLabel} · {APPROVAL_LABELS[d.approvalStatus]}
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              if (!activeDraftId && drafts[0]) setActiveDraftId(drafts[0].id);
              setStudioOpen(true);
            }}
            className="mono"
            style={{ background: "none", border: "none", fontSize: 11, color: "var(--ink)", cursor: "pointer" }}
          >
            Resume studio →
          </button>
        </div>
      )}

      {/* Inline Content Studio Workspace */}
      {studioOpen && activeDraftId && (
        <ContentStudioEditor
          report={report}
          drafts={drafts}
          activeDraftId={activeDraftId}
          adapters={adapters}
          onSelectDraft={(id) => setActiveDraftId(id)}
          onDraftUpdated={handleDraftUpdated}
          onDraftDeleted={handleDraftDeleted}
          onClose={() => setStudioOpen(false)}
        />
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 1, background: "var(--hairline)", borderBottom: "1px solid var(--hairline)", marginTop: studioOpen ? 28 : 0 }}>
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
        <p style={{ fontSize: 16, lineHeight: 1.7, color: "var(--ink)", margin: "0 0 24px" }}>{report.audience}</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 1, background: "var(--hairline)" }}>
          {report.audienceFacts.map((a) => (
            <div key={a.k} style={{ background: "var(--bg)", padding: "18px 18px 18px 0" }}>
              <div className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)" }}>{a.k}</div>
              <div style={{ fontSize: 14, lineHeight: 1.5, marginTop: 8 }}>{a.v}</div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Keyword clusters">
        <div style={{ display: "grid", gap: 14 }}>
          {report.keywords.map((k) => {
            const keyId = `kw:${k.term}`;
            return (
              <div
                key={k.term}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 82px 82px 66px 96px",
                  gap: 14,
                  alignItems: "center",
                  paddingBottom: 14,
                  borderBottom: "1px solid var(--hairline-soft)",
                }}
              >
                <span style={{ fontSize: 15 }}>{k.term}</span>
                <span className="mono" style={{ fontSize: 12, color: "var(--ink-soft)" }}>{k.vol}</span>
                <span className="mono" style={{ fontSize: 12, color: "var(--ink-soft)" }}>{k.kd}</span>
                <span className="mono" style={{ fontSize: 12, color: "var(--muted)", textAlign: "right" }}>{k.growth}</span>
                <button
                  type="button"
                  disabled={creatingKey !== null}
                  onClick={() =>
                    void handleSeedDraft(keyId, {
                      sourceType: "keyword",
                      sourceLabel: k.term,
                      sourceDetail: `Target keyword "${k.term}" (${k.vol} volume, ${k.kd} difficulty, ${k.growth} growth).`,
                      targetKeywords: [k.term, ...topKeywords.filter((t) => t !== k.term)].slice(0, 5),
                      checkedKeywords: [],
                    })
                  }
                  className="chip-hover"
                  style={{
                    padding: "5px 10px",
                    borderRadius: 999,
                    border: "1px solid var(--hairline)",
                    background: "var(--white)",
                    color: "var(--ink)",
                    fontSize: 11,
                    cursor: "pointer",
                    textAlign: "center",
                  }}
                >
                  {creatingKey === keyId ? "Seeding…" : "Draft →"}
                </button>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Competitor breakdown">
        <div style={{ display: "grid", gap: 18 }}>
          {report.competitors.map((c) => (
            <div key={c.name} style={{ display: "grid", gridTemplateColumns: "200px 1fr", gap: 24, paddingBottom: 18, borderBottom: "1px solid var(--hairline-soft)" }}>
              <div>
                <div style={{ fontSize: 15 }}>{c.name}</div>
                <div className="mono" style={{ fontSize: 10, color: "var(--muted)", marginTop: 6 }}>{c.scale}</div>
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.6, color: "var(--ink-soft)" }}>{c.gap}</div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Monetization playbook">
        <div style={{ display: "grid", gap: 1, background: "var(--hairline)" }}>
          {report.playbook.map((p) => {
            const keyId = `pb:${p.num}`;
            return (
              <div
                key={p.num}
                style={{
                  background: "var(--bg)",
                  display: "grid",
                  gridTemplateColumns: "34px 170px 1fr 96px 96px",
                  gap: 16,
                  padding: "20px 0",
                  alignItems: "start",
                }}
              >
                <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>{p.num}</span>
                <span style={{ fontSize: 15, lineHeight: 1.35 }}>{p.title}</span>
                <span style={{ fontSize: 14, lineHeight: 1.6, color: "var(--ink-soft)" }}>{p.body}</span>
                <span className="mono" style={{ fontSize: 11, color: "var(--ink)", textAlign: "right" }}>{p.margin}</span>
                <button
                  type="button"
                  disabled={creatingKey !== null}
                  onClick={() =>
                    void handleSeedDraft(keyId, {
                      sourceType: "playbook",
                      sourceLabel: p.title,
                      sourceDetail: `${p.body} (Expected margin: ${p.margin})`,
                      targetKeywords: topKeywords,
                      checkedKeywords: [],
                    }, "newsletter")
                  }
                  className="chip-hover"
                  style={{
                    padding: "5px 10px",
                    borderRadius: 999,
                    border: "1px solid var(--hairline)",
                    background: "var(--white)",
                    color: "var(--ink)",
                    fontSize: 11,
                    cursor: "pointer",
                  }}
                >
                  {creatingKey === keyId ? "Seeding…" : "Draft →"}
                </button>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Product & content ideas">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          {report.ideas.map((idea) => {
            const keyId = `idea:${idea}`;
            return (
              <div
                key={idea}
                style={{
                  padding: 18,
                  border: "1px solid var(--hairline)",
                  borderRadius: 3,
                  background: "#fff",
                  fontSize: 14,
                  lineHeight: 1.55,
                  color: "var(--ink)",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: 14,
                }}
              >
                <span>{idea}</span>
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    disabled={creatingKey !== null}
                    onClick={() =>
                      void handleSeedDraft(keyId, {
                        sourceType: "idea",
                        sourceLabel: idea,
                        sourceDetail: `Content concept from ${report.name}: ${idea}`,
                        targetKeywords: topKeywords,
                        checkedKeywords: [],
                      })
                    }
                    className="chip-hover"
                    style={{
                      padding: "5px 12px",
                      borderRadius: 999,
                      border: "1px solid var(--hairline)",
                      background: "var(--bg)",
                      color: "var(--ink)",
                      fontSize: 11,
                      cursor: "pointer",
                    }}
                  >
                    {creatingKey === keyId ? "Seeding…" : "Draft in studio →"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Sourcing notes">
        <div style={{ display: "grid", gap: 12 }}>
          {report.sourcing.map((s) => (
            <div key={s} style={{ display: "grid", gridTemplateColumns: "14px 1fr", gap: 12, fontSize: 15, lineHeight: 1.65, color: "var(--ink)" }}>
              <span className="mono" style={{ color: "var(--muted)" }}>/</span><span>{s}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Risk factors">
        <div style={{ display: "grid", gap: 16 }}>
          {report.risks.map((r, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: 20, paddingBottom: 16, borderBottom: "1px solid var(--hairline-soft)" }}>
              <span className="mono" style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--muted)" }}>{r.level}</span>
              <span style={{ fontSize: 14, lineHeight: 1.6, color: "var(--ink-soft)" }}>{r.body}</span>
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
