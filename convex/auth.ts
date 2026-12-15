import { internalMutation, query, mutation } from "./_generated/server";
import { ConvexError, v } from "convex/values";

// Mock authentication only: sign-in is simulated and not secure.
// There are no passwords; a browser is "signed in" while its clientId
// has a row in sessions.

// something@something.something, with no spaces
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const userResult = v.object({
  _id: v.id("users"),
  _creationTime: v.number(),
  name: v.string(),
  email: v.string(),
});

// Who is logged in on this browser?
export const currentUser = query({
  args: { clientId: v.string() },
  returns: v.union(userResult, v.null()),
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query("sessions")
      .withIndex("by_client", (q) => q.eq("clientId", args.clientId))
      .unique();
    if (!session) return null;
    return await ctx.db.get(session.userId);
  },
});

// Shown when someone types an email that already has an account on a browser
// that has never signed in to it.
export const KNOWN_EMAIL_MESSAGE =
  "This email already has an account. Sign-in in this prototype is simulated, so you can only reopen it on a browser you've used before.";

// Mock sign-in: create an account for a new email, or reopen an existing one
// only on a browser that has signed in to it before (userBrowsers). An account
// with no recorded browsers yet (made before this rule) is claimed by the first
// browser that signs in to it. Then bind the account to this browser.
export const signIn = mutation({
  args: { name: v.string(), email: v.string(), clientId: v.string() },
  returns: v.object({
    userId: v.id("users"),
    name: v.string(),
    email: v.string(),
  }),
  handler: async (ctx, args) => {
    const name = args.name.trim();
    const email = args.email.trim().toLowerCase();
    if (name === "") {
      throw new ConvexError("Please enter your name.");
    }
    if (!EMAIL_PATTERN.test(email)) {
      throw new ConvexError("Please enter a valid email address.");
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();

    if (user) {
      const knownHere = await ctx.db
        .query("userBrowsers")
        .withIndex("by_user_and_client", (q) => q.eq("userId", user._id).eq("clientId", args.clientId))
        .unique();
      if (!knownHere) {
        const anyBrowser = await ctx.db
          .query("userBrowsers")
          .withIndex("by_user_and_client", (q) => q.eq("userId", user._id))
          .first();
        if (anyBrowser) throw new ConvexError(KNOWN_EMAIL_MESSAGE);
      }
    }

    const userId = user ? user._id : await ctx.db.insert("users", { name, email });

    // Remember this browser for this account.
    const recorded = await ctx.db
      .query("userBrowsers")
      .withIndex("by_user_and_client", (q) => q.eq("userId", userId).eq("clientId", args.clientId))
      .unique();
    if (!recorded) await ctx.db.insert("userBrowsers", { userId, clientId: args.clientId });

    const existing = await ctx.db
      .query("sessions")
      .withIndex("by_client", (q) => q.eq("clientId", args.clientId))
      .unique();
    if (existing) {
      await ctx.db.patch("sessions", existing._id, { userId });
    } else {
      await ctx.db.insert("sessions", { clientId: args.clientId, userId });
    }

    // An existing user keeps the name they first signed up with.
    return { userId, name: user ? user.name : name, email };
  },
});

// One-time setup for the browser rule: records every browser that is signed in
// right now, so current users keep access to their accounts. Run from the CLI.
export const recordSignedInBrowsers = internalMutation({
  args: {},
  returns: v.object({ recorded: v.number() }),
  handler: async (ctx) => {
    let recorded = 0;
    for await (const session of ctx.db.query("sessions")) {
      const existing = await ctx.db
        .query("userBrowsers")
        .withIndex("by_user_and_client", (q) => q.eq("userId", session.userId).eq("clientId", session.clientId))
        .unique();
      if (existing) continue;
      await ctx.db.insert("userBrowsers", { userId: session.userId, clientId: session.clientId });
      recorded++;
    }
    return { recorded };
  },
});

// Sign out: remove this browser's session.
export const signOut = mutation({
  args: { clientId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query("sessions")
      .withIndex("by_client", (q) => q.eq("clientId", args.clientId))
      .unique();
    if (session) await ctx.db.delete("sessions", session._id);
    return null;
  },
});
