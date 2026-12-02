import crypto from "crypto";
import { forbidden, notFound, unauthorized } from "@/lib/errors";
import type { Viewer } from "@/lib/http";
import { sanitizeText } from "@/modules/common/schema";
import { getPollByIdOrCodeWithOptions } from "@/modules/polls/repo";
import {
  countUserTemplates,
  createTemplateRecord,
  deleteTemplateById,
  getTemplateById,
  listPublicTemplateRecords,
  listUserTemplateRecords,
  type TemplateRecord,
} from "./repo";
import {
  CreateTemplateInputSchema,
  TemplatePayloadSchema,
  type TemplateItem,
} from "./schema";

export const MAX_TEMPLATES_PER_USER = 50;

function slugifyTitle(title: string): string {
  const base = sanitizeText(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = crypto.randomBytes(4).toString("hex");
  return `${base || "template"}-${suffix}`;
}

function mapTemplate(record: TemplateRecord): TemplateItem {
  const payloadObj =
    record.payload && typeof record.payload === "object" && !Array.isArray(record.payload)
      ? (record.payload as TemplateItem["payload"])
      : {};

  return {
    id: record.id,
    slug: record.slug,
    ownerId: record.ownerId,
    title: record.title,
    category: record.category,
    isPublic: record.isPublic,
    payload: payloadObj,
    createdAt: record.createdAt.toISOString(),
  };
}

export async function listPublicTemplates(params: {
  category?: string;
  q?: string;
}): Promise<TemplateItem[]> {
  const rows = await listPublicTemplateRecords(params);
  return rows.map(mapTemplate);
}

export async function listMyTemplates(viewer: Viewer): Promise<TemplateItem[]> {
  if (viewer.kind !== "user") {
    throw unauthorized("Sign in to view your saved templates");
  }
  const rows = await listUserTemplateRecords(viewer.userId);
  return rows.map(mapTemplate);
}

export async function createMyTemplate(
  rawBody: unknown,
  viewer: Viewer,
): Promise<TemplateItem> {
  if (viewer.kind !== "user") {
    throw unauthorized("Sign in to save templates");
  }

  const input = CreateTemplateInputSchema.parse(rawBody);
  const existingCount = await countUserTemplates(viewer.userId);
  if (existingCount >= MAX_TEMPLATES_PER_USER) {
    throw forbidden(`You can save at most ${MAX_TEMPLATES_PER_USER} custom templates`);
  }

  let validatedPayload: Record<string, unknown>;

  if (input.pollId) {
    const poll = await getPollByIdOrCodeWithOptions(input.pollId);
    if (!poll) {
      throw notFound("Poll not found", "POLL_NOT_FOUND");
    }
    const derived = TemplatePayloadSchema.parse({
      question: poll.question,
      ...(poll.description ? { description: poll.description } : {}),
      type: poll.type,
      options:
        poll.type === "WORDCLOUD" || poll.type === "FREETEXT"
          ? []
          : poll.options.map((o) => o.label),
      maxSelections: poll.maxSelections,
      resultsVisibility: poll.resultsVisibility,
    });
    validatedPayload = derived;
  } else {
    validatedPayload = TemplatePayloadSchema.parse(input.payload);
  }

  const created = await createTemplateRecord({
    slug: slugifyTitle(input.title),
    ownerId: viewer.userId,
    title: input.title,
    category: input.category,
    payload: validatedPayload,
    isPublic: input.isPublic,
  });

  return mapTemplate(created);
}

export async function deleteMyTemplate(templateId: string, viewer: Viewer): Promise<void> {
  if (viewer.kind !== "user") {
    throw unauthorized("Sign in to delete templates");
  }

  const existing = await getTemplateById(templateId);
  if (!existing) {
    throw notFound("Template not found");
  }
  if (existing.ownerId !== viewer.userId) {
    throw forbidden("You can only delete your own templates");
  }

  await deleteTemplateById(existing.id);
}
