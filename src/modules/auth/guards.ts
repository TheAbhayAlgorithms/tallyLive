import crypto from "crypto";
import { db } from "@/lib/db";
import { forbidden, gone, notFound, unauthorized } from "@/lib/errors";
import type { Viewer } from "@/lib/http";
import { isOwnerOrAdmin } from "@/modules/votes/service";

export function requireUser(viewer: Viewer): { userId: string } {
  if (viewer.kind !== "user") {
    throw unauthorized("Sign in is required to perform this action");
  }
  return { userId: viewer.userId };
}

export async function requireOwnerOrAdminKey(
  idOrCode: string,
  viewer: Viewer,
  adminKey: string | null,
) {
  const poll = await db.poll.findFirst({
    where: { OR: [{ id: idOrCode }, { code: idOrCode }] },
    include: { options: { orderBy: { position: "asc" } } },
  });

  if (!poll) {
    throw notFound("Poll not found", "POLL_NOT_FOUND");
  }
  if (poll.deletedAt) {
    throw gone("Poll has been deleted");
  }

  if (viewer.kind !== "user" && !adminKey) {
    throw unauthorized("Owner session or X-Admin-Key is required");
  }

  if (!isOwnerOrAdmin(poll, viewer, adminKey)) {
    throw forbidden("You do not have permission to manage this poll");
  }

  return poll;
}

export function hashAdminKey(adminKey: string): string {
  return crypto.createHash("sha256").update(adminKey).digest("hex");
}

export function verifyAdminKeyConstantTime(adminKey: string, storedHash: string | null): boolean {
  if (!storedHash) return false;
  const incoming = hashAdminKey(adminKey);
  const a = Buffer.from(incoming, "utf8");
  const b = Buffer.from(storedHash, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
