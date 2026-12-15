import { query, mutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";

// A session lasts 5 minutes from its start. The end time is worked out from
// practiceSessions.startedAt, so every piece in the session shares one timer.
export const SESSION_MS = 5 * 60 * 1000;

// Days of practice are counted in America/Los_Angeles calendar days, so the
// week boundary is the same for every viewer in that time zone.

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// Start of the nth Sunday of a month, at `hourUtc` UTC.
function nthSundayUtc(year: number, month: number, n: number, hourUtc: number): number {
  const firstDay = new Date(Date.UTC(year, month, 1)).getUTCDay(); // 0 = Sunday
  const firstSunday = 1 + ((7 - firstDay) % 7);
  return Date.UTC(year, month, firstSunday + (n - 1) * 7, hourUtc);
}

// Los Angeles is UTC−7 during US daylight time (from 2 a.m. on the second
// Sunday of March to 2 a.m. on the first Sunday of November) and UTC−8
// otherwise. Worked out by hand so the query does not rely on time-zone data.
function losAngelesOffsetMs(ms: number): number {
  const year = new Date(ms).getUTCFullYear();
  const dstStart = nthSundayUtc(year, 2, 2, 10); // 2 a.m. PST = 10:00 UTC
  const dstEnd = nthSundayUtc(year, 10, 1, 9); // 2 a.m. PDT = 09:00 UTC
  return ms >= dstStart && ms < dstEnd ? -7 * HOUR_MS : -8 * HOUR_MS;
}

// A whole number for each Los Angeles calendar day (days since 1970-01-01).
function losAngelesDayNumber(ms: number): number {
  return Math.floor((ms + losAngelesOffsetMs(ms)) / DAY_MS);
}

// 0 = Monday … 6 = Sunday. Day 0 (1970-01-01) was a Thursday, index 3.
function mondayIndex(dayNumber: number): number {
  return (((dayNumber + 3) % 7) + 7) % 7;
}

// The user signed in on this browser, or null.
async function userForClient(ctx: QueryCtx, clientId: string) {
  const session = await ctx.db
    .query("sessions")
    .withIndex("by_client", (q) => q.eq("clientId", clientId))
    .unique();
  if (!session) return null;
  return await ctx.db.get(session.userId);
}

// Home page numbers. Read-only. `now` comes from the page (Convex queries
// should not read the clock), and the Los Angeles dates are worked out here.
export const homeSummary = query({
  args: { clientId: v.string(), now: v.number() },
  returns: v.union(
    v.null(),
    v.object({
      userName: v.string(),
      daysOfPractice: v.number(),
      thisWeek: v.array(v.boolean()),
      todayIndex: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const user = await userForClient(ctx, args.clientId);
    if (!user) return null;

    const today = losAngelesDayNumber(args.now);
    const todayIndex = mondayIndex(today);
    const monday = today - todayIndex;

    const practicedDays = new Set<number>();
    const thisWeek = [false, false, false, false, false, false, false];
    const sessions = ctx.db
      .query("practiceSessions")
      .withIndex("by_user_started", (q) => q.eq("userId", user._id));
    for await (const session of sessions) {
      const day = losAngelesDayNumber(session.startedAt);
      practicedDays.add(day);
      const offset = day - monday;
      if (offset >= 0 && offset < 7) thisWeek[offset] = true;
    }

    return {
      userName: user.name,
      daysOfPractice: practicedDays.size, // all time; never resets
      thisWeek,
      todayIndex,
    };
  },
});

// Records the start of a practice session for the user signed in on this
// browser. Returns null (and records nothing) when nobody is signed in.
export const startPracticeSession = mutation({
  args: { clientId: v.string(), category: v.optional(v.string()) },
  returns: v.union(v.null(), v.id("practiceSessions")),
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query("sessions")
      .withIndex("by_client", (q) => q.eq("clientId", args.clientId))
      .unique();
    if (!session) return null;
    return await ctx.db.insert("practiceSessions", {
      userId: session.userId,
      category: args.category,
      startedAt: Date.now(),
    });
  },
});

// ---------- Sessions that move from piece to piece ----------

// The practice session if it belongs to this browser: a signed-in session must
// match the user signed in here; a guest session (no userId) must match this
// browser's clientId.
async function ownedSession(
  ctx: QueryCtx | MutationCtx,
  clientId: string,
  practiceSessionId: Id<"practiceSessions">,
): Promise<Doc<"practiceSessions"> | null> {
  const practice = await ctx.db.get(practiceSessionId);
  if (!practice) return null;
  if (practice.userId === undefined) return practice.clientId === clientId ? practice : null;
  const login = await ctx.db
    .query("sessions")
    .withIndex("by_client", (q) => q.eq("clientId", clientId))
    .unique();
  if (!login || practice.userId !== login.userId) return null;
  return practice;
}

// A random piece in the category that this session hasn't shown yet, or null.
async function pickUnseen(
  ctx: MutationCtx,
  practiceSessionId: Id<"practiceSessions">,
  category: string,
): Promise<string | null> {
  const shown = new Set<string>();
  const rows = ctx.db
    .query("sessionPieces")
    .withIndex("by_session", (q) => q.eq("practiceSessionId", practiceSessionId));
  for await (const row of rows) shown.add(row.pieceSlug);

  const unseen: string[] = [];
  const pieces = ctx.db
    .query("pieces")
    .withIndex("by_category", (q) => q.eq("category", category));
  for await (const piece of pieces) if (!shown.has(piece.slug)) unseen.push(piece.slug);
  if (unseen.length === 0) return null;
  return unseen[Math.floor(Math.random() * unseen.length)];
}

const pieceResult = v.union(
  v.object({ exhausted: v.literal(false), slug: v.string(), pieceId: v.id("pieces") }),
  v.object({ exhausted: v.literal(true) }),
);

async function pieceIdForSlug(ctx: MutationCtx, slug: string): Promise<Id<"pieces">> {
  const piece = await ctx.db
    .query("pieces")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .unique();
  // pickUnseen only returns slugs read from pieces, so the row exists.
  return piece!._id;
}

// Tapping a category card on /categories. Starts a 5-minute practice session
// in that category and picks its first piece. Signed in: the session belongs to
// the user. Guest: it belongs to this browser's clientId and has no userId, so
// it never counts toward anyone's days of practice.
export const startSession = mutation({
  args: { clientId: v.string(), category: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      practiceSessionId: v.id("practiceSessions"),
      endsAt: v.number(),
      first: pieceResult,
    }),
  ),
  handler: async (ctx, { clientId, category }) => {
    const login = await ctx.db
      .query("sessions")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .unique();
    const startedAt = Date.now();
    const practiceSessionId = await ctx.db.insert(
      "practiceSessions",
      login
        ? { userId: login.userId, category, startedAt }
        : { clientId, category, startedAt },
    );
    const slug = await pickUnseen(ctx, practiceSessionId, category);
    if (!slug) return { practiceSessionId, endsAt: startedAt + SESSION_MS, first: { exhausted: true as const } };
    await ctx.db.insert("sessionPieces", { practiceSessionId, pieceSlug: slug, shownAt: startedAt });
    return {
      practiceSessionId,
      endsAt: startedAt + SESSION_MS,
      first: { exhausted: false as const, slug, pieceId: await pieceIdForSlug(ctx, slug) },
    };
  },
});

