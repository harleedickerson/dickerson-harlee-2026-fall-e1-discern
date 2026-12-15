import { internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { MODEL } from "./observations";

// Test accounts for checking the Archive in every state (Milestone 3 feedback,
// item 3). Run from the CLI:
//   npx convex run archiveTestData:create
//   npx convex run archiveTestData:clear
// Sign in on the site with one of these emails to see that account's Archive.
//   Archive Test   archive-test@example.com    one piece per state
//   Archive Empty  archive-empty@example.com   no sessions, nothing answered

const TEST_EMAIL = "archive-test@example.com";
const EMPTY_EMAIL = "archive-empty@example.com";

// One answer per case. "harbor-lines" is deliberately not in pieces, so it
// reads as a piece removed from the CMS.
const CASES: {
  case: string;
  pieceSlug: string;
  text: string;
  reply:
    | { status: "replied"; text: string; confidence: "confident" | "less_certain"; citedTermSlugs?: string[] }
    | { status: "pending" | "refused" | "error" };
}[] = [
  {
    case: "removed",
    pieceSlug: "harbor-lines",
    text: "The boats line up like they are waiting.",
    reply: {
      status: "replied",
      text: "Your eye settling on the boats first is Repetition at work.",
      citedTermSlugs: ["repetition"],
      confidence: "confident",
    },
  },
  // The rest use each piece's [User-Response] and [AI-Reply] from the Framer CMS.
  {
    case: "error",
    pieceSlug: "city-buildings",
    text: "It feels like I’m peeking through the trees at the city. The leaves look close and blurry, while the buildings feel far away. My eye keeps going to that pointed tower in the distance.",
    reply: { status: "error" },
  },
  {
    case: "refused",
    pieceSlug: "armchairs-and-a-wooden-table",
    text: "The light at the windows catches me first, then I follow the room down into the shadows. The wood makes it feel warm, even though the space feels quite formal.",
    reply: { status: "refused" },
  },
  {
    case: "pending",
    pieceSlug: "kitchen-in-black-white",
    text: "This feels like an ordinary kitchen caught in a really still moment. Most of it disappears into shadow, so the few things catching the light become more interesting. The shiny metal and the soft beam make the room feel both solid and a little hazy.",
    reply: { status: "pending" },
  },
  {
    case: "less certain",
    pieceSlug: "lighted-room",
    text: "The lamps pull my eye toward the bright doors at the back. They seem to get smaller and closer together, which makes the room feel really long. I like the warm patches of light along the wall against the dark seating. It feels cozy, even with all that shadow.",
    reply: {
      status: "replied",
      text: "You’re noticing repetition with a progression in apparent size and spacing as the lamps recede. The lights and seating edges act as leading lines, drawing your eye through the room and creating depth. The warm color temperature of the light, surrounded by shadows, supports that cozy feeling",
      confidence: "less_certain",
    },
  },
  {
    case: "confident",
    pieceSlug: "roadtrip-view",
    text: "The mirror catches my eye first because it feels so close. Inside it, the road pulls me toward the distance, while the mountain sits beyond the field. Having these two views at once makes the scene feel like a moment in a journey.",
    reply: {
      status: "replied",
      text: "The mirror’s large proportion of the frame makes it a focal point, while the small, distant mountain reinforces depth. The mirror provides framing for the road, whose leading lines draw your eye toward the horizon. Above, the sky’s negative space gives the landscape breathing room. I read your sense of journey in that movement between the close reflection and the open distance.",
      confidence: "confident",
    },
  },
];

// Cited Terms for a reply with none listed: the piece's Terms Shown whose name
// appears in the reply text (the same rule the real AI reply uses).
async function citedTerms(ctx: MutationCtx, pieceSlug: string, text: string): Promise<string[]> {
  const piece = await ctx.db
    .query("pieces")
    .withIndex("by_slug", (q) => q.eq("slug", pieceSlug))
    .unique();
  const lower = text.toLowerCase();
  const cited: string[] = [];
  for (const slug of piece?.termSlugs ?? []) {
    const term = await ctx.db
      .query("terms")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (term && lower.includes(term.term.toLowerCase())) cited.push(slug);
  }
  return cited;
}

async function userByEmail(ctx: MutationCtx, email: string) {
  return await ctx.db
    .query("users")
    .withIndex("by_email", (q) => q.eq("email", email))
    .unique();
}

// Deletes a test user and everything saved under them.
async function removeUser(ctx: MutationCtx, userId: Id<"users">): Promise<number> {
  let removed = 0;
  for await (const response of ctx.db
    .query("userResponses")
    .withIndex("by_user", (q) => q.eq("userId", userId))) {
    for await (const reply of ctx.db
      .query("aiReplies")
      .withIndex("by_userResponseId", (q) => q.eq("userResponseId", response._id))) {
      for await (const tap of ctx.db
        .query("feedback")
        .withIndex("by_aiReplyId", (q) => q.eq("aiReplyId", reply._id))) {
        await ctx.db.delete("feedback", tap._id);
      }
      await ctx.db.delete("aiReplies", reply._id);
    }
    await ctx.db.delete("userResponses", response._id);
    removed++;
  }
  for await (const session of ctx.db.query("sessions")) {
    if (session.userId === userId) await ctx.db.delete("sessions", session._id);
  }
  for await (const browser of ctx.db
    .query("userBrowsers")
    .withIndex("by_user_and_client", (q) => q.eq("userId", userId))) {
    await ctx.db.delete("userBrowsers", browser._id);
  }
  for await (const practice of ctx.db
    .query("practiceSessions")
    .withIndex("by_user_started", (q) => q.eq("userId", userId))) {
    for await (const shown of ctx.db
      .query("sessionPieces")
      .withIndex("by_session", (q) => q.eq("practiceSessionId", practice._id))) {
      await ctx.db.delete("sessionPieces", shown._id);
    }
    await ctx.db.delete("practiceSessions", practice._id);
  }
  await ctx.db.delete("users", userId);
  return removed;
}

// Creates (or recreates) both test accounts.
export const create = internalMutation({
  args: {},
  returns: v.object({ answers: v.array(v.string()) }),
  handler: async (ctx) => {
    for (const email of [TEST_EMAIL, EMPTY_EMAIL]) {
      const existing = await userByEmail(ctx, email);
      if (existing) await removeUser(ctx, existing._id);
    }
    await ctx.db.insert("users", { name: "Archive Empty", email: EMPTY_EMAIL });
    const userId = await ctx.db.insert("users", { name: "Archive Test", email: TEST_EMAIL });

    const answers: string[] = [];
    for (const c of CASES) {
      const userResponseId = await ctx.db.insert("userResponses", {
        pieceSlug: c.pieceSlug,
        text: c.text,
        userId,
      });
      const reply =
        c.reply.status === "replied"
          ? {
              ...c.reply,
              citedTermSlugs: c.reply.citedTermSlugs ?? (await citedTerms(ctx, c.pieceSlug, c.reply.text)),
            }
          : c.reply;
      await ctx.db.insert("aiReplies", {
        userResponseId,
        pieceSlug: c.pieceSlug,
        model: "test-data",
        ...reply,
      });
      answers.push(c.case + ": " + c.pieceSlug);
    }
    return { answers };
  },
});

// Deletes both test accounts and everything saved under them.
export const clear = internalMutation({
  args: {},
  returns: v.object({ answersRemoved: v.number() }),
  handler: async (ctx) => {
    let answersRemoved = 0;
    for (const email of [TEST_EMAIL, EMPTY_EMAIL]) {
      const user = await userByEmail(ctx, email);
      if (user) answersRemoved += await removeUser(ctx, user._id);
    }
    return { answersRemoved };
  },
});

// Deletes the named accounts and everything saved under them. Run from the CLI.
export const removeAccounts = internalMutation({
  args: { emails: v.array(v.string()) },
  returns: v.object({ removed: v.array(v.string()), notFound: v.array(v.string()), answersRemoved: v.number() }),
  handler: async (ctx, { emails }) => {
    const removed: string[] = [];
    const notFound: string[] = [];
    let answersRemoved = 0;
    for (const email of emails) {
      const user = await userByEmail(ctx, email);
      if (!user) {
        notFound.push(email);
        continue;
      }
      answersRemoved += await removeUser(ctx, user._id);
      removed.push(email);
    }
    return { removed, notFound, answersRemoved };
  },
});

// Deletes one answer with its AI replies and feedback. Session history keeps
// the piece but forgets the deleted answer.
async function removeAnswer(ctx: MutationCtx, userId: Id<"users">, responseId: Id<"userResponses">) {
  const replies = ctx.db
    .query("aiReplies")
    .withIndex("by_userResponseId", (q) => q.eq("userResponseId", responseId));
  for await (const reply of replies) {
    const taps = ctx.db.query("feedback").withIndex("by_aiReplyId", (q) => q.eq("aiReplyId", reply._id));
    for await (const tap of taps) await ctx.db.delete("feedback", tap._id);
    await ctx.db.delete("aiReplies", reply._id);
  }
  const sessions = ctx.db
    .query("practiceSessions")
    .withIndex("by_user_started", (q) => q.eq("userId", userId));
  for await (const session of sessions) {
    const shown = ctx.db
      .query("sessionPieces")
      .withIndex("by_session", (q) => q.eq("practiceSessionId", session._id));
    for await (const row of shown) {
      if (row.responseId === responseId) await ctx.db.patch("sessionPieces", row._id, { responseId: undefined });
    }
  }
  await ctx.db.delete("userResponses", responseId);
}

// Removes one account's answers to the named pieces, with their AI replies and
// feedback, so those pieces leave that account's Archive. For curating the
// demo Archive. The pieces themselves stay. Run from the CLI.
export const removeAnswersForPieces = internalMutation({
  args: { email: v.string(), pieceSlugs: v.array(v.string()) },
  returns: v.object({ answersRemoved: v.number() }),
  handler: async (ctx, { email, pieceSlugs }) => {
    const user = await userByEmail(ctx, email);
    if (!user) throw new Error(`No account for ${email}.`);
    const slugs = new Set(pieceSlugs);
    let answersRemoved = 0;
    const responses = ctx.db.query("userResponses").withIndex("by_user", (q) => q.eq("userId", user._id));
    for await (const response of responses) {
      if (!slugs.has(response.pieceSlug)) continue;
      await removeAnswer(ctx, user._id, response._id);
      answersRemoved++;
    }
    return { answersRemoved };
  },
});

// Removes specific answers (by ID) from one account, with their AI replies and
// feedback. For curating the demo Archive when a piece has answers to keep and
// answers to drop. Run from the CLI.
export const removeAnswersByIds = internalMutation({
  args: { email: v.string(), responseIds: v.array(v.id("userResponses")) },
  returns: v.object({ answersRemoved: v.number(), skipped: v.array(v.id("userResponses")) }),
  handler: async (ctx, { email, responseIds }) => {
    const user = await userByEmail(ctx, email);
    if (!user) throw new Error(`No account for ${email}.`);
    let answersRemoved = 0;
    const skipped: Id<"userResponses">[] = [];
    for (const responseId of responseIds) {
      const response = await ctx.db.get(responseId);
      if (!response || response.userId !== user._id) {
        skipped.push(responseId);
        continue;
      }
      await removeAnswer(ctx, user._id, responseId);
      answersRemoved++;
    }
    return { answersRemoved, skipped };
  },
});

// Limits an account to the listed browsers: every other browser is signed out
// of it and can no longer reopen it (userBrowsers). Run from the CLI.
export const restrictAccountToBrowsers = internalMutation({
  args: { email: v.string(), keepClientIds: v.array(v.string()) },
  returns: v.object({ signedOut: v.number(), browsersRemoved: v.number() }),
  handler: async (ctx, { email, keepClientIds }) => {
    const user = await userByEmail(ctx, email);
    if (!user) throw new Error(`No account for ${email}.`);
    const keep = new Set(keepClientIds);
    let signedOut = 0;
    for await (const session of ctx.db.query("sessions")) {
      if (session.userId !== user._id || keep.has(session.clientId)) continue;
      await ctx.db.delete("sessions", session._id);
      signedOut++;
    }
    let browsersRemoved = 0;
    const browsers = ctx.db
      .query("userBrowsers")
      .withIndex("by_user_and_client", (q) => q.eq("userId", user._id));
    for await (const browser of browsers) {
      if (keep.has(browser.clientId)) continue;
      await ctx.db.delete("userBrowsers", browser._id);
      browsersRemoved++;
    }
    return { signedOut, browsersRemoved };
  },
});

// Adds one finished answer and AI reply to an account's Archive, for curating
// the demo Archive with copy from the CMS. Run from the CLI, then run
// observations:recomputeCitedTerms so the bold Terms are set.
export const addSavedAnswer = internalMutation({
  args: { email: v.string(), pieceSlug: v.string(), text: v.string(), replyText: v.string() },
  returns: v.id("userResponses"),
  handler: async (ctx, args) => {
    const user = await userByEmail(ctx, args.email);
    if (!user) throw new Error(`No account for ${args.email}.`);
    const userResponseId = await ctx.db.insert("userResponses", {
      pieceSlug: args.pieceSlug,
      text: args.text.trim(),
      userId: user._id,
    });
    await ctx.db.insert("aiReplies", {
      userResponseId,
      pieceSlug: args.pieceSlug,
      status: "replied",
      text: args.replyText.trim(),
      model: MODEL,
      confidence: "confident",
    });
    return userResponseId;
  },
});
