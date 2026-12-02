import { withHandler } from "@/lib/http";
import { getPollSet } from "@/modules/sets/service";

export const GET = withHandler<{ id: string }>(async (_req, { params }) => {
  const { id } = await params;
  const set = await getPollSet(id);
  return {
    data: set,
    headers: {
      "Cache-Control": "private, no-store",
    },
  };
});
