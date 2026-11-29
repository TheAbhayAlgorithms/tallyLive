# PollPulse Duplicate Vote Prevention & Privacy

PollPulse uses a layered defence-in-depth approach to prevent duplicate and abusive voting while keeping casual polls frictionless on mobile devices.

## Layers

1. **Database Unique Constraint (Authoritative)**
   `Vote` enforces `@@unique([pollId, voterId])` in PostgreSQL. Even under 100+ concurrent requests for the same `voterId`, only one `INSERT` succeeds and the rest fail with `409 ALREADY_VOTED`.
2. **Signed `httpOnly` Voter Cookie (`pp_voter`)**
   Anonymous visitors receive a random 128-bit token signed with `VOTER_COOKIE_SECRET` (`SameSite=Lax`, `httpOnly`). The server stores only an HMAC-SHA256 hash of that token (`voterId`), never the raw cookie. Clearing cookies or switching browsers allows a new vote, which is an intentional usability trade-off for casual polls.
3. **Strict Voting Mode (`strictVoting`, optional)**
   When enabled, polls can require creator/voter login (`requireLogin`) and apply tighter sliding-window limits keyed by daily-salted `ipHash + userAgentHash`.
   - **Trade-offs:** Users behind shared Wi-Fi (offices, classrooms, conferences) or mobile carrier CGNAT share a single public IPv4 address. Aggressive IP-only blocking can lock out legitimate attendees in the same room; therefore IP hashes are used for rate limiting and anomaly scoring rather than hard 1-vote-per-IP blocks by default.
4. **Idempotency Keys (`Idempotency-Key`)**
   Clients send an `Idempotency-Key` header per submission attempt so network retries replay the original `201` receipt instead of triggering false duplicate errors or double-counting.

## Privacy

- Raw IP addresses and raw `pp_voter` cookies are **never** persisted to PostgreSQL.
- `ipHash` and `userAgentHash` use HMAC-SHA256 with a daily rotating salt (`YYYY-MM-DD`).
