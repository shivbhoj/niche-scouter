"use client";

import { useState } from "react";
import { useAppUi } from "@/lib/app-ui";
import { BRAND_VOICE_LIMITS, type BrandVoiceProfileDTO } from "@/lib/brand-voice";

interface FormState {
  name: string;
  toneDescriptors: string;
  audienceVoice: string;
  styleRules: string;
  visualStyleCues: string;
  bannedTerms: string;
}

const EMPTY_FORM: FormState = {
  name: "",
  toneDescriptors: "",
  audienceVoice: "",
  styleRules: "",
  visualStyleCues: "",
  bannedTerms: "",
};

function splitCsv(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function profileToForm(profile: BrandVoiceProfileDTO): FormState {
  return {
    name: profile.name,
    toneDescriptors: profile.toneDescriptors.join(", "),
    audienceVoice: profile.audienceVoice,
    styleRules: profile.styleRules.join("\n"),
    visualStyleCues: profile.visualStyleCues,
    bannedTerms: profile.bannedTerms.join(", "),
  };
}

export function BrandVoiceManager() {
  const { brandVoices, activeVoiceId, selectVoice, refreshBrandVoices } = useAppUi();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError(null);
    setShowForm(true);
  }

  function startEdit(profile: BrandVoiceProfileDTO) {
    setEditingId(profile.id);
    setForm(profileToForm(profile));
    setError(null);
    setShowForm(true);
  }

  function cancelEdit() {
    setShowForm(false);
    setEditingId(null);
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.name,
        toneDescriptors: splitCsv(form.toneDescriptors),
        audienceVoice: form.audienceVoice,
        styleRules: splitLines(form.styleRules),
        visualStyleCues: form.visualStyleCues,
        bannedTerms: splitCsv(form.bannedTerms),
      };

      const url = editingId ? `/api/brand-voice/${editingId}` : "/api/brand-voice";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not save brand voice profile.");
        return;
      }

      await refreshBrandVoices();
      if (!editingId && data.profile?.id) {
        selectVoice(data.profile.id);
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    const res = await fetch(`/api/brand-voice/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not delete profile.");
      return;
    }
    if (activeVoiceId === id) {
      selectVoice(null);
    }
    if (editingId === id) {
      setShowForm(false);
      setEditingId(null);
    }
    await refreshBrandVoices();
  }

  return (
    <section style={{ marginTop: 56 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          marginBottom: 18,
        }}
      >
        <div>
          <h2
            className="mono"
            style={{
              fontSize: 10,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
              color: "var(--muted)",
              margin: 0,
            }}
          >
            Brand voice profiles
          </h2>
          <p style={{ fontSize: 13, color: "var(--ink-soft)", margin: "6px 0 0" }}>
            Shape every scouted market report with your tone, audience framing, style rules, and banned terms.
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="btn-hover"
          style={{
            padding: "10px 18px",
            background: "var(--ink)",
            color: "var(--bg)",
            border: "none",
            borderRadius: 999,
            fontSize: 12,
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          + New voice profile
        </button>
      </div>

      {error && (
        <div
          style={{
            padding: "12px 16px",
            marginBottom: 16,
            border: "1px solid #d97706",
            background: "#fffbeb",
            color: "#92400e",
            borderRadius: 4,
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          style={{
            padding: 24,
            marginBottom: 24,
            border: "1px solid var(--ink)",
            borderRadius: 4,
            background: "#fff",
            display: "grid",
            gap: 16,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span className="serif" style={{ fontSize: 22 }}>
              {editingId ? "Edit brand voice profile" : "Create brand voice profile"}
            </span>
            <button
              type="button"
              onClick={cancelEdit}
              className="mono"
              style={{
                background: "transparent",
                border: "none",
                color: "var(--muted)",
                fontSize: 11,
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <label style={{ display: "grid", gap: 6 }}>
              <span className="mono" style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--muted)" }}>
                Profile name * ({form.name.length}/{BRAND_VOICE_LIMITS.nameMax})
              </span>
              <input
                required
                maxLength={BRAND_VOICE_LIMITS.nameMax}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Direct Technical Editorial"
                style={{ padding: "10px 12px", border: "1px solid var(--hairline)", borderRadius: 4, fontSize: 14 }}
              />
            </label>

            <label style={{ display: "grid", gap: 6 }}>
              <span className="mono" style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--muted)" }}>
                Tone descriptors (comma-separated, max {BRAND_VOICE_LIMITS.toneMaxItems})
              </span>
              <input
                value={form.toneDescriptors}
                onChange={(e) => setForm((f) => ({ ...f, toneDescriptors: e.target.value }))}
                placeholder="e.g. Candid, Evidence-led, Crisp"
                style={{ padding: "10px 12px", border: "1px solid var(--hairline)", borderRadius: 4, fontSize: 14 }}
              />
            </label>
          </div>

          <label style={{ display: "grid", gap: 6 }}>
            <span className="mono" style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--muted)" }}>
              Audience voice ({form.audienceVoice.length}/{BRAND_VOICE_LIMITS.audienceVoiceMax})
            </span>
            <input
              maxLength={BRAND_VOICE_LIMITS.audienceVoiceMax}
              value={form.audienceVoice}
              onChange={(e) => setForm((f) => ({ ...f, audienceVoice: e.target.value }))}
              placeholder="e.g. Bootstrapped product builders who value concrete margins over hype"
              style={{ padding: "10px 12px", border: "1px solid var(--hairline)", borderRadius: 4, fontSize: 14 }}
            />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <label style={{ display: "grid", gap: 6 }}>
              <span className="mono" style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--muted)" }}>
                Style rules (one per line, max {BRAND_VOICE_LIMITS.styleRulesMaxItems})
              </span>
              <textarea
                rows={4}
                value={form.styleRules}
                onChange={(e) => setForm((f) => ({ ...f, styleRules: e.target.value }))}
                placeholder={"Lead with specific numbers\nKeep sentences under 20 words"}
                style={{ padding: "10px 12px", border: "1px solid var(--hairline)", borderRadius: 4, fontSize: 13, resize: "vertical" }}
              />
            </label>

            <div style={{ display: "grid", gap: 16 }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span className="mono" style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--muted)" }}>
                  Visual style cues ({form.visualStyleCues.length}/{BRAND_VOICE_LIMITS.visualStyleCuesMax})
                </span>
                <input
                  maxLength={BRAND_VOICE_LIMITS.visualStyleCuesMax}
                  value={form.visualStyleCues}
                  onChange={(e) => setForm((f) => ({ ...f, visualStyleCues: e.target.value }))}
                  placeholder="e.g. Warm editorial photography, matte stoneware, natural daylight"
                  style={{ padding: "10px 12px", border: "1px solid var(--hairline)", borderRadius: 4, fontSize: 13 }}
                />
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span className="mono" style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--muted)" }}>
                  Banned terms (comma-separated, max {BRAND_VOICE_LIMITS.bannedTermsMaxItems})
                </span>
                <input
                  value={form.bannedTerms}
                  onChange={(e) => setForm((f) => ({ ...f, bannedTerms: e.target.value }))}
                  placeholder="e.g. game-changer, synergy, revolutionary"
                  style={{ padding: "10px 12px", border: "1px solid var(--hairline)", borderRadius: 4, fontSize: 13 }}
                />
              </label>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              onClick={cancelEdit}
              style={{
                padding: "10px 18px",
                background: "transparent",
                color: "var(--ink)",
                border: "1px solid var(--hairline)",
                borderRadius: 999,
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-hover"
              style={{
                padding: "10px 22px",
                background: "var(--ink)",
                color: "var(--bg)",
                border: "none",
                borderRadius: 999,
                fontSize: 12,
                cursor: saving ? "wait" : "pointer",
                opacity: saving ? 0.65 : 1,
              }}
            >
              {saving ? "Saving…" : editingId ? "Save changes" : "Create profile"}
            </button>
          </div>
        </form>
      )}

      {brandVoices.length === 0 ? (
        <div
          style={{
            padding: 36,
            border: "1px solid var(--hairline)",
            borderRadius: 4,
            background: "#fff",
            textAlign: "center",
          }}
        >
          <p style={{ fontSize: 14, color: "var(--muted)", margin: 0 }}>
            No brand voice profiles yet. Reports currently use Niche Scouter&rsquo;s default editorial voice.
          </p>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 16 }}>
          {brandVoices.map((profile) => {
            const isActive = profile.id === activeVoiceId;
            return (
              <div
                key={profile.id}
                style={{
                  padding: 20,
                  border: isActive ? "1px solid var(--ink)" : "1px solid var(--hairline)",
                  borderRadius: 4,
                  background: "#fff",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                  <div>
                    <div className="serif" style={{ fontSize: 22, lineHeight: 1.2 }}>
                      {profile.name}
                    </div>
                    {profile.audienceVoice && (
                      <div style={{ fontSize: 12, color: "var(--ink-soft)", marginTop: 4 }}>
                        {profile.audienceVoice}
                      </div>
                    )}
                  </div>
                  {isActive && (
                    <span
                      className="mono"
                      style={{
                        fontSize: 9,
                        letterSpacing: "0.12em",
                        textTransform: "uppercase",
                        padding: "4px 9px",
                        borderRadius: 999,
                        background: "var(--ok-bg)",
                        color: "var(--ok-fg)",
                        border: "1px solid var(--hairline)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Active
                    </span>
                  )}
                </div>

                {profile.toneDescriptors.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {profile.toneDescriptors.map((t) => (
                      <span
                        key={t}
                        className="mono"
                        style={{
                          fontSize: 10,
                          padding: "3px 8px",
                          background: "var(--bg-alt)",
                          borderRadius: 3,
                          color: "var(--ink-soft)",
                        }}
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}

                {profile.bannedTerms.length > 0 && (
                  <div style={{ fontSize: 11, color: "var(--muted)" }}>
                    <span className="mono" style={{ textTransform: "uppercase", fontSize: 9, letterSpacing: "0.08em" }}>
                      Banned:{" "}
                    </span>
                    {profile.bannedTerms.join(", ")}
                  </div>
                )}

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    marginTop: "auto",
                    paddingTop: 12,
                    borderTop: "1px solid var(--hairline)",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => selectVoice(isActive ? null : profile.id)}
                    style={{
                      padding: "7px 14px",
                      borderRadius: 999,
                      fontSize: 11,
                      cursor: "pointer",
                      border: "1px solid var(--ink)",
                      background: isActive ? "transparent" : "var(--ink)",
                      color: isActive ? "var(--ink)" : "var(--bg)",
                    }}
                  >
                    {isActive ? "Use default voice" : "Set active"}
                  </button>
                  <button
                    type="button"
                    onClick={() => startEdit(profile)}
                    className="mono"
                    style={{
                      padding: "7px 12px",
                      borderRadius: 999,
                      fontSize: 10,
                      cursor: "pointer",
                      border: "1px solid var(--hairline)",
                      background: "transparent",
                      color: "var(--ink-soft)",
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(profile.id)}
                    className="mono"
                    style={{
                      marginLeft: "auto",
                      padding: "7px 10px",
                      borderRadius: 999,
                      fontSize: 10,
                      cursor: "pointer",
                      border: "none",
                      background: "transparent",
                      color: "#b3261e",
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
