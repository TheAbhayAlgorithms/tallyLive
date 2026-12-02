import { PrismaClient, type PollStatus, type PollType } from "@prisma/client";

const prisma = new PrismaClient();

const TEMPLATES = [
  {
    slug: "quick-yes-no",
    title: "Quick yes/no",
    category: "Meetings",
    payload: {
      question: "Should we proceed with this proposal?",
      type: "SINGLE",
      options: ["Yes", "No", "Need more info"],
    },
  },
  {
    slug: "team-lunch",
    title: "Team lunch",
    category: "Fun",
    payload: {
      question: "Where should we order lunch from today?",
      type: "SINGLE",
      options: ["Tacos", "Sushi", "Mediterranean", "Pizza"],
    },
  },
  {
    slug: "retro-mood",
    title: "Retro mood",
    category: "Team",
    payload: {
      question: "How are you feeling about this sprint?",
      type: "SINGLE",
      options: ["Energized", "Steady", "Stretched", "Blocked"],
    },
  },
  {
    slug: "feature-priority",
    title: "Feature priority",
    category: "Product",
    payload: {
      question: "Which features should we prioritize next quarter?",
      type: "MULTIPLE",
      maxSelections: 2,
      options: ["Real-time exports", "Slack integration", "Custom themes", "API webhooks"],
    },
  },
  {
    slug: "meeting-time-vibe-check",
    title: "Meeting time vibe check",
    category: "Meetings",
    payload: {
      question: "Which time slots work best for our weekly sync?",
      type: "MULTIPLE",
      maxSelections: 3,
      options: ["Tue 10:00 UTC", "Wed 14:00 UTC", "Thu 16:00 UTC", "Async only"],
    },
  },
  {
    slug: "quiz-question",
    title: "Quiz question",
    category: "Education",
    payload: {
      question: "Which HTTP status code indicates a resource was created?",
      type: "SINGLE",
      options: ["200 OK", "201 Created", "204 No Content", "304 Not Modified"],
    },
  },
  {
    slug: "word-cloud-icebreaker",
    title: "Word cloud icebreaker",
    category: "Fun",
    payload: {
      question: "In one word, describe your current week",
      type: "WORDCLOUD",
      options: [],
    },
  },
  {
    slug: "nps-0-10",
    title: "NPS 0-10",
    category: "Product",
    payload: {
      question: "How likely are you to recommend PollPulse to a colleague?",
      type: "SINGLE",
      options: ["0-3 (Detractor)", "4-6 (Passive)", "7-8 (Satisfied)", "9-10 (Promoter)"],
    },
  },
  {
    slug: "standup-mood",
    title: "Standup mood",
    category: "Team",
    payload: {
      question: "What is your energy level heading into today's standup?",
      type: "SINGLE",
      options: ["High energy", "Focused", "Need help unblocking", "Low battery"],
    },
  },
  {
    slug: "sprint-retro-start-stop-continue",
    title: "Sprint retro Start/Stop/Continue",
    category: "Team",
    payload: {
      question: "Share one practice our team should start, stop, or continue",
      type: "WORDCLOUD",
      options: [],
    },
  },
  {
    slug: "pizza-toppings",
    title: "Pizza toppings",
    category: "Fun",
    payload: {
      question: "Pick your top pizza toppings for team Friday",
      type: "MULTIPLE",
      maxSelections: 3,
      options: ["Margherita", "Pepperoni", "Mushrooms", "Jalapenos", "Olives"],
    },
  },
  {
    slug: "rank-our-roadmap",
    title: "Rank our roadmap",
    category: "Product",
    payload: {
      question: "Rank our Q4 roadmap themes from highest to lowest priority",
      type: "RANKED",
      options: ["Mobile speed", "Enterprise SSO", "Live analytics", "API integrations"],
    },
  },
  {
    slug: "quiz-warm-up",
    title: "Quiz warm-up",
    category: "Education",
    payload: {
      question: "Which Postgres isolation level prevents dirty and non-repeatable reads?",
      type: "SINGLE",
      options: ["Read Committed", "Repeatable Read", "Serializable"],
    },
  },
  {
    slug: "event-feedback-1-5",
    title: "Event feedback 1-5",
    category: "Events",
    payload: {
      question: "How would you rate today's session overall?",
      type: "SINGLE",
      options: ["5 — Outstanding", "4 — Great", "3 — Good", "2 — Fair", "1 — Needs work"],
    },
  },
  {
    slug: "book-club-pick",
    title: "Book club pick",
    category: "Team",
    payload: {
      question: "Rank our candidates for next month's book club",
      type: "RANKED",
      options: [
        "Designing Data-Intensive Applications",
        "The Staff Engineer's Path",
        "A Philosophy of Software Design",
      ],
    },
  },
  {
    slug: "name-our-project",
    title: "Name our project",
    category: "Product",
    payload: {
      question: "Suggest a codename for our upcoming internal release",
      type: "FREETEXT",
      options: [],
    },
  },
  {
    slug: "workshop-topics",
    title: "Workshop topics",
    category: "Education",
    payload: {
      question: "Which deep-dive workshops would you attend this month?",
      type: "MULTIPLE",
      maxSelections: 2,
      options: ["Query tuning", "Playwright testing", "Accessibility audits", "Edge caching"],
    },
  },
  {
    slug: "release-go-no-go",
    title: "Release readiness check",
    category: "Meetings",
    payload: {
      question: "Are all launch checks green to ship v2.4 today?",
      type: "SINGLE",
      options: ["Go for launch", "Hold — open blocker", "Need sign-off review"],
    },
  },
  {
    slug: "conference-keynote-qa",
    title: "Keynote Q&A topic vote",
    category: "Events",
    payload: {
      question: "Which topic should the speaker cover first in Q&A?",
      type: "SINGLE",
      options: ["Architecture lessons", "Team scaling", "2027 roadmap", "Open Q&A"],
    },
  },
  {
    slug: "offsite-destination-rank",
    title: "Offsite destination",
    category: "Events",
    payload: {
      question: "Rank your top choices for our annual team offsite",
      type: "RANKED",
      options: ["Lisbon", "Kyoto", "Vancouver", "Reykjavik"],
    },
  },
] as const;

