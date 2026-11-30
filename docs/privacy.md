# PollPulse Privacy & Data Retention

PollPulse is designed to collect the minimum data needed to run reliable, abuse-resistant polls.

## What We Store

- **Creator accounts (`User`, `Account`, `Session`):** Email, display name, and avatar URL from your sign-in provider. Emails are **never** included in any public poll or vote API payload.
- **Anonymous voters:** A random 128-bit `pp_voter` cookie stored only as an HMAC-SHA256 hash (`voterId`) in PostgreSQL.
- **Abuse & rate-limit metadata:** `ipHash` and `userAgentHash` computed with a daily rotating HMAC salt. Raw IP addresses are never stored.

## Account Deletion & Anonymisation

- Creators can delete their account via `DELETE /api/v1/me`.
- Deletion removes personal `User`, `Account`, and `Session` records and anonymises owned polls (`ownerId = null`) and votes (`userId = null`) so poll integrity is preserved without retaining personal data.
