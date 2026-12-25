import { z } from "zod";

export const CHANNEL_TYPES = [
  "blog",
  "newsletter",
  "linkedin",
  "x",
  "video_script",
] as const;

export type ChannelType = (typeof CHANNEL_TYPES)[number];

export const APPROVAL_STATUSES = [
  "draft",
  "in_review",
  "approved",
  "published",
] as const;

export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const SEED_SOURCE_TYPES = ["keyword", "playbook", "idea"] as const;
export type SeedSourceType = (typeof SEED_SOURCE_TYPES)[number];

export const PUBLISH_ADAPTERS = ["webhook", "cms"] as const;
export type PublishAdapterType = (typeof PUBLISH_ADAPTERS)[number];

export const SourceSeedSchema = z.object({
  sourceType: z.enum(SEED_SOURCE_TYPES),
  sourceLabel: z.string().min(1).max(300),
  sourceDetail: z.string().max(2000).optional().default(""),
  targetKeywords: z.array(z.string()).default([]),
  checkedKeywords: z.array(z.string()).default([]),
});

export type SourceSeed = z.infer<typeof SourceSeedSchema>;

export const ChannelVariantSchema = z.object({
  title: z.string(),
  body: z.string(),
  userEdited: z.boolean().optional(),
  updatedAt: z.string(),
});

export type ChannelVariant = z.infer<typeof ChannelVariantSchema>;

export type ChannelVariantsMap = Partial<Record<ChannelType, ChannelVariant>>;

export const PublishRecordSchema = z.object({
  id: z.string(),
  adapter: z.enum(PUBLISH_ADAPTERS),
  target: z.string(),
  channelType: z.enum(CHANNEL_TYPES),
  status: z.enum(["succeeded", "failed"]),
  statusCode: z.number().nullable(),
  message: z.string(),
  externalId: z.string().optional(),
  externalUrl: z.string().optional(),
  attemptedAt: z.string(),
});

export type PublishRecord = z.infer<typeof PublishRecordSchema>;

export interface AdapterStatusSummary {
  webhook: {
    configured: boolean;
    label: string;
  };
  cms: {
    configured: boolean;
    provider: string;
    label: string;
  };
}

export interface SerializedDraft {
  id: string;
  userId: string;
  nicheId: string;
  title: string;
  channelType: ChannelType;
  body: string;
  channelVariants: ChannelVariantsMap;
  sourceSeed: SourceSeed;
  approvalStatus: ApprovalStatus;
  approvedAt: string | null;
  publishedAt: string | null;
  publishHistory: PublishRecord[];
  createdAt: string;
  updatedAt: string;
}

export const CreateDraftInputSchema = z.object({
  nicheId: z.string().min(1),
  channelType: z.enum(CHANNEL_TYPES).default("blog"),
  sourceSeed: SourceSeedSchema,
  title: z.string().min(1).max(300).optional(),
  body: z.string().max(100000).optional(),
});

export const UpdateDraftInputSchema = z.object({
  title: z.string().min(1).max(300).optional(),
  channelType: z.enum(CHANNEL_TYPES).optional(),
  body: z.string().max(100000).optional(),
  channelVariants: z.record(z.string(), ChannelVariantSchema).optional(),
  sourceSeed: SourceSeedSchema.optional(),
  approvalStatus: z.enum(APPROVAL_STATUSES).optional(),
});

export const PublishDraftInputSchema = z.object({
  adapter: z.enum(PUBLISH_ADAPTERS),
  retryOfId: z.string().optional(),
});

export interface RawDraftRecord {
  id: string;
  userId: string;
  nicheId: string;
  title: string;
  channelType: string;
  body: string;
  channelVariantsJson: string;
  sourceSeedJson: string;
  approvalStatus: string;
  approvedAt: Date | null;
  publishedAt: Date | null;
  publishHistoryJson: string;
  createdAt: Date;
  updatedAt: Date;
}

export function serializeDraft(record: RawDraftRecord): SerializedDraft {
  let channelVariants: ChannelVariantsMap = {};
  try {
    const parsed = JSON.parse(record.channelVariantsJson) as Record<string, unknown>;
    if (parsed && typeof parsed === "object") {
      for (const ch of CHANNEL_TYPES) {
        const entry = parsed[ch];
        const valid = ChannelVariantSchema.safeParse(entry);
        if (valid.success) {
          channelVariants[ch] = valid.data;
        }
      }
    }
  } catch {
    channelVariants = {};
  }

  let sourceSeed: SourceSeed = {
    sourceType: "idea",
    sourceLabel: record.title,
    sourceDetail: "",
    targetKeywords: [],
    checkedKeywords: [],
  };
  try {
    const parsed = SourceSeedSchema.safeParse(JSON.parse(record.sourceSeedJson));
    if (parsed.success) {
      sourceSeed = parsed.data;
    }
  } catch {
    // fallback above
  }

  let publishHistory: PublishRecord[] = [];
  try {
    const raw = JSON.parse(record.publishHistoryJson);
    if (Array.isArray(raw)) {
      publishHistory = raw
        .map((item) => PublishRecordSchema.safeParse(item))
        .filter((r): r is { success: true; data: PublishRecord } => r.success)
        .map((r) => r.data);
    }
  } catch {
    publishHistory = [];
  }

  const channelType: ChannelType = (CHANNEL_TYPES as readonly string[]).includes(record.channelType)
    ? (record.channelType as ChannelType)
    : "blog";

  const approvalStatus: ApprovalStatus = (APPROVAL_STATUSES as readonly string[]).includes(
    record.approvalStatus
  )
    ? (record.approvalStatus as ApprovalStatus)
    : "draft";

  return {
    id: record.id,
    userId: record.userId,
    nicheId: record.nicheId,
    title: record.title,
    channelType,
    body: record.body,
    channelVariants,
    sourceSeed,
    approvalStatus,
    approvedAt: record.approvedAt ? record.approvedAt.toISOString() : null,
    publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
    publishHistory,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
