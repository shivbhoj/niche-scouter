import crypto from "node:crypto";
import { buildMarkdownExport, htmlToMarkdown } from "./formatters";
import type { AdapterStatusSummary, PublishRecord, SerializedDraft } from "./types";

const PUBLISH_TIMEOUT_MS = 10_000;

function makeDeliveryId(): string {
  return `pub_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

/**
 * Returns ONLY non-sensitive readiness flags for the UI.
 * External webhook URLs, signing secrets, and CMS tokens stay strictly on the server.
 */
export function getAdapterStatuses(): AdapterStatusSummary {
  const webhookConfigured = Boolean(process.env.CONTENT_WEBHOOK_URL?.trim());
  const ghostConfigured = Boolean(
    process.env.GHOST_API_URL?.trim() && process.env.GHOST_ADMIN_API_KEY?.trim()
  );
  const genericCmsConfigured = Boolean(
    process.env.CMS_API_URL?.trim() && process.env.CMS_API_TOKEN?.trim()
  );

  const cmsProvider = ghostConfigured
    ? "ghost"
    : process.env.CMS_PROVIDER?.trim() || (genericCmsConfigured ? "custom" : "ghost");

  const cmsLabel = ghostConfigured
    ? "Ghost CMS (Admin API)"
    : genericCmsConfigured
      ? `CMS (${cmsProvider})`
      : "CMS Adapter (Ghost / REST)";

  return {
    webhook: {
      configured: webhookConfigured,
      label: process.env.CONTENT_WEBHOOK_SECRET?.trim()
        ? "Signed Webhook (HMAC-SHA256)"
        : "Generic Webhook",
    },
    cms: {
      configured: ghostConfigured || genericCmsConfigured,
      provider: cmsProvider,
      label: cmsLabel,
    },
  };
}

export function signWebhookPayload(payload: string, secret: string, timestamp: string): string {
  const hmac = crypto.createHmac("sha256", secret);
  hmac.update(`${timestamp}.${payload}`);
  return `sha256=${hmac.digest("hex")}`;
}

export async function publishToWebhook(
  draft: SerializedDraft,
  nicheName: string,
  fetchImpl: typeof fetch = fetch
): Promise<PublishRecord> {
  const attemptedAt = new Date().toISOString();
  const url = process.env.CONTENT_WEBHOOK_URL?.trim();
  const secret = process.env.CONTENT_WEBHOOK_SECRET?.trim();

  if (!url) {
    return {
      id: makeDeliveryId(),
      adapter: "webhook",
      target: "Webhook",
      channelType: draft.channelType,
      status: "failed",
      statusCode: null,
      message:
        "Webhook adapter is not configured. Set CONTENT_WEBHOOK_URL (and optionally CONTENT_WEBHOOK_SECRET) in server environment variables.",
      attemptedAt,
    };
  }

  let targetHost = "Webhook";
  try {
    targetHost = new URL(url).host;
  } catch {
    return {
      id: makeDeliveryId(),
      adapter: "webhook",
      target: "Webhook",
      channelType: draft.channelType,
      status: "failed",
      statusCode: null,
      message: "CONTENT_WEBHOOK_URL is not a valid URL. Check server configuration.",
      attemptedAt,
    };
  }

  const payloadObj = {
    event: "content.published",
    publishedAt: attemptedAt,
    draft: {
      id: draft.id,
      nicheId: draft.nicheId,
      nicheName,
      title: draft.title,
      channelType: draft.channelType,
      approvalStatus: draft.approvalStatus,
      approvedAt: draft.approvedAt,
      html: draft.body,
      markdown: htmlToMarkdown(draft.body),
      markdownDocument: buildMarkdownExport(draft, nicheName),
      sourceSeed: draft.sourceSeed,
    },
  };

  const payload = JSON.stringify(payloadObj);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-NicheScouter-Event": "content.published",
    "X-NicheScouter-Timestamp": attemptedAt,
    "X-NicheScouter-Draft-Id": draft.id,
  };

  if (secret) {
    headers["X-NicheScouter-Signature"] = signWebhookPayload(payload, secret, attemptedAt);
  }

  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers,
      body: payload,
      signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
    });

    if (!res.ok) {
      const errSnippet = (await res.text().catch(() => "")).slice(0, 200);
      return {
        id: makeDeliveryId(),
        adapter: "webhook",
        target: targetHost,
        channelType: draft.channelType,
        status: "failed",
        statusCode: res.status,
        message: `Webhook endpoint returned HTTP ${res.status}${errSnippet ? `: ${errSnippet}` : ""}. Your local draft was preserved — you can retry once the endpoint is healthy.`,
        attemptedAt,
      };
    }

    let externalId: string | undefined;
    let externalUrl: string | undefined;
    try {
      const json = (await res.json()) as { id?: string; url?: string };
      if (typeof json?.id === "string") externalId = json.id;
      if (typeof json?.url === "string") externalUrl = json.url;
    } catch {
      // Non-JSON 2xx responses are valid for webhooks
    }

    return {
      id: makeDeliveryId(),
      adapter: "webhook",
      target: targetHost,
      channelType: draft.channelType,
      status: "succeeded",
      statusCode: res.status,
      message: `Delivered to ${targetHost} (HTTP ${res.status}).`,
      externalId,
      externalUrl,
      attemptedAt,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      id: makeDeliveryId(),
      adapter: "webhook",
      target: targetHost,
      channelType: draft.channelType,
      status: "failed",
      statusCode: null,
      message: `Network error delivering webhook (${detail}). Your local draft was preserved — verify connectivity and retry.`,
      attemptedAt,
    };
  }
}

/**
 * Generates a Ghost Admin API HS256 JWT from a `<id>:<hex-secret>` key without
 * requiring an external JWT library.
 */
export function buildGhostAdminJwt(adminApiKey: string, nowSec = Math.floor(Date.now() / 1000)): string {
  const parts = adminApiKey.split(":");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error("Invalid GHOST_ADMIN_API_KEY format (expected <id>:<hex-secret>).");
  }
  const [id, hexSecret] = parts;
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT", kid: id })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      iat: nowSec,
      exp: nowSec + 5 * 60,
      aud: "/admin/",
    })
  ).toString("base64url");
  const signature = crypto
    .createHmac("sha256", Buffer.from(hexSecret, "hex"))
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${signature}`;
}

