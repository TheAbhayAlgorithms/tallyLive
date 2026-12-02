import { NextResponse } from "next/server";

import { metrics } from "@/lib/metrics";

export async function GET(request: Request): Promise<NextResponse> {
  const accept = request.headers.get("accept") ?? "";
  if (accept.includes("application/json")) {
    return NextResponse.json(metrics.snapshot(), { status: 200 });
  }

  return new NextResponse(metrics.toPrometheusText(), {
    status: 200,
    headers: {
      "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
