# Discern

Discern helps people practice noticing design. A visitor picks a Category,
looks at one image (a **Piece**) at a time, writes what they notice, and gets a
short reply from an AI guide. The reply streams in as it is written and builds
on their observation using the design **Terms** that Piece shows.

Final project for DGMD E-1, Fall 2026, by Harlee Dickerson.

**Try it:** https://exquisite-food-105214--milestone-4-t1jux1d09.framer.app
(sign up with any name and email, or choose "Continue as guest")

## What is where

The site is designed and published in **Framer**. Its backend runs on
**Convex**. This repository holds the Convex code and copies of the code files
from the Framer project.

| Part | Where |
|---|---|
| Pages, components, styles and CMS | Framer project (not in this repository) |
| Framer code overrides and code components | `framer/` (copies; the live versions are in Framer) |
| Backend: database, AI call, endpoints | `convex/` |
| CMS copies first imported into the backend | `data/` |

## How an observation becomes a reply

1. On `/session/:slug`, the visitor writes 5 to 50 words.
   `withCaptureObservation` captures the text and counts the words.
2. **Submit** runs `withSubmitObservation`, which posts the text to
   `POST /observation` (`convex/http.ts`).
3. `saveResponse` stores the observation and a `pending` reply in one
   transaction, so the observation is kept even if the AI call fails. The
   endpoint answers right away.
4. `withConversation` switches the **Piece** component to its "AI Response"
   variant, shows what the visitor wrote, and subscribes to the live query
   `observations:replyStatus`.
5. In the background, `generateReply` calls the **Convex AI Gateway** (model
   `anthropic/claude-haiku-4.5`) with the image, its title and its Terms. Each
   Term is given as what people say (Everyday Phrasing), what they mean
   (Definition) and the Term itself, with sample responses and replies from the
   CMS to show the voice (`prompts.ts`). As the model writes, the text so far is saved about every 150 ms, and the live query
   sends each update to the browser.
6. `withStreamedReply` shows the reply as it arrives, with the Terms it names in
   bold. When it finishes, the Piece's title and the Helpful / Not quite buttons
   appear.

The AI is only ever called from Convex, so no API key reaches the browser.

| Reply state | When |
|---|---|
| Pending | Waiting for the first words |
| Confident | The design idea is clearly visible and matches the observation |
| Less certain | The AI is reading into the image; the reply is worded tentatively |
| Refused | The text was not a sincere attempt to describe the image |
| Error | The AI call failed or took longer than 25 seconds |

## Pages

| Path | Page |
|---|---|
| `/` | Home: days of practice and this week's circles |
| `/signup` | Sign up, or continue as guest |
| `/categories` | Choose a Category: Spaces, Objects or Graphics |
| `/session/:slug` | One Piece in a 5-minute practice session |
| `/complete` | Session complete |
| `/archive/category` | Archive: answered Pieces by Category |
| `/archive/date` | Archive by date |
| `/archive/terms` | Archive by design Principle |
| `/archive/piece` | One saved observation and its reply |

`/archive` forwards to `/archive/category`. `/session` is an earlier version of
the session screen.

## CMS collections

| Collection | Items | Holds |
|---|---|---|
| **Pieces** | 30 | Images with title, creator, credit, Category and Terms Shown |
| **Terms** | 40 | Design terms with a Principle, definition and everyday phrasing |
| **Prompts** | 11 | Questions such as "What do you notice first?" |

## Framer code (`framer/`)

