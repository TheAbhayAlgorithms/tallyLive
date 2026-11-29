# PollPulse Database Schema

All primary keys are string IDs (`cuid`) and all timestamps are stored in UTC (`timestamptz`).

```mermaid
erDiagram
  User ||--o{ Poll : owns
  User ||--o{ Vote : casts
  User ||--o{ AuditLog : performs
  Poll ||--o{ Option : has
  Poll ||--o{ Vote : receives
  Poll ||--o{ Round : schedules
  Poll ||--o{ Report : flagged_by
  Poll ||--o{ AuditLog : logs
  Vote ||--o{ VoteChoice : contains
  Option ||--o{ VoteChoice : selected_in

  User {
    string id PK
    string email UK
    string name
    timestamptz createdAt
  }

  Poll {
    string id PK
    string code UK
    string ownerId FK
    string question
    PollType type
    int maxSelections
    PollStatus status
    ResultsVisibility resultsVisibility
    int totalVotes
    int version
    timestamptz closesAt
    timestamptz deletedAt
  }

  Option {
    string id PK
    string pollId FK
    string label
    int position
    int voteCount
  }

  Vote {
    string id PK
    string pollId FK
    string voterId
    string userId FK
    timestamptz createdAt
  }

  VoteChoice {
    string id PK
    string voteId FK
    string optionId FK
    int rank
    string text
    string normalizedText
  }

  Round {
    string id PK
    string pollId FK
    int index
    RoundStatus status
  }

  Report {
    string id PK
    string pollId FK
    string reporterVoterId
    ReportReason reason
    ReportStatus status
  }

  Template {
    string id PK
    string slug UK
    string title
    string category
    jsonb payload
    boolean isPublic
  }

  IdempotencyKey {
    string key PK
    string scope
    string responseHash
    jsonb responseBody
    timestamptz createdAt
  }

  AuditLog {
    string id PK
    string pollId FK
    string actorId FK
    string action
    jsonb meta
    timestamptz createdAt
  }
```
