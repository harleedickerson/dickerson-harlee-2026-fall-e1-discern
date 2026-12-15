   import { defineSchema, defineTable } from "convex/server";
   import { v } from "convex/values";

   export default defineSchema({
     submissions: defineTable({
       name: v.string(),
       email: v.string(),
       body: v.optional(v.string()), // message text; contact-form rows from /contact have none
     }),

     // What the user wrote about a Piece. userId and turnId come later, once
     // sign-in and sessions exist.
     userResponses: defineTable({
       pieceSlug: v.string(), // which Piece (CMS slug) the observation is about
       text: v.string(), // the observation itself
       userId: v.optional(v.id("users")), // who wrote it; empty for responses saved before sign-in existed
     }).index("by_user", ["userId"]),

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
       text: v.optional(v.string()), // the reply; while "pending", the part written so far
       model: v.string(), // which model produced it
       citedTermSlugs: v.optional(v.array(v.string())), // Terms named in the reply
       // How sure the reply is: shown as "Confident" or "Less certain". Only set
       // when status is "replied"; empty on replies saved before it existed.
       confidence: v.optional(v.union(v.literal("confident"), v.literal("less_certain"))),
     }).index("by_userResponseId", ["userResponseId"]),

     // Helpful / Not quite taps on an AI reply. One row per tap and never
     // overwritten, so a changed tap keeps its history; the latest row is the
     // current choice. The tap time is _creationTime.
     feedback: defineTable({
       aiReplyId: v.id("aiReplies"), // the reply that was rated
       userResponseId: v.id("userResponses"), // the answer that reply belongs to
       choice: v.union(v.literal("helpful"), v.literal("not_quite")),
       userId: v.optional(v.id("users")), // who tapped; empty for a guest
     }).index("by_aiReplyId", ["aiReplyId"]),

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
       imageUrl: v.optional(v.string()), // copied from the CMS Image field, for Archive cards
       creator: v.optional(v.string()), // copied from the CMS Creator field
       category: v.optional(v.string()), // copied from the CMS Category field: Spaces, Objects or Graphics
       sampleReply: v.optional(v.string()), // copied from the CMS [AI-Reply] field; used by saved replies (REPLY_FIXTURE) and as guidance for the AI (prompts.ts)
       sampleResponse: v.optional(v.string()), // copied from the CMS [User-Response] field; paired with sampleReply as an example for the AI
     })
       .index("by_slug", ["slug"])
       .index("by_category", ["category"]),

     // One sitting of practice, recorded when /session opens. Days of practice
     // on Home are counted from startedAt (America/Los_Angeles calendar days).
     practiceSessions: defineTable({
       userId: v.optional(v.id("users")), // who practiced; empty for a guest session
       clientId: v.optional(v.string()), // the guest's browser ID (sessions.clientId); set only when userId is empty
       category: v.optional(v.string()), // from /session?category=…, when present
       startedAt: v.number(), // ms since epoch, set by the server
       endedAt: v.optional(v.number()), // set when the session ends; empty if they left mid-session
     }).index("by_user_started", ["userId", "startedAt"]),

     // Which pieces a practice session has shown, in order, so Next never repeats
     // one within the session. responseId is filled in once that piece is answered.
     sessionPieces: defineTable({
       practiceSessionId: v.id("practiceSessions"),
       pieceSlug: v.string(),
       shownAt: v.number(), // ms since epoch, set by the server
       responseId: v.optional(v.id("userResponses")),
     }).index("by_session", ["practiceSessionId"]),

     // Step 7 from Framer.
     users: defineTable({
  name: v.string(),
  email: v.string(),
}).index("by_email", ["email"]),

sessions: defineTable({
  clientId: v.string(),
  userId: v.id("users"),
}).index("by_client", ["clientId"]),

// Browsers that have signed in to each account. Sign-in is simulated (no
// passwords), so an existing account can only be reopened on one of these.
userBrowsers: defineTable({
  userId: v.id("users"),
  clientId: v.string(), // the browser ID (sessions.clientId)
}).index("by_user_and_client", ["userId", "clientId"]),

   });
