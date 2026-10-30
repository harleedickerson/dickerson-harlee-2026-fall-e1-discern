import { internalMutation } from "./_generated/server";
import { getServiceToken } from "convex/server";
import { v } from "convex/values";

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
  args: { pieceSlug: v.string(), text: v.string() },
  returns: v.object({
    userResponseId: v.id("userResponses"),
    aiReplyId: v.id("aiReplies"),
    terms: v.array(termValidator),
  }),
  handler: async (ctx, { pieceSlug, text }) => {
    const userResponseId = await ctx.db.insert("userResponses", {
      pieceSlug,
      text,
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
  },
  returns: v.null(),
  handler: async (ctx, { aiReplyId, status, text, citedTermSlugs }) => {
    await ctx.db.patch("aiReplies", aiReplyId, { status, text, citedTermSlugs });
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
  | { status: "replied"; text: string; citedTermSlugs: string[] }
  | { status: "refused" }
  | { status: "error" };

const REFUSED = "REFUSED";

const SYSTEM_PROMPT = `You are Discern, a friendly guide who helps people practice noticing design in images.
The user has looked at one image and written what they notice. Reply to them directly.

How to reply:
- 2 to 4 short sentences, under 70 words, plain language.
- Start from something specific they noticed and say why it is a good observation.
- Add one or two design ideas that build on it. If a list of design terms for this image is given, use one or two of those terms by their exact name and explain each in everyday words, using the definition and the viewer phrasing given. Otherwise pick a general idea such as contrast, repetition, alignment or scale.
- End by inviting them to look again at one particular part of the image.
- Be encouraging. Never grade, scold or say they are wrong.

If what they wrote is not a sincere attempt to describe the image (off-topic, a request for something else, or harmful), reply with exactly ${REFUSED} and nothing else.`;

// Calls the Convex AI Gateway. Must run inside an action (an HTTP action counts).
export async function askGateway(
  piece: Piece,
  observation: string,
  terms: Term[],
): Promise<AiResult> {
  const termList = terms.length
    ? terms.map((t) => `- ${t.term}: ${t.definition} (a viewer might say: "${t.everydayPhrasing}")`).join("\n")
    : "(none for this image)";
  const pieceText =
    `Image title: ${piece.title || "Untitled"}\n` +
    `Image description: ${piece.altText || "(none)"}\n` +
    `Design terms shown in this image:\n${termList}\n\n` +
    `What the user noticed: ${observation}`;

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
    const data = await response.json();
    const text = String(data.choices?.[0]?.message?.content ?? "").trim();
    if (text === "") return { status: "error" };
    if (text === REFUSED) return { status: "refused" };
    // A Term counts as cited when its name appears in the reply.
    const lower = text.toLowerCase();
    const citedTermSlugs = terms
      .filter((t) => lower.includes(t.term.toLowerCase()))
      .map((t) => t.slug);
    return { status: "replied", text, citedTermSlugs };
  } catch (error) {
    console.error("AI gateway request failed", error);
    return { status: "error" };
  } finally {
    clearTimeout(timer);
  }
}
