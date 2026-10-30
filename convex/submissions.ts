import { internalMutation } from "./_generated/server";
import { v } from "convex/values";

export const contactFromWebhook = internalMutation({
  args: { name: v.string(), email: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.insert("submissions", args);
    return null;
  },
});
