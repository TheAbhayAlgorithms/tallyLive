import { RATE_LIMIT_POLICIES } from "@/config/limits";
import { CastVoteInputSchema } from "@/contracts";
import { checkBotUserAgentHeuristics, recordVoteBurstTelemetry } from "@/lib/abuse";
import { badRequest, rateLimited } from "@/lib/errors";
import {
  checkRateLimit,
  extractIdempotencyKey,
  getClientIp,
  hashIpAddress,
  ok,
  readRawJsonBody,
  runWithIdempotency,
  withHandler,
} from "@/lib/http";
import {
  extractCountryHeader,
  parseBrowserFamily,
  parseDeviceClass,
  resolveReferrerSource,
} from "@/modules/insights/meta";
import { voteService } from "@/modules/votes/service";

export const POST = withHandler<{ id: string }>(async (req, { params, ctx }) => {
  const receivedAt = new Date();
  const { id } = await params;
  checkBotUserAgentHeuristics(req, ctx.requestId);
  const ip = getClientIp(req);
  const ipHash = hashIpAddress(ip);
  const voterKey = ctx.viewer.kind === "user" ? ctx.viewer.userId : ctx.viewer.voterId;

  const voterRl = await checkRateLimit({
    key: `vote:voter:${id}:${voterKey}`,
    limit: RATE_LIMIT_POLICIES.votePerVoter.limit,
    windowSeconds: RATE_LIMIT_POLICIES.votePerVoter.windowSec,
    failMode: "open",
  });
  ctx.rateLimit = voterRl;
  if (!voterRl.allowed) {
    throw rateLimited(voterRl.retryAfterSeconds);
  }

  const ipRl = await checkRateLimit({
    key: `vote:ip:${id}:${ipHash}`,
    limit: RATE_LIMIT_POLICIES.votePerIp.limit,
    windowSeconds: RATE_LIMIT_POLICIES.votePerIp.windowSec,
    failMode: "open",
  });
  if (!ipRl.allowed) {
    ctx.rateLimit = ipRl;
    throw rateLimited(ipRl.retryAfterSeconds);
  }

  await recordVoteBurstTelemetry(id, ipHash, ctx.requestId);

  const idempotencyKey = extractIdempotencyKey(req);
  const rawBody = await readRawJsonBody(req);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  const input = CastVoteInputSchema.parse(parsedJson);

  const userAgent = req.headers.get("user-agent") ?? "unknown";
  const shareParam = req.nextUrl.searchParams.get("s");
  const country = extractCountryHeader(req.headers);
  const deviceClass = parseDeviceClass(userAgent);
  const browserFamily = parseBrowserFamily(userAgent);
  const referrerSource = resolveReferrerSource(
    shareParam,
    req.headers.get("referer"),
  );

  const result = await runWithIdempotency({
    key: idempotencyKey,
    scope: `vote:${id}:${voterKey}`,
    rawBody,
    execute: async () => {
      const receipt = await voteService.castVote(id, input, ctx.viewer, {
        ip,
        userAgent,
        requestId: ctx.requestId,
        receivedAt,
        country,
        deviceClass,
        browserFamily,
        referrerSource,
      });
      return { status: 201, body: receipt };
    },
  });

  return ok(result.body, {
    status: result.status,
    requestId: ctx.requestId,
    rateLimit: voterRl,
    headers: result.replayed ? { "Idempotent-Replay": "true" } : undefined,
  });
});