interface SeedPollSpec {
  code: string;
  ownerIndex: number;
  question: string;
  description: string | null;
  type: PollType;
  maxSelections: number;
  status: PollStatus;
  options: string[];
  voteTarget: number;
  closesInHours?: number;
}

const POLL_SPECS: SeedPollSpec[] = [
  {
    code: "PL10001",
    ownerIndex: 0,
    question: "Which TypeScript backend runtime do you prefer for new services?",
    description: "Comparing latency, tooling, and ecosystem maturity.",
    type: "SINGLE",
    maxSelections: 1,
    status: "OPEN",
    options: ["Node.js 22", "Bun", "Deno", "Cloudflare Workers"],
    voteTarget: 150,
    closesInHours: 72,
  },
  {
    code: "PL10002",
    ownerIndex: 0,
    question: "Which Q3 engineering initiatives should we fund?",
    description: "Select up to two priorities.",
    type: "MULTIPLE",
    maxSelections: 2,
    status: "OPEN",
    options: ["Zero-downtime migrations", "Edge caching", "Playwright CI", "OpenAPI SDKs"],
    voteTarget: 120,
    closesInHours: 48,
  },
  {
    code: "PL10003",
    ownerIndex: 1,
    question: "Rank your preferred offsite destinations",
    description: "1 = top choice.",
    type: "RANKED",
    maxSelections: 3,
    status: "OPEN",
    options: ["Lisbon", "Kyoto", "Vancouver"],
    voteTarget: 90,
    closesInHours: 96,
  },
  {
    code: "PL10004",
    ownerIndex: 1,
    question: "One word to describe our latest release?",
    description: "Responses appear in the live word cloud.",
    type: "WORDCLOUD",
    maxSelections: 1,
    status: "OPEN",
    options: [],
    voteTarget: 80,
    closesInHours: 24,
  },
  {
    code: "PL10005",
    ownerIndex: 2,
    question: "What should we improve in our developer onboarding?",
    description: "Short free-text feedback.",
    type: "FREETEXT",
    maxSelections: 1,
    status: "CLOSED",
    options: [],
    voteTarget: 60,
  },
  {
    code: "PL10006",
    ownerIndex: 2,
    question: "Draft: Next all-hands town hall date?",
    description: "Not yet published.",
    type: "SINGLE",
    maxSelections: 1,
    status: "DRAFT",
    options: ["First Monday", "Second Wednesday", "Last Friday"],
    voteTarget: 0,
  },
];

const WORDCLOUD_WORDS = ["fast", "clean", "reliable", "smooth", "snappy", "solid", "intuitive"];
const FREETEXT_NOTES = [
  "Add a one-command seed script",
  "Document local Redis setup",
  "Include architecture diagram",
  "Automate preview environments",
];

