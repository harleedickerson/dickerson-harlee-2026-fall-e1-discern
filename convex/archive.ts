import { internalMutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";

// The 8 Principles, in the order the CMS Terms "Principle" field lists them.
// Archive sections are Principles (each Term belongs to one). Used to order
// sections that have the same number of pieces.
export const PRINCIPLES = [
  "Rhythm",
  "Emphasis",
  "Balance",
  "Contrast",
  "Hierarchy",
  "Scale",
  "Space",
  "Unity",
] as const;

const cardValidator = v.object({
  slug: v.string(),
  title: v.string(),
  creator: v.optional(v.string()),
  imageUrl: v.optional(v.string()),
  answeredAt: v.number(), // _creationTime of the chosen response (see chooseResponsesByPiece)
  response: v.optional(v.string()), // the chosen response's text
  responseId: v.id("userResponses"), // the chosen response; the card links to /archive/piece?id=<this>
});

type Card = {
  slug: string;
  title: string;
  creator?: string;
  imageUrl?: string;
  answeredAt: number;
  response?: string;
  responseId: Id<"userResponses">;
};

type ResponseWithReply = { response: Doc<"userResponses">; reply: Doc<"aiReplies"> | null };

// Response selection rule, shared by byPrinciple and getPieceDetail so the
// card and the detail page always show the same response. For each piece:
//   1. the most recent response whose AI reply has status "replied";
//   2. if none has been replied to, the most recent response overall.
// Also returns every replied response per piece (used to find Principles).
// Reads only this user's responses, through the by_user index.
export async function chooseResponsesByPiece(
  ctx: QueryCtx,
  userId: Id<"users">,
): Promise<Map<string, { chosen: ResponseWithReply; replied: ResponseWithReply[] }>> {
  const perPiece = new Map<
    string,
    { latest: ResponseWithReply; latestReplied: ResponseWithReply | null; replied: ResponseWithReply[] }
  >();
  const responses = ctx.db
    .query("userResponses")
    .withIndex("by_user", (q) => q.eq("userId", userId));
  for await (const response of responses) {
    const reply = await ctx.db
      .query("aiReplies")
      .withIndex("by_userResponseId", (q) => q.eq("userResponseId", response._id))
      .first();
    const item: ResponseWithReply = { response, reply };
    const entry = perPiece.get(response.pieceSlug);
    if (!entry) {
      perPiece.set(response.pieceSlug, {
        latest: item,
        latestReplied: reply?.status === "replied" ? item : null,
        replied: reply?.status === "replied" ? [item] : [],
      });
      continue;
    }
    if (response._creationTime > entry.latest.response._creationTime) entry.latest = item;
    if (reply?.status === "replied") {
      entry.replied.push(item);
      if (!entry.latestReplied || response._creationTime > entry.latestReplied.response._creationTime) {
        entry.latestReplied = item;
      }
    }
  }
  const result = new Map<string, { chosen: ResponseWithReply; replied: ResponseWithReply[] }>();
  for (const [slug, entry] of perPiece) {
    result.set(slug, { chosen: entry.latestReplied ?? entry.latest, replied: entry.replied });
  }
  return result;
}

// A readable title for a piece no longer in the collection: "harbor-lines" -> "Harbor Lines".
function titleFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter((word) => word !== "")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

async function userIdForClient(ctx: QueryCtx, clientId: string): Promise<Id<"users"> | null> {
  const session = await ctx.db
    .query("sessions")
    .withIndex("by_client", (q) => q.eq("clientId", clientId))
    .unique();
  return session ? session.userId : null;
}

// Curated sample Archive: the demo account's answers appear, read-only, in
// every Archive alongside the person's own answers, so each classmate sees the
// curated set plus only what they wrote. The Archive test accounts are left
// out so their states stay testable.
const CURATED_EMAIL = "demo@example.com";
const NO_SAMPLE_EMAILS = new Set([
  "archive-test@example.com",
  "archive-empty@example.com",
  "test-archive-a@example.com",
  "test-archive-b@example.com",
  "test-archive-c@example.com",
]);

type ArchiveOwners = { viewerId: Id<"users"> | null; curatedId: Id<"users"> | null };

// Whose answers this browser's Archive shows: the signed-in person (if any)
// and the curated account (unless the person is a test account).
async function archiveOwners(ctx: QueryCtx, clientId: string): Promise<ArchiveOwners> {
  const viewerId = await userIdForClient(ctx, clientId);
  if (viewerId) {
    const viewer = await ctx.db.get(viewerId);
    if (viewer && NO_SAMPLE_EMAILS.has(viewer.email)) return { viewerId, curatedId: null };
  }
  const curated = await ctx.db
    .query("users")
    .withIndex("by_email", (q) => q.eq("email", CURATED_EMAIL))
    .unique();
  return { viewerId, curatedId: curated && curated._id !== viewerId ? curated._id : null };
}

// The person's own chosen responses, plus the curated ones for pieces they
// haven't answered (their own answer to a piece always wins).
async function chooseArchiveResponses(ctx: QueryCtx, owners: ArchiveOwners) {
  const result = owners.viewerId
    ? await chooseResponsesByPiece(ctx, owners.viewerId)
    : new Map<string, { chosen: ResponseWithReply; replied: ResponseWithReply[] }>();
  if (owners.curatedId) {
    for (const [slug, entry] of await chooseResponsesByPiece(ctx, owners.curatedId)) {
      if (!result.has(slug)) result.set(slug, entry);
    }
  }
  return result;
}

// The signed-in person's answered pieces plus the curated samples, grouped by Principle. Read-only.
// A piece goes under each Principle of the terms the AI cited in its reply to
// that answer. A guest sees only the curated samples. Returns null only when
// there is nothing to show (no curated account and nobody signed in).
export const byPrinciple = query({
  // category: only pieces in this CMS Category (Spaces, Objects or Graphics); all when empty.
  // onePerPiece: list each piece once, under its main Principle (the one with
  // the most cited Terms; a tie goes to the Principle the reply names first).
  args: { clientId: v.string(), category: v.optional(v.string()), onePerPiece: v.optional(v.boolean()) },
  returns: v.union(
    v.null(),
    v.object({
      sections: v.array(
        v.object({ principle: v.string(), count: v.number(), pieces: v.array(cardValidator) }),
      ),
    }),
  ),
  handler: async (ctx, args) => {
    const owners = await archiveOwners(ctx, args.clientId);
    if (!owners.viewerId && !owners.curatedId) return null;

    // Small caches so each term and piece is read once.
    const termInfo = new Map<string, { principle: string; name: string } | null>();
    const pieceCache = new Map<string, Doc<"pieces"> | null>();

    // principle -> piece slugs under it
    const grouped = new Map<string, Set<string>>();
    const byPiece = await chooseArchiveResponses(ctx, owners);

    for (const [pieceSlug, { replied }] of byPiece) {
      if (args.category) {
        if (!pieceCache.has(pieceSlug)) {
          const piece = await ctx.db
            .query("pieces")
            .withIndex("by_slug", (q) => q.eq("slug", pieceSlug))
            .unique();
          pieceCache.set(pieceSlug, piece);
        }
        if (pieceCache.get(pieceSlug)?.category !== args.category) continue;
      }
      // The Principles of the terms cited in any replied answer to this piece
      // (each counted once). Pieces with no replied answer have none.
      // Per Principle: how many Terms were cited, and where the reply first names one.
      const principles = new Map<string, { terms: number; firstAt: number }>();
      for (const { reply } of replied) {
        const text = (reply?.text ?? "").toLowerCase();
        for (const slug of reply?.citedTermSlugs ?? []) {
          if (!termInfo.has(slug)) {
            const term = await ctx.db
              .query("terms")
              .withIndex("by_slug", (q) => q.eq("slug", slug))
              .unique();
            termInfo.set(slug, term ? { principle: term.principle, name: term.term } : null);
          }
          const info = termInfo.get(slug);
          if (!info) continue;
          const at = text.indexOf(info.name.toLowerCase());
          const entry = principles.get(info.principle) ?? { terms: 0, firstAt: Infinity };
          entry.terms++;
          if (at !== -1 && at < entry.firstAt) entry.firstAt = at;
          principles.set(info.principle, entry);
        }
      }
      let placeUnder = [...principles.keys()];
      if (args.onePerPiece && placeUnder.length > 1) {
        const ranked = [...principles.entries()].sort(
          (a, b) => b[1].terms - a[1].terms || a[1].firstAt - b[1].firstAt,
        );
        placeUnder = [ranked[0][0]];
      }
      for (const principle of placeUnder) {
        const pieces = grouped.get(principle) ?? new Set<string>();
        pieces.add(pieceSlug);
        grouped.set(principle, pieces);
      }
    }

    // Turn each group into cards with title, creator and image. Date, text and
    // link all come from the chosen response.
    const sections: { principle: string; count: number; pieces: Card[] }[] = [];
    for (const [principle, pieces] of grouped) {
      const cards: Card[] = [];
      for (const slug of pieces) {
        const chosen = byPiece.get(slug)!.chosen.response;
        if (!pieceCache.has(slug)) {
          const piece = await ctx.db
            .query("pieces")
            .withIndex("by_slug", (q) => q.eq("slug", slug))
            .unique();
          pieceCache.set(slug, piece);
        }
        const piece = pieceCache.get(slug);
        cards.push({
          slug,
          title: piece?.title ?? titleFromSlug(slug),
          creator: piece?.creator,
          imageUrl: piece?.imageUrl,
          answeredAt: chosen._creationTime,
          response: chosen.text,
          responseId: chosen._id,
        });
      }
      cards.sort((a, b) => b.answeredAt - a.answeredAt); // most recent answer first
      sections.push({ principle, count: cards.length, pieces: cards });
    }

    // Most pieces first; ties keep the Principle order above.
    const order = (p: string) => {
      const i = (PRINCIPLES as readonly string[]).indexOf(p);
      return i === -1 ? PRINCIPLES.length : i;
    };
    sections.sort((a, b) => b.count - a.count || order(a.principle) - order(b.principle));

    return { sections };
  },
});

const replyStateValidator = v.union(
  v.literal("replied"),
  v.literal("pending"),
  v.literal("refused"),
  v.literal("error"),
);

const confidenceValidator = v.union(v.literal("confident"), v.literal("less_certain"));

// Every piece the signed-in person has answered, whatever happened to its AI
// reply ("nothing is lost"), newest answer first. One card per piece, using the
// same chosen response as getPieceDetail (see chooseResponsesByPiece).
// removed: the piece is no longer in the collection (no row in pieces).
// Returns null when nobody is signed in on this browser. Read-only.
export const list = query({
  args: { clientId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      pieces: v.array(
        v.object({
          slug: v.string(),
          title: v.string(),
          creator: v.optional(v.string()),
          category: v.optional(v.string()),
          imageUrl: v.optional(v.string()),
          answeredAt: v.number(),
          response: v.string(),
          responseId: v.id("userResponses"),
          status: replyStateValidator,
          confidence: v.optional(confidenceValidator),
          removed: v.boolean(),
        }),
      ),
    }),
  ),
  handler: async (ctx, args) => {
    const owners = await archiveOwners(ctx, args.clientId);
    if (!owners.viewerId && !owners.curatedId) return null;

    const pieces = [];
    for (const [slug, { chosen }] of await chooseArchiveResponses(ctx, owners)) {
      const piece = await ctx.db
        .query("pieces")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      const { response, reply } = chosen;
      pieces.push({
        slug,
        title: piece?.title ?? titleFromSlug(slug),
        creator: piece?.creator,
        category: piece?.category,
        imageUrl: piece?.imageUrl,
        answeredAt: response._creationTime,
        response: response.text,
        responseId: response._id,
        // A missing reply should not happen (it is saved with the answer); treat it as an error.
        status: reply ? reply.status : ("error" as const),
        confidence: reply?.status === "replied" ? reply.confidence : undefined,
        removed: piece === null,
      });
    }
    pieces.sort((a, b) => b.answeredAt - a.answeredAt);
    return { pieces };
  },
});

