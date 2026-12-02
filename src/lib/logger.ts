import pino from "pino";

/**
 * Structured JSON logger configured to redact sensitive PII and secrets
 * (emails, raw IPs, cookies, auth headers, and admin keys).
 */
export const logger = pino({
  level: process.env.NODE_ENV === "test" ? "silent" : "info",
  redact: {
    paths: [
      "email",
      "*.email",
      "ip",
      "*.ip",
      "cookie",
      "*.cookie",
      "cookies",
      "*.cookies",
      "authorization",
      "*.authorization",
      "adminKey",
      "*.adminKey",
      "x-admin-key",
      "password",
    ],
    censor: "[REDACTED]",
  },
  base: {
    service: "pollpulse",
  },
});

export function logWithRequestId(
  level: "info" | "warn" | "error",
  message: string,
  meta: Record<string, unknown> & { requestId?: string },
): void {
  logger[level](meta, message);
}
