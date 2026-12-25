"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NicheReport } from "@/lib/types";
import {
  CHANNEL_CONFIGS,
  formatForChannel,
  sanitizeRichHtml,
  stripHtmlToText,
  switchDraftChannel,
  validateChannelContent,
} from "@/lib/content-studio/formatters";
import {
  APPROVAL_LABELS,
  getPublishGateError,
  isPublishableStatus,
} from "@/lib/content-studio/workflow";
import {
  CHANNEL_TYPES,
  type AdapterStatusSummary,
  type ApprovalStatus,
  type ChannelType,
  type PublishAdapterType,
  type SerializedDraft,
} from "@/lib/content-studio/types";

interface ContentStudioEditorProps {
  report: NicheReport;
  drafts: SerializedDraft[];
  activeDraftId: string | null;
  adapters: AdapterStatusSummary;
  onSelectDraft: (draftId: string | null) => void;
  onDraftUpdated: (draft: SerializedDraft) => void;
  onDraftDeleted: (draftId: string) => void;
  onClose?: () => void;
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

const STATUS_BADGE_STYLES: Record<ApprovalStatus, { bg: string; color: string; border: string }> = {
  draft: { bg: "var(--bg-alt)", color: "var(--ink-soft)", border: "var(--hairline)" },
  in_review: { bg: "#fdf4e3", color: "#8a5a00", border: "#ead2a1" },
  approved: { bg: "var(--ok-bg)", color: "var(--ok-fg)", border: "#c4decb" },
  published: { bg: "var(--ink)", color: "var(--bg)", border: "var(--ink)" },
};

export function ContentStudioEditor({
  report,
  drafts,
  activeDraftId,
  adapters,
  onSelectDraft,
  onDraftUpdated,
  onDraftDeleted,
  onClose,
}: ContentStudioEditorProps) {
  const activeDraft = useMemo(
    () => drafts.find((d) => d.id === activeDraftId) ?? null,
    [drafts, activeDraftId]
  );

  const [title, setTitle] = useState(activeDraft?.title ?? "");
  const [body, setBody] = useState(activeDraft?.body ?? "");
  const [channelType, setChannelType] = useState<ChannelType>(activeDraft?.channelType ?? "blog");
  const [channelVariants, setChannelVariants] = useState(activeDraft?.channelVariants ?? {});
  const [checkedKeywords, setCheckedKeywords] = useState<string[]>(
    activeDraft?.sourceSeed.checkedKeywords ?? []
  );
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState<PublishAdapterType | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [showLinkBar, setShowLinkBar] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkText, setLinkText] = useState("");
  const [refTab, setRefTab] = useState<"keywords" | "audience" | "competitors">("keywords");

  const editorRef = useRef<HTMLDivElement | null>(null);
  const hydratedDraftIdRef = useRef<string | null>(null);

  // Sync local state when switching to a different draft
  useEffect(() => {
    if (!activeDraft) {
      hydratedDraftIdRef.current = null;
      return;
    }
    if (hydratedDraftIdRef.current !== activeDraft.id) {
      hydratedDraftIdRef.current = activeDraft.id;
      setTitle(activeDraft.title);
      setBody(activeDraft.body);
      setChannelType(activeDraft.channelType);
      setChannelVariants(activeDraft.channelVariants);
      setCheckedKeywords(activeDraft.sourceSeed.checkedKeywords ?? []);
      setDirty(false);
      setNotice(null);
      if (editorRef.current) {
        editorRef.current.innerHTML = sanitizeRichHtml(activeDraft.body);
      }
    }
  }, [activeDraft]);

  const setEditorHtml = useCallback((nextHtml: string) => {
    const clean = sanitizeRichHtml(nextHtml);
    setBody(clean);
    if (editorRef.current && editorRef.current.innerHTML !== clean) {
      editorRef.current.innerHTML = clean;
    }
  }, []);

