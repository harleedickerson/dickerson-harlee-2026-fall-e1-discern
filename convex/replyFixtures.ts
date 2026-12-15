// Saved AI replies for testing every reply state without the AI service.
//
// Display words and stored values (one place):
//   Confident     -> confidence "confident"
//   Less certain  -> confidence "less_certain"
//
// To use one, set the Convex environment variable REPLY_FIXTURE to its key
// (confident, less_certain, error or refused). Every new answer then gets that
// saved reply instead of calling the model. Remove the variable to go back to
// the real AI service.
//   npx convex env set REPLY_FIXTURE less_certain
//   npx convex env remove REPLY_FIXTURE
//
// REPLY_FIXTURE=demo walks through all four for a demo: each new answer gets the
// next one in DEMO_ORDER after the most recently finished reply, then loops.
//
// REPLY_FIXTURE=mixed picks one at random for each new answer, weighted like a
// real service: mostly Confident, some Less certain, an occasional Refused or
// Error (MIXED_WEIGHTS).
//
// citedTermSlugs are slugs from the terms table; the Archive piece page shows
// those Terms in bold. Error and refused replies have no text and no
// confidence, because there is no reading to be sure or unsure of.

export type Confidence = "confident" | "less_certain";

export type ReplyFixture =
  | { status: "replied"; text: string; citedTermSlugs: string[]; confidence: Confidence }
  | { status: "refused" }
  | { status: "error" };

export const REPLY_FIXTURES: Record<string, ReplyFixture> = {
  confident: {
    status: "replied",
    text:
      "You noticed the brightest spot first, and that is the Focal point at work: the eye lands there and keeps coming back. The shapes around it use Repetition, which steadies the scene. Look again at what sits just outside that bright spot.",
    citedTermSlugs: ["focal-point", "repetition"],
    confidence: "confident",
  },
  less_certain: {
    status: "replied",
    text:
      "Your eye may be following the edges toward the back of the image, which could be Leading lines. It is hard to tell from here whether they really meet at one point. Look again and trace where those edges end.",
    citedTermSlugs: ["leading-lines"],
    confidence: "less_certain",
  },
  error: { status: "error" },
  refused: { status: "refused" },
};

// Demo order: a good reply, the honest unsure one, then the two failure states.
export const DEMO_ORDER = ["confident", "less_certain", "refused", "error"] as const;

// Which fixture a finished reply was, from its status and confidence.
export function fixtureKeyOf(reply: {
  status: string;
  confidence?: Confidence;
}): (typeof DEMO_ORDER)[number] | null {
  if (reply.status === "refused") return "refused";
  if (reply.status === "error") return "error";
  if (reply.status === "replied") return reply.confidence ?? null;
  return null;
}

// The next demo fixture after the last finished reply (the first one if unknown).
export function nextDemoKey(last: { status: string; confidence?: Confidence } | null): string {
  const key = last ? fixtureKeyOf(last) : null;
  if (!key) return DEMO_ORDER[0];
  return DEMO_ORDER[(DEMO_ORDER.indexOf(key) + 1) % DEMO_ORDER.length];
}

// Chances for REPLY_FIXTURE=mixed. They add up to 1.
export const MIXED_WEIGHTS: ReadonlyArray<readonly [string, number]> = [
  ["confident", 0.5],
  ["less_certain", 0.4],
  ["refused", 0.05],
  ["error", 0.05],
];

// A fixture key picked by MIXED_WEIGHTS. roll is a number from 0 up to 1
// (Math.random()).
export function mixedKey(roll: number): string {
  let total = 0;
  for (const [key, weight] of MIXED_WEIGHTS) {
    total += weight;
    if (roll < total) return key;
  }
  return MIXED_WEIGHTS[0][0];
}
