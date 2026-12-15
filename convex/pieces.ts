import { internalMutation, mutation } from "./_generated/server";
import { v } from "convex/values";

// Copies each piece's [AI-Reply] from the Framer CMS into pieces.sampleReply,
// matched by slug. Saved replies (REPLY_FIXTURE) use it as the reply text.
// Run from the CLI after the CMS changes. An empty text clears the field.
export const setSampleReplies = internalMutation({
  args: { items: v.array(v.object({ slug: v.string(), sampleReply: v.string() })) },
  returns: v.object({ updated: v.number(), missing: v.array(v.string()) }),
  handler: async (ctx, { items }) => {
    let updated = 0;
    const missing: string[] = [];
    for (const { slug, sampleReply } of items) {
      const piece = await ctx.db
        .query("pieces")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (!piece) {
        missing.push(slug);
        continue;
      }
      await ctx.db.patch("pieces", piece._id, { sampleReply: sampleReply.trim() || undefined });
      updated++;
    }
    return { updated, missing };
  },
});

// Copies each piece's [User-Response] from the Framer CMS into
// pieces.sampleResponse, matched by slug. With sampleReply it makes an example
// for the AI (prompts.ts). Run from the CLI after the CMS changes.
export const setSampleResponses = internalMutation({
  args: { items: v.array(v.object({ slug: v.string(), sampleResponse: v.string() })) },
  returns: v.object({ updated: v.number(), missing: v.array(v.string()) }),
  handler: async (ctx, { items }) => {
    let updated = 0;
    const missing: string[] = [];
    for (const { slug, sampleResponse } of items) {
      const piece = await ctx.db
        .query("pieces")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (!piece) {
        missing.push(slug);
        continue;
      }
      await ctx.db.patch("pieces", piece._id, { sampleResponse: sampleResponse.trim() || undefined });
      updated++;
    }
    return { updated, missing };
  },
});

// Copies each piece's Terms Shown from the Framer CMS into pieces.termSlugs,
// matched by slug. Bold Terms in a reply come from these. Run from the CLI
// after the CMS changes.
export const setTermSlugs = internalMutation({
  args: { items: v.array(v.object({ slug: v.string(), termSlugs: v.array(v.string()) })) },
  returns: v.object({ updated: v.number(), missing: v.array(v.string()) }),
  handler: async (ctx, { items }) => {
    let updated = 0;
    const missing: string[] = [];
    for (const { slug, termSlugs } of items) {
      const piece = await ctx.db
        .query("pieces")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (!piece) {
        missing.push(slug);
        continue;
      }
      await ctx.db.patch("pieces", piece._id, { termSlugs });
      updated++;
    }
    return { updated, missing };
  },
});

// Brings Convex's copy of a Piece in line with the Framer CMS after the CMS item
// changed (new slug, title, photo, creator, category or Terms). Matched by the
// old slug; run from the CLI. moveAnswers: also point saved answers at the new
// slug. Use it only when the photo is the same, so the answer still describes it.
export const updateFromCms = internalMutation({
  args: {
    oldSlug: v.string(),
    slug: v.string(),
    title: v.string(),
    termSlugs: v.array(v.string()),
    imageUrl: v.string(),
    creator: v.string(),
    category: v.string(),
    moveAnswers: v.boolean(),
  },
  returns: v.object({ updated: v.boolean(), answersMoved: v.number() }),
  handler: async (ctx, { oldSlug, moveAnswers, ...next }) => {
    const piece = await ctx.db
      .query("pieces")
      .withIndex("by_slug", (q) => q.eq("slug", oldSlug))
      .unique();
    if (!piece) return { updated: false, answersMoved: 0 };
    await ctx.db.patch("pieces", piece._id, next);

    let answersMoved = 0;
    if (moveAnswers && next.slug !== oldSlug) {
      for await (const answer of ctx.db.query("userResponses")) {
        if (answer.pieceSlug !== oldSlug) continue;
        await ctx.db.patch("userResponses", answer._id, { pieceSlug: next.slug });
        answersMoved++;
      }
      for await (const reply of ctx.db.query("aiReplies")) {
        if (reply.pieceSlug === oldSlug) await ctx.db.patch("aiReplies", reply._id, { pieceSlug: next.slug });
      }
      for await (const shown of ctx.db.query("sessionPieces")) {
        if (shown.pieceSlug === oldSlug) await ctx.db.patch("sessionPieces", shown._id, { pieceSlug: next.slug });
      }
    }
    return { updated: true, answersMoved };
  },
});

// Picks a random piece in a category for the person signed in on this
// browser, preferring pieces they have not answered yet. When they have
// answered every piece in the category, any piece in it can come up again.
// Returns the piece's slug (for /session/<slug>), or null when the category
// has no pieces. A mutation, not a query, because it uses Math.random and
// should give a fresh pick on every tap. It writes nothing.
export const pickPiece = mutation({
  args: { clientId: v.string(), category: v.string() },
  returns: v.union(v.null(), v.string()),
  handler: async (ctx, { clientId, category }) => {
    const inCategory: string[] = [];
    const pieces = ctx.db
      .query("pieces")
      .withIndex("by_category", (q) => q.eq("category", category));
    for await (const piece of pieces) inCategory.push(piece.slug);
    if (inCategory.length === 0) return null;

    // Slugs this person has already answered (nobody signed in: none).
    const answered = new Set<string>();
    const session = await ctx.db
      .query("sessions")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .unique();
    if (session) {
      const responses = ctx.db
        .query("userResponses")
        .withIndex("by_user", (q) => q.eq("userId", session.userId));
      for await (const response of responses) answered.add(response.pieceSlug);
    }

    const fresh = inCategory.filter((slug) => !answered.has(slug));
    const pool = fresh.length > 0 ? fresh : inCategory;
    return pool[Math.floor(Math.random() * pool.length)];
  },
});

// Renames a piece's slug everywhere Convex stores it (pieces, answers, AI
// replies, session history), to match a slug changed in the Framer CMS.
// Run from the CLI right after the CMS change is published.
export const renamePieceSlug = internalMutation({
  args: { from: v.string(), to: v.string() },
  returns: v.object({ pieces: v.number(), answers: v.number(), replies: v.number(), sessionPieces: v.number() }),
  handler: async (ctx, { from, to }) => {
    const taken = await ctx.db.query("pieces").withIndex("by_slug", (q) => q.eq("slug", to)).unique();
    if (taken) throw new Error(`A piece already uses the slug ${to}.`);
    let pieces = 0, answers = 0, replies = 0, sessionPieces = 0;
    for await (const piece of ctx.db.query("pieces").withIndex("by_slug", (q) => q.eq("slug", from))) {
      await ctx.db.patch("pieces", piece._id, { slug: to });
      pieces++;
    }
    // These tables have no slug index; they are small, so a full scan is fine
    // for this one-off rename.
    for await (const row of ctx.db.query("userResponses")) {
      if (row.pieceSlug === from) { await ctx.db.patch("userResponses", row._id, { pieceSlug: to }); answers++; }
    }
    for await (const row of ctx.db.query("aiReplies")) {
      if (row.pieceSlug === from) { await ctx.db.patch("aiReplies", row._id, { pieceSlug: to }); replies++; }
    }
    for await (const row of ctx.db.query("sessionPieces")) {
      if (row.pieceSlug === from) { await ctx.db.patch("sessionPieces", row._id, { pieceSlug: to }); sessionPieces++; }
    }
    return { pieces, answers, replies, sessionPieces };
  },
});
