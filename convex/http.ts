import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { askGateway } from "./observations";

const http = httpRouter();

// Framer posts from the visitor's browser, so the browser asks
// first (OPTIONS) and needs these headers on every answer.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

http.route({
  path: "/contact",
  method: "OPTIONS",
  handler: httpAction(async () => {
    return new Response(null, { status: 204, headers: cors });
  }),
});

http.route({
  path: "/contact",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    // Framer's form sends form data; curl or code may send JSON.
    const type = request.headers.get("content-type") ?? "";
    let read: (field: string) => string;
    if (type.includes("application/json")) {
      const data = await request.json();
      read = (field) => String(data[field] ?? "").trim();
    } else {
      const form = await request.formData();
      read = (field) =>
        form.getAll(field)
          .map((value) => String(value).trim())
          .find((value) => value !== "") ?? "";
    }
    const name = read("name");
    const email = read("email");
    if (!name || !email) {
      return new Response("name and email are required", {
        status: 400,
        headers: cors,
      });
    }
    await ctx.runMutation(internal.submissions.contactFromWebhook, {
      name,
      email,
    });
    return new Response(null, { status: 200, headers: cors });
  }),
});

// ObservationInput posts here: save the observation, ask the AI, send back the reply.
http.route({
  path: "/observation",
  method: "OPTIONS",
  handler: httpAction(async () => {
    return new Response(null, { status: 204, headers: cors });
  }),
});

http.route({
  path: "/observation",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const json = (body: object, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...cors, "Content-Type": "application/json" },
      });

    let data: Record<string, unknown>;
    try {
      data = await request.json();
    } catch {
      return json({ saved: false, error: "Send JSON" }, 400);
    }
    const read = (field: string) => String(data[field] ?? "").trim();
    const text = read("text");
    const pieceSlug = read("pieceSlug");

    // Generous server-side limits; the component enforces the real 5–50 words.
    const words = text === "" ? 0 : text.split(/\s+/).length;
    if (!pieceSlug || words === 0 || words > 300 || text.length > 3000) {
      return json({ saved: false, error: "pieceSlug and 1–300 words of text are required" }, 400);
    }

    const { aiReplyId, terms } = await ctx.runMutation(
      internal.observations.saveResponse,
      { pieceSlug, text },
    );

    const result = await askGateway(
      {
        slug: pieceSlug,
        title: read("pieceTitle"),
        altText: read("altText"),
        imageUrl: read("imageUrl"),
      },
      text,
      terms,
    );

    await ctx.runMutation(internal.observations.finishReply, {
      aiReplyId,
      status: result.status,
      text: result.status === "replied" ? result.text : undefined,
      citedTermSlugs: result.status === "replied" ? result.citedTermSlugs : undefined,
    });

    return json({
      saved: true,
      status: result.status,
      reply: result.status === "replied" ? result.text : null,
    });
  }),
});

export default http;
