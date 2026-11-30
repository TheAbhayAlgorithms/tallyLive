import { NextRequest, NextResponse } from "next/server";
import { PollCodeSchema } from "@/contracts";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  const { code } = await params;
  const parsed = PollCodeSchema.safeParse(code);

  if (!parsed.success) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const target = new URL(`/p/${parsed.data}`, req.url);
  return NextResponse.redirect(target, 308);
}
