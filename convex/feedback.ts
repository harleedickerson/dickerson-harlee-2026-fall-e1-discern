import { mutation } from "./_generated/server";
import { v } from "convex/values";

// Records one Helpful / Not quite tap on the AI reply to an answer.
// Every tap adds a new row; earlier taps are kept, so a changed tap keeps its
// history. Returns null (and records nothing) when the answer doesn't exist,
// has no finished reply, or belongs to a different signed-in person.
export const save = mutation({
  args: {
    clientId: v.string(),
    userResponseId: v.id("userResponses"),
    choice: v.union(v.literal("helpful"), v.literal("not_quite")),
  },
  returns: v.union(v.null(), v.id("feedback")),
  handler: async (ctx, { clientId, userResponseId, choice }) => {
    const response = await ctx.db.get(userResponseId);
    if (!response) return null;

    // Who is signed in on this browser, if anyone.
    const session = await ctx.db
      .query("sessions")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .unique();
    const userId = session?.userId;

    // A signed-in person's answer can only be rated by that person. Guest
    // answers are saved without a user, the same as guest feedback.
    if (response.userId !== undefined && response.userId !== userId) return null;

    const reply = await ctx.db
      .query("aiReplies")
      .withIndex("by_userResponseId", (q) => q.eq("userResponseId", userResponseId))
      .first();
    if (!reply || reply.status !== "replied") return null;

    return await ctx.db.insert("feedback", {
      aiReplyId: reply._id,
      userResponseId,
      choice,
      userId,
    });
  },
});
