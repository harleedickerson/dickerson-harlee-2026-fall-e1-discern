import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { v } from "convex/values";

// Dev-only test accounts for the Archive page. Internal functions: they can
// only be run from the CLI or dashboard, never from the website.
//   npx convex run seed:seedArchiveTestUsers
//   npx convex run seed:clearArchiveTestUsers
// To view an account in Framer Preview, run in the browser console:
//   localStorage.setItem("discern.clientId", "test-archive-b"); location.reload()

const ACCOUNTS = [
  { clientId: "test-archive-a", name: "Archive A", email: "test-archive-a@example.com", plan: {} },
  { clientId: "test-archive-b", name: "Archive B", email: "test-archive-b@example.com", plan: { Emphasis: 1, Rhythm: 1 } },
  {
    clientId: "test-archive-c",
    name: "Archive C",
    email: "test-archive-c@example.com",
    plan: { Emphasis: 3, Rhythm: 3, Balance: 3 },
  },
] as const;

// Removes everything the seed created for one test email.
async function clearAccount(ctx: MutationCtx, email: string, clientId: string) {
  const user = await ctx.db
    .query("users")
    .withIndex("by_email", (q) => q.eq("email", email))
    .unique();
  if (user) {
    const responses = ctx.db.query("userResponses").withIndex("by_user", (q) => q.eq("userId", user._id));
    for await (const response of responses) {
      const replies = ctx.db
        .query("aiReplies")
        .withIndex("by_userResponseId", (q) => q.eq("userResponseId", response._id));
      for await (const reply of replies) await ctx.db.delete("aiReplies", reply._id);
      await ctx.db.delete("userResponses", response._id);
    }
    await ctx.db.delete("users", user._id);
  }
  const session = await ctx.db
    .query("sessions")
    .withIndex("by_client", (q) => q.eq("clientId", clientId))
    .unique();
  if (session) await ctx.db.delete("sessions", session._id);
}

export const clearArchiveTestUsers = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    for (const account of ACCOUNTS) await clearAccount(ctx, account.email, account.clientId);
    return null;
  },
});

// Creates (or recreates) test users A, B and C, signed in on the browser IDs
// above, with answered pieces whose AI replies cite one term of each planned
// Principle. Each piece used really lists that term in its Terms Shown.
export const seedArchiveTestUsers = internalMutation({
  args: {},
  returns: v.array(v.object({ clientId: v.string(), responses: v.number() })),
  handler: async (ctx) => {
    // term slug -> Principle, and the pieces that show each term.
    const principleOf = new Map<string, string>();
    for await (const term of ctx.db.query("terms")) principleOf.set(term.slug, term.principle);
    const pieces: { slug: string; termSlugs: string[] }[] = [];
    for await (const piece of ctx.db.query("pieces")) pieces.push({ slug: piece.slug, termSlugs: piece.termSlugs });

    // For a Principle, pieces that show one of its terms, with that term.
    const candidates = (principle: string) =>
      pieces.flatMap((p) => {
        const term = p.termSlugs.find((slug) => principleOf.get(slug) === principle);
        return term ? [{ slug: p.slug, term }] : [];
      });

    const result: { clientId: string; responses: number }[] = [];
    for (const account of ACCOUNTS) {
      await clearAccount(ctx, account.email, account.clientId);
      const userId: Id<"users"> = await ctx.db.insert("users", { name: account.name, email: account.email });
      await ctx.db.insert("sessions", { clientId: account.clientId, userId });

      let responses = 0;
      for (const [principle, count] of Object.entries(account.plan)) {
        for (const pick of candidates(principle).slice(0, count)) {
          const userResponseId = await ctx.db.insert("userResponses", {
            pieceSlug: pick.slug,
            text: `Seeded answer for ${principle}.`,
            userId,
          });
          await ctx.db.insert("aiReplies", {
            userResponseId,
            pieceSlug: pick.slug,
            status: "replied",
            text: `Seeded reply citing ${pick.term}.`,
            model: "seed",
            citedTermSlugs: [pick.term],
          });
          responses++;
        }
      }
      result.push({ clientId: account.clientId, responses });
    }
    return result;
  },
});