| File | Does |
|---|---|
| `ConversationOverrides.tsx` | Captures the observation, sends it, and streams the reply |
| `SessionOverrides.tsx` | Starts a session, shares its timer across Pieces, runs Next / Finish |
| `PromptOverrides.tsx` | Picks the prompt for each turn in a session |
| `DiscernOverrides.tsx` | Signed-in name, title reveal after a reply, Helpful / Not quite |
| `SignUpFlow.tsx` | Simulated sign-up and "Continue as guest" |
| `HomeProgress.tsx` | Days of practice and the week circles on Home |
| `Timer.tsx` | Session countdown |
| `ArchiveDateOverrides.tsx` | Archive cards: which Pieces show, their order, dates and status |
| `ArchiveByTerm.tsx` | Archive sections grouped by Principle |
| `ArchivePieceOverrides.tsx` | The saved observation page |
| `ArchiveOverrides.tsx` | Archive empty state, and the `/archive` forward |
| `NavOverrides.tsx` | Keeps the Archive link underlined on every Archive page |
| `ObservationInputOverrides_1.tsx` | The earlier input, still used on `/session` |

These are copies made on December 15, 2026. They import from `framer`, so they
run inside Framer, not on their own. Code files that are no longer used in the
project are left out.

## Backend (`convex/`)

| File | Does |
|---|---|
| `schema.ts` | Every table, with a comment on each field |
| `http.ts` | `POST /observation`, and `POST /contact` for the sign-up form |
| `observations.ts` | Saves observations, calls the AI Gateway, streams and records replies |
| `prompts.ts` | The AI's instructions, and how examples are chosen for each Piece |
| `practice.ts` | Practice sessions, the next Piece, and days of practice |
| `archive.ts` | The Archive lists and the saved observation page |
| `feedback.ts` | Saves every Helpful / Not quite tap |
| `auth.ts` | Simulated sign-in |
| `pieces.ts` | Keeps Convex's copy of Pieces in step with the CMS |
| `submissions.ts` | Sign-up form entries |
| `replyFixtures.ts` | Saved sample replies, for testing each state without the AI |
| `seed.ts`, `archiveTestData.ts` | Test accounts and tools for tidying test data |

| Table | Holds |
|---|---|
| `userResponses` | What a visitor wrote about a Piece |
| `aiReplies` | The reply to each response: status, text, confidence and cited Terms |
| `feedback` | One row per Helpful / Not quite tap; earlier taps are kept |
| `practiceSessions` | Each practice session, and who started it |
| `sessionPieces` | Pieces a session has shown, so none repeats |
| `pieces`, `terms` | Copies of the Framer CMS collections |
| `users`, `sessions`, `userBrowsers` | Accounts and the browsers they are open on |
| `submissions` | Sign-up form entries |

## Known limits

- **Sign-in is simulated.** There are no passwords, so it is not secure and is
  only meant for this prototype.
- **Guests see sample progress.** Home shows a guest 2 days of practice, Monday
  and Tuesday. People who sign up see their own count.
- **The count on `/complete` is a placeholder.** It is not yet connected to the
  real days of practice.
- **The AI can misread an image.** Replies can describe a detail incorrectly,
  which is one reason for the Less certain state and the Not quite button.

## Running the backend

```
npm install
npx convex dev
```

The AI replies need a Convex plan that includes the AI Gateway. To check the
connection:

```
npx convex run observations:checkGateway
```

To use saved sample replies instead of the AI:

```
npx convex env set REPLY_FIXTURE mixed
```

Deployment details live in `.env.local`, which is not committed.

## Design system

1. Any repeated pattern becomes a component.
2. Layouts use existing components wherever possible, and components are built
   from smaller ones when they repeat something inside.
3. Styling that is reused (text, color, links) becomes a saved style.

| Color style | Value |
|---|---|
| Charcoal | `#2A2825` |
| Stone | `#6B6E75` |
| Light Gray | `#DDE2E6` |
| Pale Blue | `#F2F7FA` |
| White | `#FFFFFF` |
| Focus | `#7F8F9C` |
| Error | `#E0B0A2` |

Type is set in Inter. The main text styles are Display (40 / 44), Title
(24 / 30), Section Heading (20 / 26), Heading (18 / 26), Body (16 / 24),
Caption (13 / 18) and Label (12 / 16).
