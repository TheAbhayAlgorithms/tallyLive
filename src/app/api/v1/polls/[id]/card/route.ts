import { NextResponse } from "next/server";
import { z } from "zod";
import { parseQuery, withHandler } from "@/lib/http";
import { renderResultCardPngResponse, renderResultCardSvg } from "@/modules/share/card";
import { getPublicResultCardData } from "@/modules/share/service";

const CardQuerySchema = z.object({
  format: z.enum(["png", "svg"]).default("png"),
  ratio: z.enum(["1:1", "9:16", "16:9"]).default("16:9"),
});

export const GET = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const { id } = await params;
  const { format, ratio } = parseQuery(req.url, CardQuerySchema);
  const { card, cacheControl } = await getPublicResultCardData(id);

  const commonHeaders: Record<string, string> = {
    "Cache-Control": cacheControl,
    "X-Results-Scope": "viewer",
    "X-Request-Id": ctx.requestId,
  };

  if (format === "svg") {
    const svg = renderResultCardSvg(card, ratio);
    return new NextResponse(svg, {
      status: 200,
      headers: {
        ...commonHeaders,
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Content-Disposition": `inline; filename="poll-${card.code}-${ratio.replace(":", "x")}.svg"`,
      },
    });
  }

  return renderResultCardPngResponse(card, ratio, {
    ...commonHeaders,
    "Content-Disposition": `inline; filename="poll-${card.code}-${ratio.replace(":", "x")}.png"`,
  });
});