export async function publishToCms(
  draft: SerializedDraft,
  nicheName: string,
  fetchImpl: typeof fetch = fetch
): Promise<PublishRecord> {
  const attemptedAt = new Date().toISOString();
  const ghostUrl = process.env.GHOST_API_URL?.trim();
  const ghostKey = process.env.GHOST_ADMIN_API_KEY?.trim();
  const cmsUrl = process.env.CMS_API_URL?.trim();
  const cmsToken = process.env.CMS_API_TOKEN?.trim();

  if (ghostUrl && ghostKey) {
    let targetHost = "Ghost CMS";
    let endpoint: string;
    let token: string;
    try {
      const base = ghostUrl.replace(/\/+$/, "");
      targetHost = new URL(base).host;
      endpoint = `${base}/ghost/api/admin/posts/?source=html`;
      token = buildGhostAdminJwt(ghostKey);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        id: makeDeliveryId(),
        adapter: "cms",
        target: targetHost,
        channelType: draft.channelType,
        status: "failed",
        statusCode: null,
        message: `Ghost CMS configuration error: ${detail}`,
        attemptedAt,
      };
    }

    try {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Ghost ${token}`,
        },
        body: JSON.stringify({
          posts: [
            {
              title: draft.title,
              html: draft.body,
              status: "draft",
              tags: [{ name: nicheName }, { name: draft.channelType }],
            },
          ],
        }),
        signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
      });

      if (!res.ok) {
        const snippet = (await res.text().catch(() => "")).slice(0, 200);
        return {
          id: makeDeliveryId(),
          adapter: "cms",
          target: targetHost,
          channelType: draft.channelType,
          status: "failed",
          statusCode: res.status,
          message: `Ghost CMS returned HTTP ${res.status}${snippet ? `: ${snippet}` : ""}. Your local draft was preserved — check your Admin API key and retry.`,
          attemptedAt,
        };
      }

      const json = (await res.json().catch(() => ({}))) as {
        posts?: { id?: string; url?: string }[];
      };
      const createdPost = json.posts?.[0];

      return {
        id: makeDeliveryId(),
        adapter: "cms",
        target: targetHost,
        channelType: draft.channelType,
        status: "succeeded",
        statusCode: res.status,
        message: `Published to Ghost CMS (${targetHost}).`,
        externalId: createdPost?.id,
        externalUrl: createdPost?.url,
        attemptedAt,
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        id: makeDeliveryId(),
        adapter: "cms",
        target: targetHost,
        channelType: draft.channelType,
        status: "failed",
        statusCode: null,
        message: `Network error contacting Ghost CMS (${detail}). Your local draft was preserved — retry when ready.`,
        attemptedAt,
      };
    }
  }

  if (cmsUrl && cmsToken) {
    let targetHost = "CMS";
    try {
      targetHost = new URL(cmsUrl).host;
    } catch {
      return {
        id: makeDeliveryId(),
        adapter: "cms",
        target: "CMS",
        channelType: draft.channelType,
        status: "failed",
        statusCode: null,
        message: "CMS_API_URL is not a valid URL. Check server configuration.",
        attemptedAt,
      };
    }

    try {
      const res = await fetchImpl(cmsUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cmsToken}`,
        },
        body: JSON.stringify({
          title: draft.title,
          channelType: draft.channelType,
          nicheName,
          html: draft.body,
          markdown: htmlToMarkdown(draft.body),
          keywords: draft.sourceSeed.targetKeywords,
        }),
        signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
      });

      if (!res.ok) {
        const snippet = (await res.text().catch(() => "")).slice(0, 200);
        return {
          id: makeDeliveryId(),
          adapter: "cms",
          target: targetHost,
          channelType: draft.channelType,
          status: "failed",
          statusCode: res.status,
          message: `CMS endpoint returned HTTP ${res.status}${snippet ? `: ${snippet}` : ""}. Your local draft was preserved — check CMS credentials and retry.`,
          attemptedAt,
        };
      }

      const json = (await res.json().catch(() => ({}))) as { id?: string; url?: string };
      return {
        id: makeDeliveryId(),
        adapter: "cms",
        target: targetHost,
        channelType: draft.channelType,
        status: "succeeded",
        statusCode: res.status,
        message: `Published to CMS (${targetHost}).`,
        externalId: typeof json.id === "string" ? json.id : undefined,
        externalUrl: typeof json.url === "string" ? json.url : undefined,
        attemptedAt,
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        id: makeDeliveryId(),
        adapter: "cms",
        target: targetHost,
        channelType: draft.channelType,
        status: "failed",
        statusCode: null,
        message: `Network error contacting CMS (${detail}). Your local draft was preserved — retry when ready.`,
        attemptedAt,
      };
    }
  }

  return {
    id: makeDeliveryId(),
    adapter: "cms",
    target: "CMS",
    channelType: draft.channelType,
    status: "failed",
    statusCode: null,
    message:
      "CMS adapter is not configured. Set GHOST_API_URL + GHOST_ADMIN_API_KEY (or CMS_API_URL + CMS_API_TOKEN) in server environment variables.",
    attemptedAt,
  };
}
