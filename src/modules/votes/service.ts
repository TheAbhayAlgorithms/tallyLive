import { GoneError, NotFoundError, ValidationError } from "@/lib/errors";
import { getRealtimeAdapter, type RealtimeAdapter } from "@/lib/realtime";
import { pollRepo, type PollRepo } from "@/modules/polls/repo";
import { computeEffectiveStatus, mapPollToResultsDto } from "@/modules/polls/service";
import { voteRepo, type VoteRepo } from "./repo";
import { castVoteSchema, type VoteReceiptDto } from "./schema";

export function createVoteService(
  votes: VoteRepo = voteRepo,
  polls: PollRepo = pollRepo,
  realtime: RealtimeAdapter = getRealtimeAdapter(),
) {
  return {
    async castVote(params: {
      pollIdOrSlug: string;
      rawInput: unknown;
      voterHash: string;
      idempotencyKey: string | null;
    }): Promise<VoteReceiptDto> {
      const input = castVoteSchema.parse(params.rawInput);
      const poll = await polls.findByIdOrSlug(params.pollIdOrSlug);

      if (!poll) {
        throw new NotFoundError("Poll not found");
      }

      const now = new Date();
      if (computeEffectiveStatus(poll, now) === "CLOSED") {
        throw new GoneError("This poll is closed and no longer accepting votes");
      }

      if (!poll.allowMultiple && input.optionIds.length > 1) {
        throw new ValidationError("This poll only allows selecting a single option");
      }

      const updatedPoll = await votes.recordVotes({
        pollId: poll.id,
        allowMultiple: poll.allowMultiple,
        optionIds: input.optionIds,
        voterHash: params.voterHash,
        idempotencyKey: params.idempotencyKey,
      });

      const results = mapPollToResultsDto(updatedPoll, now);

      await realtime.publish(`poll:${updatedPoll.id}`, {
        type: "poll.updated",
        payload: results,
      });

      return {
        pollId: updatedPoll.id,
        votedOptionIds: input.optionIds,
        results,
      };
    },
  };
}

export const voteService = createVoteService();
