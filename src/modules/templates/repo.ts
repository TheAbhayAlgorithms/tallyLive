import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export interface TemplateRecord {
  id: string;
  slug: string;
  ownerId: string | null;
  title: string;
  category: string;
  payload: Prisma.JsonValue;
  isPublic: boolean;
  createdAt: Date;
}

const templateSelect = {
  id: true,
  slug: true,
  ownerId: true,
  title: true,
  category: true,
  payload: true,
  isPublic: true,
  createdAt: true,
};

export async function listPublicTemplateRecords(params: {
  category?: string;
  q?: string;
}): Promise<TemplateRecord[]> {
  const trimmedQ = params.q?.trim().toLowerCase();
  const rows = await db.template.findMany({
    where: {
      isPublic: true,
      ...(params.category ? { category: params.category } : {}),
    },
    orderBy: { createdAt: "asc" },
    select: templateSelect,
  });

  if (!trimmedQ) {
    return rows;
  }

  return rows.filter((row) => {
    if (row.title.toLowerCase().includes(trimmedQ)) return true;
    if (row.category.toLowerCase().includes(trimmedQ)) return true;
    const payload = row.payload as { question?: unknown; options?: unknown } | null;
    if (payload && typeof payload.question === "string" && payload.question.toLowerCase().includes(trimmedQ)) {
      return true;
    }
    return false;
  });
}

export async function listUserTemplateRecords(ownerId: string): Promise<TemplateRecord[]> {
  return db.template.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    select: templateSelect,
  });
}

export async function countUserTemplates(ownerId: string): Promise<number> {
  return db.template.count({ where: { ownerId } });
}

export async function createTemplateRecord(input: {
  slug: string;
  ownerId: string;
  title: string;
  category: string;
  payload: Record<string, unknown>;
  isPublic: boolean;
}): Promise<TemplateRecord> {
  return db.template.create({
    data: {
      slug: input.slug,
      ownerId: input.ownerId,
      title: input.title,
      category: input.category,
      payload: input.payload as Prisma.InputJsonValue,
      isPublic: input.isPublic,
    },
    select: templateSelect,
  });
}

export async function getTemplateById(id: string): Promise<TemplateRecord | null> {
  return db.template.findUnique({
    where: { id },
    select: templateSelect,
  });
}

export async function deleteTemplateById(id: string): Promise<void> {
  await db.template.delete({ where: { id } });
}
