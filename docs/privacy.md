# PollPulse Privacy & Analytics Policy

## Privacy-First Analytics
- **Unique Viewers via HyperLogLog**: Page views (`POST /api/v1/polls/{id}/view`) are counted using Redis HyperLogLog (`PFADD views:hll:{pollId}`), which estimates unique viewers without storing a list of user identities or IP addresses.
- **Do Not Track & Global Privacy Control**: Requests carrying `DNT: 1` or `Sec-GPC: 1` skip view counting automatically.
- **No Third-Party Trackers**: PollPulse sets only the signed `pp_voter` cookie (for duplicate-vote prevention) and loads zero third-party analytics SDKs.
- **Aggregated Vote Metadata**: Only coarse device class (`mobile`, `tablet`, `desktop`), browser family, referrer category (`direct`, `qr`, `whatsapp`, `x`, `linkedin`, `email`, `other`), and optional CDN country code are recorded on votes. Raw IP addresses are never stored.

## Account Deletion & Data Retention
- Creators may delete their account (`DELETE /api/v1/me`) to remove personal data and anonymize owned polls.
- Salted `ipHash` / `userAgentHash` fields are retained for 90 days for abuse prevention and then purged.
