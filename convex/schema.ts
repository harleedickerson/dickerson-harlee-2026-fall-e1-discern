   import { defineSchema, defineTable } from "convex/server";
   import { v } from "convex/values";

   export default defineSchema({
     submissions: defineTable({
       name: v.string(),
       email: v.string(),
     }),

     // One record per person practicing; everything they create points back to it.
     users: defineTable({
       name: v.string(), // entered at sign-up; how Discern addresses the user
       email: v.string(), // identifies the account; only one user per email
       timeZone: v.string(), // from the device at sign-up; days of practice use the user's own calendar
     }).index("by_email", ["email"]),

     // One sitting of practice in one Category.
     sessions: defineTable({
       userId: v.id("users"), // who is practicing
       category: v.union( // chosen on /categories; matches the CMS Category values
         v.literal("Spaces"),
         v.literal("Objects"),
         v.literal("Graphics"),
       ),
       endedAt: v.optional(v.number()), // set when the session ends; empty if the user left mid-session
       endReason: v.optional(v.union(v.literal("user"), v.literal("timer"))), // tapped End session, or five minutes ran out
     }).index("by_userId", ["userId"]),

     // What the user wrote about a Piece. userId and turnId come later, once
     // sign-in and sessions exist.
     userResponses: defineTable({
       pieceSlug: v.string(), // which Piece (CMS slug) the observation is about
       text: v.string(), // the observation itself
     }),

     // The AI's reply to one userResponse, kept so it can be revisited and traced.
     aiReplies: defineTable({
       userResponseId: v.id("userResponses"), // one reply per response
       pieceSlug: v.string(),
       status: v.union(
         v.literal("pending"), // waiting on the AI
         v.literal("replied"),
         v.literal("refused"), // observation was off-topic
         v.literal("error"), // the AI call failed
       ),
       text: v.optional(v.string()), // the reply; empty unless status is "replied"
       model: v.string(), // which model produced it
       citedTermSlugs: v.optional(v.array(v.string())), // Terms named in the reply
     }).index("by_userResponseId", ["userResponseId"]),

     // Copied from the Framer CMS "Terms" collection (re-import when the CMS changes).
     terms: defineTable({
       slug: v.string(),
       term: v.string(),
       principle: v.string(),
       definition: v.string(),
       everydayPhrasing: v.string(),
     }).index("by_slug", ["slug"]),

     // Copied from the Framer CMS "Pieces" collection: which Terms each Piece shows.
     pieces: defineTable({
       slug: v.string(),
       title: v.string(),
       termSlugs: v.array(v.string()),
     }).index("by_slug", ["slug"]),
   });