// One piece of the signed-in person's archive, for /archive/piece?id=<responseId>.
// Returns null when nobody is signed in, the response doesn't exist, or it
// belongs to someone else. Shows the chosen response for that piece (see
// chooseResponsesByPiece), so an older response ID opens the same detail
// the Archive card shows. Read-only.
export const getPieceDetail = query({
  args: { clientId: v.string(), responseId: v.id("userResponses") },
  returns: v.union(
    v.null(),
    v.object({
      responseId: v.id("userResponses"),
      pieceSlug: v.string(),
      title: v.string(),
      creator: v.optional(v.string()),
      category: v.optional(v.string()),
      imageUrl: v.optional(v.string()),
      answeredAt: v.number(), // the chosen response's _creationTime
      observation: v.string(), // what the person wrote
      status: replyStateValidator,
      replyText: v.optional(v.string()), // only when status is "replied"
      // "confident" or "less_certain"; only when status is "replied" and it was recorded
      confidence: v.optional(v.union(v.literal("confident"), v.literal("less_certain"))),
      terms: v.array(v.string()), // names of the Terms cited in the reply, to show in bold
      feedback: v.union(v.literal("helpful"), v.literal("notQuite"), v.literal("none")),
      removed: v.boolean(), // the piece is no longer in the collection
    }),
  ),
  handler: async (ctx, args) => {
    const owners = await archiveOwners(ctx, args.clientId);
    if (!owners.viewerId && !owners.curatedId) return null;

    // Ownership: the requested response must be this person's or a curated sample.
    const requested = await ctx.db.get(args.responseId);
    if (!requested || !requested.userId) return null;
    if (requested.userId !== owners.viewerId && requested.userId !== owners.curatedId) return null;

    const chosen = (await chooseArchiveResponses(ctx, owners)).get(requested.pieceSlug)?.chosen;
    if (!chosen) return null;
    const { response, reply } = chosen;

    const piece = await ctx.db
      .query("pieces")
      .withIndex("by_slug", (q) => q.eq("slug", response.pieceSlug))
      .unique();

    const terms: string[] = [];
    if (reply?.status === "replied") {
      for (const slug of reply.citedTermSlugs ?? []) {
        const term = await ctx.db
          .query("terms")
          .withIndex("by_slug", (q) => q.eq("slug", slug))
          .unique();
        if (term) terms.push(term.term);
      }
    }

    // The latest Helpful / Not quite tap on this reply (every tap is kept; the
    // most recent one is the current choice).
    const lastTap = reply
      ? await ctx.db
          .query("feedback")
          .withIndex("by_aiReplyId", (q) => q.eq("aiReplyId", reply._id))
          .order("desc")
          .first()
      : null;

    return {
      responseId: response._id,
      pieceSlug: response.pieceSlug,
      title: piece?.title ?? titleFromSlug(response.pieceSlug),
      creator: piece?.creator,
      category: piece?.category,
      imageUrl: piece?.imageUrl,
      answeredAt: response._creationTime,
      observation: response.text,
      // saveResponse writes the reply row in the same transaction, so a missing
      // reply should not happen; treat it as an error rather than guess.
      status: reply ? reply.status : "error",
      replyText: reply?.status === "replied" ? reply.text : undefined,
      confidence: reply?.status === "replied" ? reply.confidence : undefined,
      terms,
      feedback: !lastTap ? ("none" as const) : lastTap.choice === "helpful" ? ("helpful" as const) : ("notQuite" as const),
      removed: piece === null,
    };
  },
});

// Copies Image URL, Creator and Category from the Framer CMS Pieces into Convex's copy
// of Pieces, matched by slug. Run from the CLI after the CMS changes.
export const setPieceDetails = internalMutation({
  args: {
    items: v.array(
      v.object({
        slug: v.string(),
        imageUrl: v.optional(v.string()),
        creator: v.optional(v.string()),
        category: v.optional(v.string()),
      }),
    ),
  },
  returns: v.object({ updated: v.number(), missing: v.array(v.string()) }),
  handler: async (ctx, { items }) => {
    let updated = 0;
    const missing: string[] = [];
    for (const item of items) {
      const piece = await ctx.db
        .query("pieces")
        .withIndex("by_slug", (q) => q.eq("slug", item.slug))
        .unique();
      if (!piece) {
        missing.push(item.slug);
        continue;
      }
      await ctx.db.patch("pieces", piece._id, {
        imageUrl: item.imageUrl,
        creator: item.creator,
        category: item.category,
      });
      updated++;
    }
    return { updated, missing };
  },
});
