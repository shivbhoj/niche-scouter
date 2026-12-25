"use client";

import { useEffect, useState } from "react";
import {
  areAllVerificationItemsChecked,
  createInitialVerificationState,
  VERIFICATION_CHECKLIST_ITEMS,
  type VerificationItemId,
} from "@/lib/format-report";

export interface PreExportVerificationModalProps {
  isOpen: boolean;
  actionLabel: string;
  contentLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}

function PreExportVerificationDialog({
  actionLabel,
  contentLabel,
  onCancel,
  onConfirm,
}: Omit<PreExportVerificationModalProps, "isOpen">) {
  const [checked, setChecked] = useState<Record<VerificationItemId, boolean>>(
    createInitialVerificationState
  );

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onCancel();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  const allChecked = areAllVerificationItemsChecked(checked);

  function toggleItem(id: VerificationItemId) {
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function handleConfirm() {
    if (!allChecked) return;
    onConfirm();
  }

  return (
    <div
      className="no-print"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-labelledby="scouter-pre-export-title"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 90,
        background: "rgba(19,23,31,0.42)",
        backdropFilter: "blur(3px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 560,
          background: "var(--bg)",
          border: "1px solid var(--ink)",
          borderRadius: 6,
          padding: 34,
          position: "relative",
        }}
      >
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close verification modal"
          style={{
            position: "absolute",
            top: 18,
            right: 18,
            background: "transparent",
            border: "1px solid var(--hairline)",
            borderRadius: 4,
            width: 30,
            height: 30,
            cursor: "pointer",
            color: "var(--muted)",
            fontSize: 16,
            lineHeight: 1,
          }}
        >
          ×
        </button>

        <div
          className="mono"
          style={{
            fontSize: 10,
            letterSpacing: "0.16em",
            textTransform: "uppercase",
            color: "var(--live-dot)",
          }}
        >
          Human verification required
        </div>

        <h2
          id="scouter-pre-export-title"
          className="serif"
          style={{
            fontWeight: 400,
            fontSize: 32,
            lineHeight: 1.1,
            margin: "12px 0 10px",
          }}
        >
          Verify AI draft before exporting
        </h2>

        <p
          style={{
            fontSize: 14,
            lineHeight: 1.6,
            color: "var(--ink-soft)",
            margin: "0 0 22px",
          }}
        >
          You are about to <strong>{actionLabel}</strong> for{" "}
          <strong>{contentLabel}</strong>. Confirm all items below before
          sharing or printing AI-generated output.
        </p>

        <div style={{ display: "grid", gap: 10 }}>
          {VERIFICATION_CHECKLIST_ITEMS.map((item) => {
            const isChecked = checked[item.id];
            return (
              <label
                key={item.id}
                style={{
                  display: "grid",
                  gridTemplateColumns: "18px 1fr",
                  gap: 12,
                  alignItems: "start",
                  padding: 16,
                  border: `1px solid ${isChecked ? "var(--ink)" : "var(--hairline)"}`,
                  borderRadius: 4,
                  background: isChecked ? "var(--ok-bg)" : "var(--white)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleItem(item.id)}
                  style={{
                    marginTop: 2,
                    width: 15,
                    height: 15,
                    accentColor: "var(--ink)",
                    cursor: "pointer",
                  }}
                />
                <span>
                  <span
                    style={{
                      display: "block",
                      fontSize: 14,
                      fontWeight: 500,
                      color: "var(--ink)",
                    }}
                  >
                    {item.title}
                  </span>
                  <span
                    style={{
                      display: "block",
                      fontSize: 12,
                      lineHeight: 1.5,
                      color: "var(--ink-soft)",
                      marginTop: 4,
                    }}
                  >
                    {item.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 10,
            marginTop: 24,
            paddingTop: 18,
            borderTop: "1px solid var(--hairline)",
          }}
        >
          <button
            type="button"
            onClick={onCancel}
            className="btn-hover"
            style={{
              padding: "10px 16px",
              fontSize: 13,
              background: "var(--white)",
              color: "var(--ink)",
              border: "1px solid var(--hairline)",
              borderRadius: 4,
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!allChecked}
            className={allChecked ? "btn-hover" : undefined}
            style={{
              padding: "10px 18px",
              fontSize: 13,
              fontWeight: 500,
              background: "var(--ink)",
              color: "var(--white)",
              border: "1px solid var(--ink)",
              borderRadius: 4,
              cursor: allChecked ? "pointer" : "not-allowed",
              opacity: allChecked ? 1 : 0.4,
            }}
          >
            Confirm and Export
          </button>
        </div>
      </div>
    </div>
  );
}

export function PreExportVerificationModal({
  isOpen,
  ...props
}: PreExportVerificationModalProps) {
  if (!isOpen) return null;
  return <PreExportVerificationDialog {...props} />;
}
