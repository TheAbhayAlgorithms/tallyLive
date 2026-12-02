# PollPulse Moderation, Privacy & Appeals

## Data Stored for Abuse & Anomaly Prevention
- **Daily Salted Hashes**: Raw IP addresses and raw `User-Agent` strings are never persisted in PostgreSQL. Only daily-salted HMAC-SHA256 digests (`ipHash`, `userAgentHash`) and opaque `reporterVoterId` hashes are stored.
- **No Auto-Deletion**: Suspicious ballot-stuffing clusters are flagged with `VoteChoice.flaggedAt` so creators can review and exclude them without silently destroying audit records.
- **Content Filter**: Submitted poll text is checked synchronously using NFKC normalization, leetspeak/confusable folding, word-boundary profanity checks, creator `blockedTerms`, and optional PII/ML adapters. Rejected terms are never echoed back in error responses.

## Retention & Purge Policy
- `ipHash`, `userAgentHash`, and resolved `Report` records are retained for **90 days** for abuse investigation and rate-limit auditing, then purged or anonymized by scheduled maintenance.
- `AuditLog` entries for moderation actions (`POLL_AUTO_FLAGGED`, `POLL_BLOCKED`, `CREATOR_BANNED`, `SUSPICIOUS_VOTES_FLAGGED`) record only opaque IDs and timestamps.

## Appeals
- Creators whose polls are hidden (`isBlocked`) or accounts suspended (`isBanned`) may submit an appeal referencing the poll code and timestamp via the support contact in the application footer. Administrators review the audit trail and can restore false-positive flags.
