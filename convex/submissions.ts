import { internalMutation, mutation } from "./_generated/server";
import { v } from "convex/values";

export const contactFromWebhook = internalMutation({
  args: { name: v.string(), email: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.insert("submissions", args);
    return null;
  },
});
// Public mutation — writes one submission
export const create = mutation({
  args: { name: v.string(), email: v.string(), body: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.insert("submissions", args);
    return null;
  },
});
import { query } from "./_generated/server";

export const list = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("submissions").collect();
  },
});
  