  const persistDraft = useCallback(
    async (overrides?: {
      title?: string;
      body?: string;
      channelType?: ChannelType;
      channelVariants?: SerializedDraft["channelVariants"];
      checkedKeywords?: string[];
      approvalStatus?: ApprovalStatus;
    }): Promise<SerializedDraft | null> => {
      if (!activeDraft) return null;
      setSaving(true);
      setNotice(null);
      try {
        const nextTitle = overrides?.title ?? title;
        const nextBody = overrides?.body ?? body;
        const nextChannel = overrides?.channelType ?? channelType;
        const nextVariants = overrides?.channelVariants ?? channelVariants;
        const nextChecked = overrides?.checkedKeywords ?? checkedKeywords;

        const res = await fetch(`/api/drafts/${activeDraft.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: nextTitle,
            body: nextBody,
            channelType: nextChannel,
            channelVariants: nextVariants,
            sourceSeed: {
              ...activeDraft.sourceSeed,
              checkedKeywords: nextChecked,
            },
            ...(overrides?.approvalStatus ? { approvalStatus: overrides.approvalStatus } : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setNotice({ kind: "error", text: data.error || "Could not save draft." });
          return null;
        }
        const saved = data.draft as SerializedDraft;
        onDraftUpdated(saved);
        setChannelVariants(saved.channelVariants);
        setDirty(false);
        return saved;
      } catch {
        setNotice({
          kind: "error",
          text: "Network error while saving. Your local edits are still intact — try saving again.",
        });
        return null;
      } finally {
        setSaving(false);
      }
    },
    [activeDraft, title, body, channelType, channelVariants, checkedKeywords, onDraftUpdated]
  );

  const handleChannelSwitch = async (targetChannel: ChannelType) => {
    if (!activeDraft || targetChannel === channelType) return;
    const switched = switchDraftChannel({
      variants: channelVariants,
      currentChannel: channelType,
      currentTitle: title,
      currentBody: body,
      targetChannel,
      report,
      seed: activeDraft.sourceSeed,
    });
    setChannelType(switched.channelType);
    setTitle(switched.title);
    setChannelVariants(switched.channelVariants);
    setEditorHtml(switched.body);
    setDirty(true);
    await persistDraft({
      title: switched.title,
      body: switched.body,
      channelType: switched.channelType,
      channelVariants: switched.channelVariants,
    });
  };

  const handleApplyChannelFormat = async () => {
    if (!activeDraft) return;
    const formatted = formatForChannel(title, body, report, activeDraft.sourceSeed, channelType);
    const updatedVariants = {
      ...channelVariants,
      [channelType]: {
        title: formatted.title,
        body: formatted.body,
        userEdited: true,
        updatedAt: new Date().toISOString(),
      },
    };
    setTitle(formatted.title);
    setChannelVariants(updatedVariants);
    setEditorHtml(formatted.body);
    setDirty(true);
    await persistDraft({
      title: formatted.title,
      body: formatted.body,
      channelVariants: updatedVariants,
    });
    setNotice({
      kind: "ok",
      text: `Applied ${CHANNEL_CONFIGS[channelType].label} structure while preserving your copy.`,
    });
  };

  const handleApprovalChange = async (nextStatus: ApprovalStatus) => {
    const saved = await persistDraft({ approvalStatus: nextStatus });
    if (saved) {
      setNotice({
        kind: "ok",
        text: `Status updated to ${APPROVAL_LABELS[saved.approvalStatus]}.`,
      });
    }
  };

  const handleExportMarkdown = async () => {
    if (!activeDraft) return;
    if (dirty) {
      const saved = await persistDraft();
      if (!saved) return;
    }
    try {
      const res = await fetch(`/api/drafts/${activeDraft.id}/export`);
      if (!res.ok) {
        setNotice({ kind: "error", text: "Could not export Markdown." });
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") ?? "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] ?? "content-draft.md";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice({ kind: "ok", text: `Exported ${filename}.` });
    } catch {
      setNotice({ kind: "error", text: "Network error while exporting Markdown." });
    }
  };

  const handlePublish = async (adapter: PublishAdapterType, retryOfId?: string) => {
    if (!activeDraft) return;
    if (dirty) {
      const saved = await persistDraft();
      if (!saved) return;
    }
    setPublishing(adapter);
    setNotice(null);
    try {
      const res = await fetch(`/api/drafts/${activeDraft.id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adapter, retryOfId }),
      });
      const data = await res.json();
      if (data.draft) {
        onDraftUpdated(data.draft as SerializedDraft);
      }
      if (!res.ok) {
        setNotice({
          kind: "error",
          text: data.delivery?.message || data.error || "Publishing failed. Local draft preserved.",
        });
        return;
      }
      setNotice({
        kind: "ok",
        text: data.delivery?.message || "Published successfully.",
      });
    } catch {
      setNotice({
        kind: "error",
        text: "Network error during publish. Your local draft was preserved — you can retry safely.",
      });
    } finally {
      setPublishing(null);
    }
  };

  const handleDelete = async () => {
    if (!activeDraft) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/drafts/${activeDraft.id}`, { method: "DELETE" });
      if (res.ok) {
        onDraftDeleted(activeDraft.id);
      }
    } finally {
      setSaving(false);
    }
  };

  const execFormat = (command: string, value?: string) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    document.execCommand(command, false, value);
    const updated = sanitizeRichHtml(editorRef.current.innerHTML);
    setBody(updated);
    setDirty(true);
  };

  const handleInsertLink = () => {
    const trimmedUrl = linkUrl.trim();
    if (!trimmedUrl) return;
    const safeUrl = /^https?:\/\//i.test(trimmedUrl) ? trimmedUrl : `https://${trimmedUrl}`;
    const label = linkText.trim() || safeUrl;
    if (editorRef.current) {
      editorRef.current.focus();
      const html = `<a href="${safeUrl.replace(/"/g, "&quot;")}" target="_blank" rel="noopener noreferrer">${label.replace(/</g, "&lt;")}</a>`;
      document.execCommand("insertHTML", false, html);
      setBody(sanitizeRichHtml(editorRef.current.innerHTML));
      setDirty(true);
    }
    setLinkUrl("");
    setLinkText("");
    setShowLinkBar(false);
  };

  const handleInsertKeyword = (term: string) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    document.execCommand("insertText", false, ` ${term} `);
    setBody(sanitizeRichHtml(editorRef.current.innerHTML));
    setDirty(true);
  };

  const toggleKeywordCheck = async (term: string) => {
    const next = checkedKeywords.includes(term)
      ? checkedKeywords.filter((k) => k !== term)
      : [...checkedKeywords, term];
    setCheckedKeywords(next);
    await persistDraft({ checkedKeywords: next });
  };

  const validation = useMemo(() => validateChannelContent(channelType, body), [channelType, body]);
  const plainBodyLower = useMemo(() => stripHtmlToText(body).toLowerCase(), [body]);

  if (!activeDraft) {
    return null;
  }

  const channelCfg = CHANNEL_CONFIGS[channelType];
  const publishable = isPublishableStatus(activeDraft.approvalStatus);
  const publishGateMsg = getPublishGateError(activeDraft.approvalStatus);
  const badgeStyle = STATUS_BADGE_STYLES[activeDraft.approvalStatus];

  return (
    <section
      id="content-studio"
      aria-label="Content Studio"
      style={{
        marginTop: 32,
        border: "1px solid var(--ink)",
        borderRadius: 4,
        background: "var(--white)",
        overflow: "hidden",
      }}
    >
      {/* Top Studio Header */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          padding: "16px 24px",
          background: "var(--bg)",
          borderBottom: "1px solid var(--hairline)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span
            className="mono"
            style={{
              fontSize: 10,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: "var(--ink)",
              fontWeight: 600,
            }}
          >
            Content Studio
          </span>
          <span style={{ color: "var(--muted-2)" }}>·</span>
          <span
            className="mono"
            style={{
              fontSize: 10,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              padding: "3px 9px",
              borderRadius: 999,
              background: badgeStyle.bg,
              color: badgeStyle.color,
              border: `1px solid ${badgeStyle.border}`,
            }}
          >
            {APPROVAL_LABELS[activeDraft.approvalStatus]}
          </span>
          <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
            Seeded from {activeDraft.sourceSeed.sourceType}: &ldquo;{activeDraft.sourceSeed.sourceLabel.slice(0, 48)}
            {activeDraft.sourceSeed.sourceLabel.length > 48 ? "…" : ""}&rdquo;
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
            {saving ? "Saving…" : dirty ? "Unsaved edits" : `Saved ${formatTimestamp(activeDraft.updatedAt)}`}
          </span>
          <button
            type="button"
            onClick={() => void persistDraft()}
            disabled={saving}
            className="btn-hover"
            style={{
              padding: "7px 14px",
              background: "var(--ink)",
              color: "var(--bg)",
              border: "none",
              borderRadius: 999,
              fontSize: 12,
              cursor: saving ? "wait" : "pointer",
            }}
          >
            {saving ? "Saving…" : "Save draft"}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: "7px 12px",
                background: "transparent",
                color: "var(--muted)",
                border: "1px solid var(--hairline)",
                borderRadius: 999,
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              Collapse
            </button>
          )}
        </div>
      </div>

      {/* Saved Drafts Switcher Strip */}
      {drafts.length > 1 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "10px 24px",
            background: "var(--bg-alt)",
            borderBottom: "1px solid var(--hairline)",
            overflowX: "auto",
          }}
        >
          <span
            className="mono"
            style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)", flexShrink: 0 }}
          >
            Saved drafts ({drafts.length}):
          </span>
          {drafts.map((d) => {
            const isCurrent = d.id === activeDraft.id;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => onSelectDraft(d.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "5px 11px",
                  borderRadius: 999,
                  border: `1px solid ${isCurrent ? "var(--ink)" : "var(--hairline)"}`,
                  background: isCurrent ? "var(--ink)" : "var(--white)",
                  color: isCurrent ? "var(--bg)" : "var(--ink)",
                  fontSize: 12,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                <span>{d.title.slice(0, 32)}{d.title.length > 32 ? "…" : ""}</span>
                <span className="mono" style={{ fontSize: 9, opacity: 0.75, textTransform: "uppercase" }}>
                  {CHANNEL_CONFIGS[d.channelType].shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Channel Tabs */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "12px 24px",
          borderBottom: "1px solid var(--hairline)",
          background: "var(--white)",
        }}
      >
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} role="tablist" aria-label="Target channel">
          {CHANNEL_TYPES.map((ch) => {
            const cfg = CHANNEL_CONFIGS[ch];
            const active = ch === channelType;
            const hasVariant = Boolean(channelVariants[ch]);
            return (
              <button
                key={ch}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => void handleChannelSwitch(ch)}
                style={{
                  padding: "7px 13px",
                  borderRadius: 999,
                  border: `1px solid ${active ? "var(--ink)" : "var(--hairline)"}`,
                  background: active ? "var(--ink)" : "var(--white)",
                  color: active ? "var(--bg)" : "var(--ink-soft)",
                  fontSize: 12,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <span>{cfg.shortLabel}</span>
                {hasVariant && !active && (
                  <span
                    title="Saved channel variant"
                    style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--ok-fg)" }}
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void handleApplyChannelFormat()}
          className="chip-hover"
          style={{
            padding: "6px 12px",
            borderRadius: 999,
            border: "1px solid var(--hairline)",
            background: "var(--bg)",
            color: "var(--ink-soft)",
            fontSize: 11,
            cursor: "pointer",
          }}
        >
          Apply {channelCfg.shortLabel} structure
        </button>
      </div>

      {notice && (
        <div
          role="status"
          style={{
            padding: "10px 24px",
            background: notice.kind === "ok" ? "var(--ok-bg)" : "#fdf1ef",
            color: notice.kind === "ok" ? "var(--ok-fg)" : "#9f2b1c",
            borderBottom: "1px solid var(--hairline)",
            fontSize: 13,
          }}
        >
          {notice.text}
        </div>
      )}

      {/* Main Two-Column Workspace: Editor + Side-by-Side Niche Reference */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1.55fr) minmax(260px, 0.95fr)",
          alignItems: "stretch",
        }}
      >
        {/* Left: Rich-Text Editor, Approval Gate & Publishing */}
        <div style={{ padding: 24, borderRight: "1px solid var(--hairline)" }}>
          {/* Title */}
          <label className="mono" style={{ display: "block", fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 6 }}>
            Draft title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setDirty(true);
            }}
            placeholder="Enter draft headline..."
            style={{
              width: "100%",
              padding: "10px 12px",
              fontSize: 20,
              fontFamily: "var(--font-serif), Georgia, serif",
              border: "1px solid var(--hairline)",
              borderRadius: 3,
              background: "var(--bg)",
              color: "var(--ink)",
              marginBottom: 14,
            }}
          />

          {/* Rich-Text Toolbar */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 6,
              padding: "8px 10px",
              border: "1px solid var(--hairline)",
              borderBottom: "none",
              borderRadius: "3px 3px 0 0",
              background: "var(--bg)",
            }}
          >
            {[
              { label: "H2", cmd: "formatBlock", val: "H2" },
              { label: "H3", cmd: "formatBlock", val: "H3" },
              { label: "P", cmd: "formatBlock", val: "P" },
              { label: "B", cmd: "bold" },
              { label: "I", cmd: "italic" },
              { label: "• List", cmd: "insertUnorderedList" },
              { label: "1. List", cmd: "insertOrderedList" },
              { label: "Quote", cmd: "formatBlock", val: "BLOCKQUOTE" },
            ].map((btn) => (
              <button
                key={btn.label}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execFormat(btn.cmd, btn.val)}
                className="chip-hover"
                style={{
                  padding: "4px 9px",
                  fontSize: 11,
                  fontWeight: btn.label === "B" ? 700 : 500,
                  fontStyle: btn.label === "I" ? "italic" : "normal",
                  border: "1px solid var(--hairline)",
                  borderRadius: 3,
                  background: "var(--white)",
                  color: "var(--ink)",
                  cursor: "pointer",
                }}
              >
                {btn.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowLinkBar((v) => !v)}
              className="chip-hover"
              style={{
                padding: "4px 9px",
                fontSize: 11,
                border: "1px solid var(--hairline)",
                borderRadius: 3,
                background: showLinkBar ? "var(--ink)" : "var(--white)",
                color: showLinkBar ? "var(--bg)" : "var(--ink)",
                cursor: "pointer",
              }}
            >
              Link
            </button>
          </div>

          {showLinkBar && (
            <div
              style={{
                display: "flex",
                gap: 8,
                padding: "8px 10px",
                borderLeft: "1px solid var(--hairline)",
                borderRight: "1px solid var(--hairline)",
                background: "var(--bg-alt)",
              }}
            >
              <input
                type="text"
                value={linkText}
                onChange={(e) => setLinkText(e.target.value)}
                placeholder="Anchor text"
                style={{ flex: 1, padding: "5px 8px", fontSize: 12, border: "1px solid var(--hairline)", borderRadius: 3, background: "var(--white)" }}
              />
              <input
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://example.com"
                style={{ flex: 1.4, padding: "5px 8px", fontSize: 12, border: "1px solid var(--hairline)", borderRadius: 3, background: "var(--white)" }}
              />
              <button
                type="button"
                onClick={handleInsertLink}
                style={{ padding: "5px 12px", fontSize: 12, border: "none", borderRadius: 3, background: "var(--ink)", color: "var(--bg)", cursor: "pointer" }}
              >
                Insert
              </button>
            </div>
          )}

          {/* ContentEditable Rich-Text Surface */}
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label="Draft body editor"
            className="studio-editor"
            onInput={(e) => {
              const html = sanitizeRichHtml(e.currentTarget.innerHTML);
              setBody(html);
              setDirty(true);
            }}
            style={{
              padding: 16,
              border: "1px solid var(--hairline)",
              borderRadius: "0 0 3px 3px",
              background: "var(--white)",
            }}
          />

          {/* Channel Metrics & Validation Strip */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              marginTop: 10,
              fontSize: 11,
              color: "var(--muted)",
            }}
            className="mono"
          >
            <span>
              {validation.wordCount} words · {validation.charCount.toLocaleString()} chars
              {channelCfg.maxChars ? ` / ${channelCfg.maxChars.toLocaleString()} max` : ""}
            </span>
            <span style={{ color: validation.withinLimits ? "var(--ok-fg)" : "var(--live-dot)" }}>
              {validation.withinLimits ? `✓ Fits ${channelCfg.label} rules` : validation.warnings[0]}
            </span>
          </div>

          {/* X Thread Per-Post Counter */}
          {channelType === "x" && validation.xPosts && validation.xPosts.length > 0 && (
            <div
              style={{
                marginTop: 12,
                padding: 12,
                background: "var(--bg)",
                border: "1px solid var(--hairline)",
                borderRadius: 3,
              }}
            >
              <div className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 8 }}>
                X Thread Breakdown ({validation.xPosts.length} posts · 280-char limit per post)
              </div>
              <div style={{ display: "grid", gap: 6 }}>
                {validation.xPosts.map((p) => (
                  <div
                    key={p.index}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 12,
                      fontSize: 12,
                      padding: "6px 8px",
                      background: "var(--white)",
                      border: `1px solid ${p.overLimit ? "var(--live-dot)" : "var(--hairline-soft)"}`,
                      borderRadius: 3,
                    }}
                  >
                    <span style={{ color: "var(--ink-soft)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {p.text}
                    </span>
                    <span
                      className="mono"
                      style={{
                        fontSize: 10,
                        flexShrink: 0,
                        color: p.overLimit ? "var(--live-dot)" : "var(--ok-fg)",
                      }}
                    >
                      {p.length}/280
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Human Approval Workflow Gate */}
          <div
            style={{
              marginTop: 22,
              padding: 16,
              background: "var(--bg)",
              border: "1px solid var(--hairline)",
              borderRadius: 3,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
              <div>
                <div className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)" }}>
                  Approval workflow
                </div>
                <div style={{ fontSize: 13, color: "var(--ink)", marginTop: 4 }}>
                  {publishable
                    ? "Approved for publishing. You can deliver to a configured webhook or CMS."
                    : publishGateMsg}
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {activeDraft.approvalStatus === "draft" && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleApprovalChange("in_review")}
                    className="btn-hover"
                    style={{
                      padding: "8px 14px",
                      borderRadius: 999,
                      border: "1px solid var(--ink)",
                      background: "var(--white)",
                      color: "var(--ink)",
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    Submit for review →
                  </button>
                )}

                {activeDraft.approvalStatus === "in_review" && (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleApprovalChange("draft")}
                      style={{
                        padding: "8px 14px",
                        borderRadius: 999,
                        border: "1px solid var(--hairline)",
                        background: "var(--white)",
                        color: "var(--ink-soft)",
                        fontSize: 12,
                        cursor: "pointer",
                      }}
                    >
                      Back to draft
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleApprovalChange("approved")}
                      className="btn-hover"
                      style={{
                        padding: "8px 14px",
                        borderRadius: 999,
                        border: "none",
                        background: "var(--ok-fg)",
                        color: "var(--white)",
                        fontSize: 12,
                        cursor: "pointer",
                      }}
                    >
                      ✓ Approve for publishing
                    </button>
                  </>
                )}

                {(activeDraft.approvalStatus === "approved" || activeDraft.approvalStatus === "published") && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleApprovalChange("draft")}
                    style={{
                      padding: "8px 14px",
                      borderRadius: 999,
                      border: "1px solid var(--hairline)",
                      background: "var(--white)",
                      color: "var(--ink-soft)",
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    Move back to draft
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Export & Publishing Controls */}
          <div
            style={{
              marginTop: 16,
              padding: 16,
              border: "1px solid var(--hairline)",
              borderRadius: 3,
              background: "var(--white)",
            }}
          >
            <div className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 12 }}>
              Export &amp; Publish
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
              <button
                type="button"
                onClick={() => void handleExportMarkdown()}
                className="chip-hover"
                style={{
                  padding: "9px 16px",
                  borderRadius: 999,
                  border: "1px solid var(--ink)",
                  background: "var(--white)",
                  color: "var(--ink)",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                ↓ Export Markdown (.md)
              </button>

              <button
                type="button"
                disabled={!publishable || publishing !== null}
                onClick={() => void handlePublish("webhook")}
                title={
                  !publishable
                    ? "Approve this draft first to enable publishing"
                    : adapters.webhook.configured
                      ? `Deliver via ${adapters.webhook.label}`
                      : "Set CONTENT_WEBHOOK_URL on the server to deliver"
                }
                style={{
                  padding: "9px 16px",
                  borderRadius: 999,
                  border: "none",
                  background: publishable ? "var(--ink)" : "var(--bg-alt)",
                  color: publishable ? "var(--bg)" : "var(--muted)",
                  fontSize: 12,
                  cursor: publishable && !publishing ? "pointer" : "not-allowed",
                }}
              >
                {publishing === "webhook" ? "Delivering…" : `Publish via ${adapters.webhook.label}`}
              </button>

              <button
                type="button"
                disabled={!publishable || publishing !== null}
                onClick={() => void handlePublish("cms")}
                title={
                  !publishable
                    ? "Approve this draft first to enable publishing"
                    : adapters.cms.configured
                      ? `Deliver via ${adapters.cms.label}`
                      : "Set GHOST_API_URL + GHOST_ADMIN_API_KEY or CMS_API_URL + CMS_API_TOKEN on the server"
                }
                style={{
                  padding: "9px 16px",
                  borderRadius: 999,
                  border: "1px solid var(--hairline)",
                  background: publishable ? "var(--bg)" : "var(--bg-alt)",
                  color: publishable ? "var(--ink)" : "var(--muted)",
                  fontSize: 12,
                  cursor: publishable && !publishing ? "pointer" : "not-allowed",
                }}
              >
                {publishing === "cms" ? "Publishing…" : `Publish to ${adapters.cms.label}`}
              </button>

              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={saving}
                style={{
                  marginLeft: "auto",
                  padding: "7px 12px",
                  borderRadius: 999,
                  border: "1px solid var(--hairline)",
                  background: "transparent",
                  color: "var(--muted)",
                  fontSize: 11,
                  cursor: "pointer",
                }}
              >
                Delete draft
              </button>
            </div>

            <div className="mono" style={{ marginTop: 10, fontSize: 10, color: "var(--muted)", display: "flex", gap: 16, flexWrap: "wrap" }}>
              <span>
                Webhook: {adapters.webhook.configured ? "✓ Configured on server" : "Not configured (CONTENT_WEBHOOK_URL)"}
              </span>
              <span>
                CMS: {adapters.cms.configured ? `✓ ${adapters.cms.label}` : "Not configured (GHOST_* / CMS_*)"}
              </span>
            </div>

            {/* Publish Delivery History */}
            {activeDraft.publishHistory.length > 0 && (
              <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--hairline-soft)" }}>
                <div className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 8 }}>
                  Delivery history
                </div>
                <div style={{ display: "grid", gap: 8 }}>
                  {activeDraft.publishHistory.map((rec) => (
                    <div
                      key={rec.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 12,
                        padding: "10px 12px",
                        borderRadius: 3,
                        background: "var(--bg)",
                        border: "1px solid var(--hairline-soft)",
                        fontSize: 12,
                      }}
                    >
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span
                            className="mono"
                            style={{
                              fontSize: 9,
                              textTransform: "uppercase",
                              padding: "2px 7px",
                              borderRadius: 999,
                              background: rec.status === "succeeded" ? "var(--ok-bg)" : "#fdf1ef",
                              color: rec.status === "succeeded" ? "var(--ok-fg)" : "#9f2b1c",
                            }}
                          >
                            {rec.status}
                          </span>
                          <span style={{ fontWeight: 500 }}>
                            {rec.adapter.toUpperCase()} · {rec.target}
                          </span>
                          <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                            {formatTimestamp(rec.attemptedAt)}
                          </span>
                        </div>
                        <div style={{ color: "var(--ink-soft)", marginTop: 4 }}>{rec.message}</div>
                      </div>

                      {rec.status === "failed" && publishable && (
                        <button
                          type="button"
                          disabled={publishing !== null}
                          onClick={() => void handlePublish(rec.adapter, rec.id)}
                          className="chip-hover"
                          style={{
                            padding: "5px 11px",
                            borderRadius: 999,
                            border: "1px solid var(--ink)",
                            background: "var(--white)",
                            color: "var(--ink)",
                            fontSize: 11,
                            cursor: "pointer",
                            flexShrink: 0,
                          }}
                        >
                          Retry
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Side-by-Side Niche Reference & Keyword Checklist */}
        <aside style={{ padding: 20, background: "var(--bg)" }}>
          <div className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 10 }}>
            Niche Reference
          </div>

          <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
            {(
              [
                { id: "keywords", label: `Keywords (${report.keywords.length})` },
                { id: "audience", label: "Audience" },
                { id: "competitors", label: "Competitors" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setRefTab(t.id)}
                style={{
                  padding: "5px 10px",
                  borderRadius: 999,
                  border: `1px solid ${refTab === t.id ? "var(--ink)" : "var(--hairline)"}`,
                  background: refTab === t.id ? "var(--ink)" : "var(--white)",
                  color: refTab === t.id ? "var(--bg)" : "var(--ink-soft)",
                  fontSize: 11,
                  cursor: "pointer",
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          {refTab === "keywords" && (
            <div style={{ display: "grid", gap: 8 }}>
              <p style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 4px", lineHeight: 1.5 }}>
                Keywords present in your draft are checked automatically. Click + Insert to weave one into your copy.
              </p>
              {report.keywords.map((kw) => {
                const detected = plainBodyLower.includes(kw.term.toLowerCase());
                const checked = detected || checkedKeywords.includes(kw.term);
                return (
                  <div
                    key={kw.term}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "9px 10px",
                      background: "var(--white)",
                      border: `1px solid ${checked ? "#c4decb" : "var(--hairline)"}`,
                      borderRadius: 3,
                    }}
                  >
                    <label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer", flex: 1 }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => void toggleKeywordCheck(kw.term)}
                        style={{ marginTop: 2 }}
                      />
                      <div>
                        <div style={{ fontSize: 13, color: "var(--ink)" }}>{kw.term}</div>
                        <div className="mono" style={{ fontSize: 10, color: "var(--muted)", marginTop: 2 }}>
                          {kw.vol} · {kw.kd} · {kw.growth}
                        </div>
                      </div>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleInsertKeyword(kw.term)}
                      className="chip-hover"
                      style={{
                        padding: "3px 8px",
                        fontSize: 10,
                        border: "1px solid var(--hairline)",
                        borderRadius: 999,
                        background: "var(--bg)",
                        color: "var(--ink-soft)",
                        cursor: "pointer",
                        flexShrink: 0,
                      }}
                    >
                      + Insert
                    </button>
                  </div>
                );
              })}

              {/* Channel Structure Rules */}
              <div style={{ marginTop: 10, padding: 12, background: "var(--white)", border: "1px solid var(--hairline)", borderRadius: 3 }}>
                <div className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 6 }}>
                  {channelCfg.label} checklist
                </div>
                <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, lineHeight: 1.6, color: "var(--ink-soft)" }}>
                  {channelCfg.structureRules.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {refTab === "audience" && (
            <div style={{ display: "grid", gap: 10 }}>
              <div style={{ padding: 12, background: "var(--white)", border: "1px solid var(--hairline)", borderRadius: 3 }}>
                <div className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 6 }}>
                  Target audience
                </div>
                <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--ink)" }}>{report.audience}</p>
              </div>
              {report.audienceFacts.map((fact) => (
                <div
                  key={fact.k}
                  style={{ padding: 10, background: "var(--white)", border: "1px solid var(--hairline)", borderRadius: 3 }}
                >
                  <div className="mono" style={{ fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--muted)" }}>
                    {fact.k}
                  </div>
                  <div style={{ fontSize: 13, lineHeight: 1.5, marginTop: 4, color: "var(--ink)" }}>{fact.v}</div>
                </div>
              ))}
            </div>
          )}

          {refTab === "competitors" && (
            <div style={{ display: "grid", gap: 10 }}>
              {report.competitors.map((comp) => (
                <div
                  key={comp.name}
                  style={{ padding: 12, background: "var(--white)", border: "1px solid var(--hairline)", borderRadius: 3 }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>{comp.name}</strong>
                    <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>{comp.scale}</span>
                  </div>
                  <p style={{ margin: "6px 0 0", fontSize: 12, lineHeight: 1.55, color: "var(--ink-soft)" }}>{comp.gap}</p>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
