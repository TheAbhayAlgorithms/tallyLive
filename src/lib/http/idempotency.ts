import crypto from "crypto";
import type { NextRequest } from "next/server";
import { badRequest, conflict } from "@/lib/errors";
import { redis } from "@/lib/redis";

const IDEMPOTENCY_TTL_SECONDS = 86_400; // 24h
const LOCK_TTL_SECONDS = 10;

export interface StoredIdempotencyRecord<T = unknown> {
  bodyHash: string;
  status: number;
  body: T;
}

export function extractIdempotencyKey(req: NextRequest): string | null {
  const raw = req.headers.get("idempotency-key")?.trim();
  if (!raw) return null;
  if (raw.length < 16 || raw.length > 64) {
    throw badRequest("Idempotency-Key header must be between 16 and 64 characters");
  }
  return raw;
}

export function hashRequestBody(rawBody: string): string {
  return crypto.createHash("sha256").update(rawBody).digest("hex");
}

async function ensureRedisReady(): Promise<void> {
  if (redis.status === "wait") {
    await redis.connect();
  }
}

export async function runWithIdempotency<T>(params: {
  key: string | null;
  scope: string;
  rawBody: string;
  execute: () => Promise<{ status: number; body: T }>;
}): Promise<{ status: number; body: T; replayed: boolean }> {
  if (!params.key) {
    const result = await params.execute();
    return { ...result, replayed: false };
  }

  const recordKey = `idempotency:${params.scope}:${params.key}`;
  const lockKey = `idempotency:lock:${params.scope}:${params.key}`;
  const bodyHash = hashRequestBody(params.rawBody);

  await ensureRedisReady();

  // Check existing record before acquiring lock
  const existingRaw = await redis.get(recordKey);
  if (existingRaw) {
    const existing = JSON.parse(existingRaw) as StoredIdempotencyRecord<T>;
    if (existing.bodyHash !== bodyHash) {
      throw conflict(
        "Idempotency-Key was already used with a different request body",
        "IDEMPOTENCY_CONFLICT",
      );
    }
    return { status: existing.status, body: existing.body, replayed: true };
  }

  // Acquire short-lived Redis SET NX lock to prevent concurrent duplicate execution
  const locked = await redis.set(lockKey, "1", "EX", LOCK_TTL_SECONDS, "NX");
  if (locked !== "OK") {
    throw conflict(
      "A request with this Idempotency-Key is already in progress",
      "IDEMPOTENCY_CONFLICT",
    );
  }

  try {
    const result = await params.execute();
    const record: StoredIdempotencyRecord<T> = {
      bodyHash,
      status: result.status,
      body: result.body,
    };
    await redis.set(recordKey, JSON.stringify(record), "EX", IDEMPOTENCY_TTL_SECONDS);
    return { ...result, replayed: false };
  } finally {
    await redis.del(lockKey).catch(() => {});
  }
}