async function main(): Promise<void> {
  console.log("Seeding PollPulse database...");

  // 1. Seed 8 public templates
  for (const tpl of TEMPLATES) {
    await prisma.template.upsert({
      where: { slug: tpl.slug },
      update: {
        title: tpl.title,
        category: tpl.category,
        payload: tpl.payload,
        isPublic: true,
      },
      create: {
        slug: tpl.slug,
        title: tpl.title,
        category: tpl.category,
        payload: tpl.payload,
        isPublic: true,
      },
    });
  }

  // 2. Seed 3 users
  const userInputs = [
    { email: "alice@pollpulse.dev", name: "Alice Chen" },
    { email: "bob@pollpulse.dev", name: "Bob Martinez" },
    { email: "carol@pollpulse.dev", name: "Carol Patel" },
  ];

  const users = [];
  for (const u of userInputs) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name },
      create: { email: u.email, name: u.name },
    });
    users.push(user);
  }

  // 3. Seed 6 polls + 500 realistic votes
  const now = new Date();
  let totalGeneratedVotes = 0;

  for (const spec of POLL_SPECS) {
    const existing = await prisma.poll.findUnique({ where: { code: spec.code } });
    if (existing) {
      await prisma.poll.delete({ where: { id: existing.id } });
    }

    const owner = users[spec.ownerIndex];
    const closesAt = spec.closesInHours
      ? new Date(now.getTime() + spec.closesInHours * 3_600_000)
      : null;

    const poll = await prisma.poll.create({
      data: {
        code: spec.code,
        ownerId: owner ? owner.id : null,
        question: spec.question,
        description: spec.description,
        type: spec.type,
        maxSelections: spec.maxSelections,
        status: spec.status,
        closesAt,
        closedAt: spec.status === "CLOSED" ? now : null,
        options: {
          create: spec.options.map((label, idx) => ({
            label,
            position: idx,
          })),
        },
      },
      include: {
        options: { orderBy: { position: "asc" } },
      },
    });

    const optionCounts = new Map<string, number>();
    for (const opt of poll.options) {
      optionCounts.set(opt.id, 0);
    }

    for (let i = 0; i < spec.voteTarget; i++) {
      const voterId = `seed-voter-${spec.code}-${i}`;
      const choices: Array<{
        optionId?: string;
        rank?: number;
        text?: string;
        normalizedText?: string;
      }> = [];

      if (spec.type === "SINGLE" && poll.options.length > 0) {
        const chosen = poll.options[(i * 7 + 3) % poll.options.length];
        if (chosen) {
          choices.push({ optionId: chosen.id });
          optionCounts.set(chosen.id, (optionCounts.get(chosen.id) ?? 0) + 1);
        }
      } else if (spec.type === "MULTIPLE" && poll.options.length >= 2) {
        const first = poll.options[i % poll.options.length];
        const second = poll.options[(i + 1) % poll.options.length];
        if (first) {
          choices.push({ optionId: first.id });
          optionCounts.set(first.id, (optionCounts.get(first.id) ?? 0) + 1);
        }
        if (second && second.id !== first?.id && i % 2 === 0) {
          choices.push({ optionId: second.id });
          optionCounts.set(second.id, (optionCounts.get(second.id) ?? 0) + 1);
        }
      } else if (spec.type === "RANKED" && poll.options.length > 0) {
        poll.options.forEach((opt, idx) => {
          const rank = ((idx + i) % poll.options.length) + 1;
          choices.push({ optionId: opt.id, rank });
          optionCounts.set(opt.id, (optionCounts.get(opt.id) ?? 0) + 1);
        });
      } else if (spec.type === "WORDCLOUD") {
        const word = WORDCLOUD_WORDS[i % WORDCLOUD_WORDS.length] ?? "fast";
        choices.push({ text: word, normalizedText: word.toLowerCase() });
      } else if (spec.type === "FREETEXT") {
        const note = FREETEXT_NOTES[i % FREETEXT_NOTES.length] ?? "Great workflow";
        choices.push({ text: note, normalizedText: note.toLowerCase() });
      }

      await prisma.vote.create({
        data: {
          pollId: poll.id,
          voterId,
          userId: i < users.length ? users[i]?.id : null,
          choices: {
            create: choices,
          },
        },
      });
      totalGeneratedVotes++;
    }

    for (const [optionId, count] of optionCounts.entries()) {
      await prisma.option.update({
        where: { id: optionId },
        data: { voteCount: count },
      });
    }

    await prisma.poll.update({
      where: { id: poll.id },
      data: { totalVotes: spec.voteTarget },
    });
  }

  console.log(
    `Seeded ${users.length} users, ${POLL_SPECS.length} polls, ${totalGeneratedVotes} votes, and ${TEMPLATES.length} templates.`,
  );
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
