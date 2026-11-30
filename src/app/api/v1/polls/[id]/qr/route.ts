import QRCode from "qrcode";
import { z } from "zod";
import { env } from "@/config/env";
import { db } from "@/lib/db";
import { gone, notFound } from "@/lib/errors";
import { parseQuery, withHandler } from "@/lib/http";
import { resolveQrColors } from "@/modules/share/contrast";

const QrQuerySchema = z.object({
  size: z.coerce.number().int().min(128).max(1024).default(512),
  format: z.enum(["svg", "png"]).default("svg"),
  fg: z.string().optional(),
  bg: z.string().optional(),
});

export const GET = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const query = parseQuery(req.url, QrQuerySchema);

  const poll = await db.poll.findFirst({
    where: { OR: [{ id }, { code: id }] },
    select: { id: true, code: true, deletedAt: true },
  });

  if (!poll) throw notFound("Poll not found", "POLL_NOT_FOUND");
  if (poll.deletedAt) throw gone("Poll has been deleted");

  const targetUrl = `${env.APP_URL.replace(/\/+$/, "")}/p/${poll.code}`;
  const { fg, bg } = resolveQrColors(query.fg, query.bg);

  const qrOptions = {
    errorCorrectionLevel: "M" as const,
    margin: 4,
    width: query.size,
    color: {
      dark: fg,
      light: bg,
    },
  };

  if (query.format === "png") {
    const buffer = await QRCode.toBuffer(targetUrl, {
      ...qrOptions,
      type: "png",
    });
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400",
        "X-Request-Id": ctx.requestId,
      },
    });
  }

  const svg = await QRCode.toString(targetUrl, {
    ...qrOptions,
    type: "svg",
  });

  return new Response(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
      "X-Request-Id": ctx.requestId,
    },
  });
});
