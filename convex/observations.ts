import {
  env,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { getServiceToken } from "convex/server";
import { v } from "convex/values";
import { REPLY_FIXTURES, mixedKey, nextDemoKey, type Confidence } from "./replyFixtures";

const confidenceValidator = v.union(v.literal("confident"), v.literal("less_certain"));

export const MODEL = "anthropic/claude-haiku-4.5";

const termValidator = v.object({
  slug: v.string(),
  term: v.string(),
  definition: v.string(),
  everydayPhrasing: v.string(),
});

export type Term = {
  slug: string;
  term: string;
  definition: string;
  everydayPhrasing: string;
};

// Saves the observation and a pending reply in one transaction, so the
// observation is stored even if the AI call fails afterwards.
export const saveResponse = internalMutation({
  args: { pieceSlug: v.string(), text: v.string(), clientId: v.optional(v.string()) },
  returns: v.object({
    userResponseId: v.id("userResponses"),
    aiReplyId: v.id("aiReplies"),
    terms: v.array(termValidator),
  }),
  handler: async (ctx, { pieceSlug, text, clientId }) => {
    // Who is signed in on the browser that sent this, if anyone.
    const session = clientId
      ? await ctx.db
          .query("sessions")
          .withIndex("by_client", (q) => q.eq("clientId", clientId))
          .unique()
      : null;
    const userResponseId = await ctx.db.insert("userResponses", {
      pieceSlug,
      text,
      userId: session?.userId,
    });
    const aiReplyId = await ctx.db.insert("aiReplies", {
      userResponseId,
      pieceSlug,
      status: "pending",
      model: MODEL,
    });

    // The Terms Shown for this Piece, so the AI can use them by name.
    const piece = await ctx.db
      .query("pieces")
      .withIndex("by_slug", (q) => q.eq("slug", pieceSlug))
      .unique();
    const terms: Term[] = [];
    for (const slug of piece?.termSlugs ?? []) {
      const term = await ctx.db
        .query("terms")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (term) {
        terms.push({
          slug: term.slug,
          term: term.term,
          definition: term.definition,
          everydayPhrasing: term.everydayPhrasing,
        });
      }
    }
    return { userResponseId, aiReplyId, terms };
  },
});

export const finishReply = internalMutation({
  args: {
    aiReplyId: v.id("aiReplies"),
    status: v.union(
      v.literal("replied"),
      v.literal("refused"),
      v.literal("error"),
    ),
    text: v.optional(v.string()),
    citedTermSlugs: v.optional(v.array(v.string())),
    confidence: v.optional(confidenceValidator),
  },
  returns: v.null(),
  handler: async (ctx, { aiReplyId, status, text, citedTermSlugs, confidence }) => {
    await ctx.db.patch("aiReplies", aiReplyId, { status, text, citedTermSlugs, confidence });
    return null;
  },
});

// Saves the part of the reply written so far, while the model is still writing.
// The status stays "pending" until finishReply, so anything that only looks at
// the status (the Archive, older screens) treats it as still waiting.
export const savePartialReply = internalMutation({
  args: {
    aiReplyId: v.id("aiReplies"),
    text: v.string(),
    citedTermSlugs: v.array(v.string()),
    confidence: confidenceValidator,
  },
  returns: v.null(),
  handler: async (ctx, { aiReplyId, text, citedTermSlugs, confidence }) => {
    const reply = await ctx.db.get("aiReplies", aiReplyId);
    if (!reply || reply.status !== "pending") return null;
    await ctx.db.patch("aiReplies", aiReplyId, { text, citedTermSlugs, confidence });
    return null;
  },
});

export type Piece = {
  slug: string;
  title: string;
  altText: string;
  imageUrl: string;
};

export type AiResult =
  | { status: "replied"; text: string; citedTermSlugs: string[]; confidence: Confidence }
  | { status: "refused" }
  | { status: "error" };

const REFUSED = "REFUSED";

// The model starts its reply with one of these on a line of its own; it is
// removed before the reply is saved. A reply without one counts as less certain.
const CONFIDENT_TAG = "CONFIDENT";
const LESS_CERTAIN_TAG = "LESS_CERTAIN";

// Asterisks are dropped too: the screen bolds the Terms itself, so any markdown
// the model adds would show as stray ** marks.
function splitConfidence(rawReply: string): { confidence: Confidence; text: string } {
  const raw = rawReply.replace(/\*+/g, "");
  const match = raw.match(/^\s*(CONFIDENT|LESS_CERTAIN)\s*[:\n]?\s*/);
  if (!match) return { confidence: "less_certain", text: raw.trim() };
  return {
    confidence: match[1] === CONFIDENT_TAG ? "confident" : "less_certain",
    text: raw.slice(match[0].length).trim(),
  };
}

// The model refused when REFUSED is the first word of its reply.
function isRefusal(text: string): boolean {
  return /^\s*REFUSED\b/.test(text);
}

// What can be shown of a reply that is still being written. Null while the
// opening tag is incomplete or the model may be refusing, so a tag never flashes.
function readPartial(raw: string): { confidence: Confidence; text: string } | null {
  const start = raw.trimStart();
  if ([CONFIDENT_TAG, LESS_CERTAIN_TAG, REFUSED].some((tag) => tag.startsWith(start))) return null;
  const partial = splitConfidence(raw);
  if (partial.text === "" || REFUSED.startsWith(partial.text)) return null;
  if (isRefusal(raw) || isRefusal(partial.text)) return null;
  return partial;
}

// A Term counts as cited when its name appears in the reply.
function termsCitedIn(text: string, terms: Term[]): string[] {
  const lower = text.toLowerCase();
  return terms.filter((t) => lower.includes(t.term.toLowerCase())).map((t) => t.slug);
}

export type PartialReply = { text: string; citedTermSlugs: string[]; confidence: Confidence };

// How often the part written so far is saved while a reply streams in.
const SAVE_PARTIAL_EVERY_MS = 150;

const SYSTEM_PROMPT = `You are Discern, a friendly guide who helps people practice noticing design in images.
The user has looked at one image and written what they notice. Reply to them directly.

How to reply:
- One paragraph of 2 to 4 short sentences, never more than 60 words, plain language.
- Plain text only: no markdown, asterisks, headings or lists.
- Start from something specific they noticed and say why it is a good observation.
- Add one or two design ideas that build on it. If a list of design terms for this image is given, use one or two of those terms by their exact name and explain each in everyday words, using the definition and the viewer phrasing given. Otherwise pick a general idea such as contrast, repetition, alignment or scale.
- End by inviting them to look again at one particular part of the image.
- Be encouraging. Never grade, scold or say they are wrong.

Start your reply with a line that says only ${CONFIDENT_TAG} or ${LESS_CERTAIN_TAG}:
- ${CONFIDENT_TAG} when the design idea is clearly visible in the image and clearly matches what they wrote.
- ${LESS_CERTAIN_TAG} when you are reading into the image, the detail is hard to see, or the match is a stretch. Then word the reply tentatively.

If what they wrote is not a sincere attempt to describe the image (off-topic, a request for something else, or harmful), reply with exactly ${REFUSED} and nothing else.`;

// Calls the Convex AI Gateway and reads the reply as it is written, handing the
// part so far to onPartial. Must run inside an action (an HTTP action counts).
export async function askGateway(
  piece: Piece,
  observation: string,
  terms: Term[],
  onPartial?: (partial: PartialReply) => Promise<void>,
): Promise<AiResult> {
  const termList = terms.length
    ? terms.map((t) => `- ${t.term}: ${t.definition} (a viewer might say: "${t.everydayPhrasing}")`).join("\n")
    : "(none for this image)";
  const pieceText =
    `Image title: ${piece.title || "Untitled"}\n` +
    `Image description: ${piece.altText || "(none)"}\n` +
    `Design terms shown in this image:\n${termList}\n\n` +
    `What the user noticed: ${observation}\n\n` +
    `Reply in 3 short sentences, 50 words at most in total. Use one design term, or two at most.`;

  const content: Array<
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string } }
  > = [{ type: "text", text: pieceText }];
  if (piece.imageUrl.startsWith("https://")) {
    content.push({ type: "image_url", image_url: { url: piece.imageUrl } });
  }

  // Give up after 25 seconds so the visitor isn't left waiting forever.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const token = await getServiceToken("ai-gateway");
    const response = await fetch(
      "https://ai-gateway.convex.dev/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 300,
          stream: true,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content },
          ],
        }),
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      console.error("AI gateway error", response.status, await response.text());
      return { status: "error" };
    }
    if (!response.body) return { status: "error" };

    // The reply arrives as "data: {...}" lines, each with the next few words.
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let raw = "";
    let finished = false;
    let lastSavedAt = 0;
    let lastSavedText = "";
    while (!finished) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() + "\n" : decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "") continue;
        if (payload === "[DONE]") {
          finished = true;
          break;
        }
        const chunk = JSON.parse(payload);
        if (chunk.error) {
          console.error("AI gateway stream error", payload.slice(0, 400));
          return { status: "error" };
        }
        raw += chunk.choices?.[0]?.delta?.content ?? "";
      }
      if (done) finished = true;

      if (onPartial && !finished && Date.now() - lastSavedAt >= SAVE_PARTIAL_EVERY_MS) {
        const partial = readPartial(raw);
        if (partial && partial.text !== lastSavedText) {
          await onPartial({ ...partial, citedTermSlugs: termsCitedIn(partial.text, terms) });
          lastSavedAt = Date.now();
          lastSavedText = partial.text;
        }
      }
    }

    if (raw.trim() === "") return { status: "error" };
    if (isRefusal(raw)) return { status: "refused" };
    const { confidence, text } = splitConfidence(raw);
    if (text === "") return { status: "error" };
    if (isRefusal(text)) return { status: "refused" };
    const citedTermSlugs = termsCitedIn(text, terms);
    return { status: "replied", text, citedTermSlugs, confidence };
  } catch (error) {
    console.error("AI gateway request failed", error);
    return { status: "error" };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Reply in the background ----------
// /observation saves the answer and returns at once; the AI reply is made
// here, scheduled right after the save, so the screen never waits on the model.

const replyStatusValidator = v.union(
  v.literal("pending"),
  v.literal("replied"),
  v.literal("refused"),
  v.literal("error"),
);

// Everything generateReply needs, read in one transaction.
export const replyContext = internalQuery({
  args: { aiReplyId: v.id("aiReplies") },
  returns: v.union(
    v.null(),
    v.object({
      text: v.string(),
      piece: v.object({
        slug: v.string(),
        title: v.string(),
        imageUrl: v.string(),
        sampleReply: v.optional(v.string()),
      }),
      terms: v.array(termValidator),
    }),
  ),
  handler: async (ctx, { aiReplyId }) => {
    const reply = await ctx.db.get(aiReplyId);
    if (!reply) return null;
    const response = await ctx.db.get(reply.userResponseId);
    if (!response) return null;
    const piece = await ctx.db
      .query("pieces")
      .withIndex("by_slug", (q) => q.eq("slug", reply.pieceSlug))
      .unique();
    const terms: Term[] = [];
    for (const slug of piece?.termSlugs ?? []) {
      const term = await ctx.db
        .query("terms")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (term) {
        terms.push({
          slug: term.slug,
          term: term.term,
          definition: term.definition,
          everydayPhrasing: term.everydayPhrasing,
        });
      }
    }
    return {
      text: response.text,
      piece: {
        slug: reply.pieceSlug,
        title: piece?.title ?? "",
        imageUrl: piece?.imageUrl ?? "",
        sampleReply: piece?.sampleReply,
      },
      terms,
    };
  },
});

// For REPLY_FIXTURE=demo: the most recently finished reply other than this one
// (pending replies are skipped), so the demo can give the next state in order.
export const lastFinishedReply = internalQuery({
  args: { excludeId: v.id("aiReplies") },
  returns: v.union(
    v.null(),
    v.object({ status: replyStatusValidator, confidence: v.optional(confidenceValidator) }),
  ),
  handler: async (ctx, { excludeId }) => {
    const recent = await ctx.db.query("aiReplies").order("desc").take(20);
    for (const reply of recent) {
      if (reply._id === excludeId || reply.status === "pending") continue;
      return { status: reply.status, confidence: reply.confidence };
    }
    return null;
  },
});

// Asks the AI and records the result. askGateway never throws: a failure or a
// 25-second timeout becomes status "error", so the reply never stays pending.
export const generateReply = internalAction({
  args: { aiReplyId: v.id("aiReplies"), altText: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { aiReplyId, altText }) => {
    const context: {
      text: string;
      piece: { slug: string; title: string; imageUrl: string; sampleReply?: string };
      terms: Term[];
    } | null = await ctx.runQuery(internal.observations.replyContext, { aiReplyId });
    if (!context) return null;
    // A saved reply from replyFixtures.ts when REPLY_FIXTURE names one;
    // otherwise the real AI service.
    let fixtureKey = env.REPLY_FIXTURE;
    if (fixtureKey === "demo") {
      const last: { status: string; confidence?: Confidence } | null = await ctx.runQuery(
        internal.observations.lastFinishedReply,
        { excludeId: aiReplyId },
      );
      fixtureKey = nextDemoKey(last);
    } else if (fixtureKey === "mixed") {
      fixtureKey = mixedKey(Math.random());
    }
    let fixture: AiResult | undefined = fixtureKey ? REPLY_FIXTURES[fixtureKey] : undefined;
    // A saved reply uses this piece's own [AI-Reply] from the CMS when there is
    // one, keeping the fixture's confidence. Bold Terms: the piece's Terms Shown
    // whose names appear in it (the same rule as askGateway).
    const sample = context.piece.sampleReply;
    if (fixture?.status === "replied" && sample) {
      fixture = {
        ...fixture,
        text: sample,
        citedTermSlugs: termsCitedIn(sample, context.terms),
      };
    }
    const result: AiResult =
      fixture ??
      (await askGateway(
        { ...context.piece, altText: altText ?? "" },
        context.text,
        context.terms,
        async (partial) => {
          await ctx.runMutation(internal.observations.savePartialReply, { aiReplyId, ...partial });
        },
      ));
    await ctx.runMutation(internal.observations.finishReply, {
      aiReplyId,
      status: result.status,
      text: result.status === "replied" ? result.text : undefined,
      citedTermSlugs: result.status === "replied" ? result.citedTermSlugs : undefined,
      confidence: result.status === "replied" ? result.confidence : undefined,
    });
    return null;
  },
});

// Re-tags the bold Terms on every saved reply, using each piece's current
// Terms Shown. Run from the CLI after setTermSlugs.
export const recomputeCitedTerms = internalMutation({
  args: {},
  returns: v.object({ updated: v.number() }),
  handler: async (ctx) => {
    let updated = 0;
    for await (const reply of ctx.db.query("aiReplies")) {
      if (reply.status !== "replied" || !reply.text) continue;
      const piece = await ctx.db
        .query("pieces")
        .withIndex("by_slug", (q) => q.eq("slug", reply.pieceSlug))
        .unique();
      if (!piece) continue;
      const lower = reply.text.toLowerCase();
      const cited: string[] = [];
      for (const slug of piece.termSlugs) {
        const term = await ctx.db
          .query("terms")
          .withIndex("by_slug", (q) => q.eq("slug", slug))
          .unique();
        if (term && lower.includes(term.term.toLowerCase())) cited.push(slug);
      }
      if (cited.join() === (reply.citedTermSlugs ?? []).join()) continue;
      await ctx.db.patch("aiReplies", reply._id, { citedTermSlugs: cited });
      updated++;
    }
    return { updated };
  },
});

// Rewrites one saved answer and its AI reply, for tidying the demo Archive.
// The reply becomes a finished reply ("replied"), marked Confident unless it
// already had a confidence. Run from the CLI, then run recomputeCitedTerms so
// the bold Terms match.
export const editSavedAnswer = internalMutation({
  args: { userResponseId: v.id("userResponses"), text: v.string(), replyText: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.patch("userResponses", args.userResponseId, { text: args.text.trim() });
    const reply = await ctx.db
      .query("aiReplies")
      .withIndex("by_userResponseId", (q) => q.eq("userResponseId", args.userResponseId))
      .unique();
    if (!reply) throw new Error("This answer has no AI reply.");
    await ctx.db.patch("aiReplies", reply._id, {
      text: args.replyText.trim(),
      status: "replied",
      confidence: reply.confidence ?? "confident",
    });
    return null;
  },
});

// The live state of the reply to one answer, for the session screen. While the
// status is "pending", text is the part of the reply written so far (if any).
export const replyStatus = query({
  args: { userResponseId: v.id("userResponses") },
  returns: v.union(
    v.null(),
    v.object({
      status: replyStatusValidator,
      text: v.optional(v.string()),
      confidence: v.optional(confidenceValidator),
      terms: v.array(v.string()), // names of the Terms cited in the reply, to show in bold
    }),
  ),
  handler: async (ctx, { userResponseId }) => {
    const reply = await ctx.db
      .query("aiReplies")
      .withIndex("by_userResponseId", (q) => q.eq("userResponseId", userResponseId))
      .first();
    if (!reply) return null;
    const terms: string[] = [];
    for (const slug of reply.citedTermSlugs ?? []) {
      const term = await ctx.db
        .query("terms")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (term) terms.push(term.term);
    }
    return { status: reply.status, text: reply.text, confidence: reply.confidence, terms };
  },
});

// Retry button: ask the AI again for an answer that is already saved.
// Does nothing once a reply (or a refusal) has arrived.
export const retryReply = mutation({
  args: { userResponseId: v.id("userResponses") },
  returns: v.null(),
  handler: async (ctx, { userResponseId }) => {
    const reply = await ctx.db
      .query("aiReplies")
      .withIndex("by_userResponseId", (q) => q.eq("userResponseId", userResponseId))
      .first();
    if (!reply || reply.status === "replied" || reply.status === "refused") return null;
    await ctx.db.patch("aiReplies", reply._id, {
      status: "pending",
      text: undefined,
      citedTermSlugs: undefined,
      confidence: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.observations.generateReply, { aiReplyId: reply._id });
    return null;
  },
});

// Checks whether this deployment can reach the Convex AI Gateway: sends one
// tiny request and reports the HTTP status. Saves nothing. Run from the CLI:
//   npx convex run observations:checkGateway
export const checkGateway = internalAction({
  args: {},
  returns: v.object({ ok: v.boolean(), status: v.number(), detail: v.string() }),
  handler: async () => {
    try {
      const token = await getServiceToken("ai-gateway");
      const response = await fetch("https://ai-gateway.convex.dev/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: MODEL, max_tokens: 5, messages: [{ role: "user", content: "Say ok." }] }),
      });
      const body = await response.text();
      return { ok: response.ok, status: response.status, detail: body.slice(0, 400) };
    } catch (error) {
      return { ok: false, status: 0, detail: String(error).slice(0, 400) };
    }
  },
});

// Asks the real AI about one piece and reports the reply, ignoring
// REPLY_FIXTURE. Saves nothing. Run from the CLI:
//   npx convex run observations:testReply '{"pieceSlug":"...","text":"..."}'
export const pieceForTest = internalQuery({
  args: { pieceSlug: v.string() },
  returns: v.union(
    v.null(),
    v.object({ title: v.string(), imageUrl: v.string(), terms: v.array(termValidator) }),
  ),
  handler: async (ctx, { pieceSlug }) => {
    const piece = await ctx.db
      .query("pieces")
      .withIndex("by_slug", (q) => q.eq("slug", pieceSlug))
      .unique();
    if (!piece) return null;
    const terms: Term[] = [];
    for (const slug of piece.termSlugs) {
      const term = await ctx.db
        .query("terms")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (term) {
        const { term: name, definition, everydayPhrasing } = term;
        terms.push({ slug, term: name, definition, everydayPhrasing });
      }
    }
    return { title: piece.title, imageUrl: piece.imageUrl ?? "", terms };
  },
});

export const testReply = internalAction({
  args: { pieceSlug: v.string(), text: v.string() },
  returns: v.object({
    status: replyStatusValidator,
    text: v.optional(v.string()),
    citedTermSlugs: v.optional(v.array(v.string())),
    confidence: v.optional(confidenceValidator),
    partials: v.array(v.string()), // what the screen would have shown, in order
    firstWordsMs: v.union(v.null(), v.number()),
    totalMs: v.number(),
  }),
  handler: async (ctx, { pieceSlug, text }) => {
    const piece: { title: string; imageUrl: string; terms: Term[] } | null = await ctx.runQuery(
      internal.observations.pieceForTest,
      { pieceSlug },
    );
    if (!piece) throw new Error("No piece with that slug.");
    const startedAt = Date.now();
    let firstWordsMs: number | null = null;
    const partials: string[] = [];
    const result = await askGateway(
      { slug: pieceSlug, title: piece.title, imageUrl: piece.imageUrl, altText: "" },
      text,
      piece.terms,
      async (partial) => {
        firstWordsMs ??= Date.now() - startedAt;
        partials.push(partial.text);
      },
    );
    return { ...result, partials, firstWordsMs, totalMs: Date.now() - startedAt };
  },
});