// The session's timing, for the Timer on every piece. Null when the session
// isn't this person's. Read-only.
export const getSession = query({
  args: { clientId: v.string(), practiceSessionId: v.id("practiceSessions") },
  returns: v.union(
    v.null(),
    v.object({ startedAt: v.number(), endsAt: v.number(), category: v.optional(v.string()) }),
  ),
  handler: async (ctx, { clientId, practiceSessionId }) => {
    const practice = await ownedSession(ctx, clientId, practiceSessionId);
    if (!practice) return null;
    return {
      startedAt: practice.startedAt,
      endsAt: practice.startedAt + SESSION_MS,
      category: practice.category,
    };
  },
});

// The Next button. The current answer was already saved by Submit
// (POST /observation); this links it to the session, then picks a piece in the
// session's category that the session hasn't shown yet and records it as shown.
// Returns { exhausted: true } when every piece in the category has been shown,
// and null when the session or the response isn't this person's.
export const nextPiece = mutation({
  args: {
    clientId: v.string(),
    practiceSessionId: v.id("practiceSessions"),
    responseId: v.id("userResponses"),
  },
  returns: v.union(v.null(), pieceResult),
  handler: async (ctx, { clientId, practiceSessionId, responseId }) => {
    const practice = await ownedSession(ctx, clientId, practiceSessionId);
    if (!practice) return null;
    // Signed in: the answer must be this user's. Guest: the answer must have no
    // user either (guest answers are saved without one).
    const response = await ctx.db.get(responseId);
    if (!response || response.userId !== practice.userId) return null;

    // Link the answer to the piece this session showed.
    const rows = ctx.db
      .query("sessionPieces")
      .withIndex("by_session", (q) => q.eq("practiceSessionId", practiceSessionId));
    for await (const row of rows) {
      if (row.pieceSlug === response.pieceSlug && row.responseId === undefined) {
        await ctx.db.patch("sessionPieces", row._id, { responseId });
        break;
      }
    }

    if (!practice.category) return { exhausted: true as const };
    const slug = await pickUnseen(ctx, practiceSessionId, practice.category);
    if (!slug) return { exhausted: true as const };
    await ctx.db.insert("sessionPieces", { practiceSessionId, pieceSlug: slug, shownAt: Date.now() });
    return { exhausted: false as const, slug, pieceId: await pieceIdForSlug(ctx, slug) };
  },
});
