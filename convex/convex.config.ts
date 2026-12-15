import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    // Key of a saved reply in replyFixtures.ts (confident, less_certain, error,
    // refused). When set, new answers get that saved reply instead of the AI.
    REPLY_FIXTURE: v.optional(v.string()),
  },
});

export default app;
