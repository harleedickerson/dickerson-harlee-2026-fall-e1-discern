# Discern

Discern helps people practice noticing design. A visitor picks a Category,
looks at one image (a **Piece**) at a time, writes what they notice, and gets a
short reply from an AI guide that builds on their observation using the design
**Terms** that Piece shows.

The site is built in **Framer**; this repository is its **Convex** backend.

| Part | Where |
|---|---|
| Website, CMS, design system | Framer project [Harlee D.](https://framer.com/projects/Harlee-D--FBKz9KuSdRLSqGEbwYsq-8G2Rp) |
| Backend (HTTP endpoints, database, AI call) | `convex/` |
| CMS copies used by the backend | `data/` |

## Site map (Framer)

| Path | Page |
|---|---|
| `/` | Home |
| `/signup` | Sign-up |
| `/categories` | Choose a Category: Spaces, Objects or Graphics |
| `/session` | A practice session |
| `/session/:slug` | One Piece (CMS detail page for **Pieces**) |
| `/complete` | Session complete |
| `/archive` | Archive |

## CMS collections (Framer)

| Collection | Items | Fields |
|---|---|---|
| **Pieces** | 30 | Title, Image, Alt Text, Category, Terms Shown (→ Terms), Creator, Credit, Source, plus placeholder User-Response and AI-Reply fields |
| **Terms** | 40 | Term, Principle, Definition, Everyday Phrasing |
| **Prompts** | 11 | Prompt, Principle |

Pieces and Terms are copied into Convex — see [Keeping the CMS copies current](#keeping-the-cms-copies-current).

## Backend (Convex)

Read `convex/_generated/ai/guidelines.md` before changing Convex code (see
`CLAUDE.md`).

### HTTP endpoints — `convex/http.ts`

Framer calls these from the visitor's browser, so each has an `OPTIONS`
handler and CORS headers.

| Endpoint | Accepts | Does |
|---|---|---|
| `POST /contact` | form data or JSON with `name`, `email` | Saves a row in `submissions`. 400 if either is missing. |
| `POST /observation` | JSON with `pieceSlug`, `text`, and optionally `pieceTitle`, `altText`, `imageUrl` | Saves the observation, asks the AI, returns `{ saved, status, reply }`. |

`/observation` allows 1–300 words server-side; the real 5–50 word limit is
meant to be enforced by the posting component, `ObservationInput`. That
component isn't in the Framer project's code files yet.

### The observation flow — `convex/observations.ts`

1. `saveResponse` stores the `userResponses` row and a `pending` `aiReplies`
   row in one transaction, so the observation survives even if the AI call
   fails. It also looks up the Piece's Terms Shown.
2. `askGateway` calls the Convex AI Gateway (model `anthropic/claude-haiku-4.5`,
   25-second timeout) with the Piece's title, alt text, image and Terms.
3. `finishReply` records the outcome: `replied` (with the Terms the reply
   named), `refused` (the observation wasn't a sincere attempt), or `error`.

### Tables — `convex/schema.ts`

| Table | Holds | Status |
|---|---|---|
| `submissions` | Contact form entries | In use |
| `userResponses` | What a visitor wrote about a Piece | In use |
| `aiReplies` | The AI reply to each response, its status and cited Terms | In use |
| `terms` | Copy of the CMS Terms collection | In use |
| `pieces` | Copy of the CMS Pieces collection (slug, title, Terms Shown) | In use |
| `users` | One row per person: name, email, time zone | Defined, not yet written to |
| `sessions` | One practice sitting in a Category, how it ended | Defined, not yet written to |

`userResponses` will gain `userId` and session links once sign-in and
sessions are wired up.

### Running it

```
npm install
npx convex dev
```

Deployment details live in `.env.local`, which is not committed.

### Keeping the CMS copies current

`data/terms.jsonl` and `data/pieces.jsonl` don't update on their own. After
editing Terms or Pieces in Framer, re-export them and run the import commands
in [`data/README.md`](data/README.md).

## Design system (Framer)

### Rules

1. Any repeated pattern becomes a component.
2. Layouts use existing components wherever possible, and components are built
   from smaller components when they repeat something inside.
3. Styling that is reused — text, color, links — becomes a saved style rather
   than being set on individual layers.

### MW.S palette

Sampled pixel-exactly from a monochrome studio-site reference. Shown on the
**MW.S Palette** design page in Framer.

| Color style | Value | Use |
|---|---|---|
| `MW.S/Paper` | `#F7F7F7` | Page background |
| `MW.S/Ink` | `#000000` | Text, rules, display type |
| `MW.S/Stone` | `#9B9C96` | Secondary text, labels, links |

No dark-mode values yet. The older `light blue` (`#BBDDFF`) color style is
separate from this palette.

### Text styles

| Style | Setting | Color |
|---|---|---|
| `Body` | Inter 400, 16px, 1.6 line height, −0.02em | `#666` |
| `MW.S/Card Title` | Inter 600, 20px, −0.6px | MW.S/Ink |
| `MW.S/Caption` | Inter 400, 14px, −0.28px | MW.S/Stone |

### Components

Canvas components in the project: Nav link, Nav Bar, Nav Bar Home Archive,
News Card, Loader, ImageCard, Image Detail (candidate), Image Index Card
(candidate), and Swatch Card.

**Swatch Card** shows one color: a 280px swatch over its name and details.
Settings: **Name**, **Details** (both text) and **Swatch** (color — pick a
color style so the card follows it).

## Working with the Framer project from Claude Code

The Framer CLI (`npx @framer/agent@latest`) connects to the project. Its
edits land on an auto-created branch; rename it in Framer and merge from there.
