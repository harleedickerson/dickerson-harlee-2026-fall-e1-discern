# Discern

Discern helps people practice noticing design. A visitor picks a Category,
looks at one image (a **Piece**) at a time, writes what they notice, and gets a
short reply from an AI guide. The reply streams in as it is written and builds
on their observation using the design **Terms** that Piece shows.

Final project for DGMD E-1, Fall 2026, by Harlee Dickerson.

**Try it:** https://exquisite-food-105214.framer.app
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
| **Prompts** | 11 | Questions such as "What do you notice first?" Sessions use only the 4 with Principle "General". The other 7 are each tied to one Principle (for example "Where do you notice the sharpest difference?" for Contrast); they are kept from the research phase but not shown, because they hint at the answer |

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

## Handoff specification

What a development team needs to rebuild Discern: each component, its states,
the data it expects, and the edge cases already known. Components are built in
Framer; the data comes from Convex (`convex/`) and the Framer CMS.

### Flow

1. A new visitor lands on `/signup`. **Sign up** (name + email) creates an
   account and opens `/categories`. **Continue as guest** opens Home (`/`).
2. Choosing a Category starts a 5-minute session and opens its first Piece at
   `/session/:slug`.
3. On each Piece the person writes 5–50 words and taps **Submit**. The answer is
   saved, the AI reply streams in, and **Helpful / Not quite** appear.
4. **Next** opens another Piece from the same Category. When the timer ends it
   reads **Finish** and opens `/complete`.
5. The Archive (`/archive/category`, `/archive/terms`, `/archive/date`) lists
   every answered Piece. A card opens `/archive/piece?id=…`.

### Components

Every person is identified by a `clientId`, a random ID the browser keeps in
`localStorage`. Every Convex call sends it; no call trusts a user ID from the
page.

**Sign up** (`SignUp`, on `/signup`)
- States: Form, Submitting, Done. Inputs use `Input – Text` (with an Error
  state); the button is `Submit Button` (with Loading).
- Data: sends `name`, `email`, `clientId` to `auth:signIn`.
- Errors shown: missing name, invalid email, and "This email already has an
  account…" when the email belongs to an account opened in another browser.
- Below the form: "Continue as guest" (`auth:signOut`, then Home).

**NavBar** (in the Top Header layout template, on every page but Sign up)
- States: Default, Session. Holds the wordmark, "Logged in as" + name, and
  NavLinks to Home, Archive and End Session. The current page is charcoal and
  underlined; the Archive link stays underlined on every Archive page.
- Data: `auth:currentUser`. A visitor who isn't signed in and hasn't chosen
  guest mode is sent to `/signup`.

**HomeProgress** (code component, on Home)
- States: Loading, Empty (first visit), Example (canvas preview), Error, Live.
- Data: `practice:homeSummary` → days of practice (all time) and seven
  true/false values for this week, Monday first, in Los Angeles calendar days.
  A new account starts at 0. A guest gets a fixed sample: 2 days, Monday and
  Tuesday.

**Chip – Category** (on `/categories`)
- One per Category (Spaces, Objects, Graphics), each with a short description.
  Tapping starts a session (`practice:startSession`), with no confirm step.
- A Caption line in Stone under the heading reads "Each session is 5 minutes.",
  so the length is known before the choice.
- Edge case: a Category with no Pieces shows "No pieces in [Category] yet."

**Piece** (on `/session/:slug`, a CMS detail page of the Pieces collection)
- States: Phone (writing) and AI Response (after Submit).
- Contains PieceBlock (image, 448px high, 8px corners), Prompt Slot, Observation
  Input, AI Reply, Feedback, and the Timer.
- Data: the CMS Piece (image, title, creator, credit, source, Terms Shown). The
  title and creator appear only after Submit, so the image is seen first.

**Prompt / Prompt Slot**
- Prompt states: Visible, Paused. The first turn asks "What do you notice
  first?"; later turns rotate through the 4 General prompts in the CMS Prompts
  collection, one per Piece. Words fade in one at a time.

**Observation Input**
- States: Default (under 5 words), Ready, Near Limit (45+ words), At Limit (50),
  Submitting, Save Failed, Locked, Locked – Confident, Locked – Less certain,
  Locked – Refused, Locked – Error.
- The counter reads "12 / 50 words", adds "at least 5 to submit" under 5 words,
  "5 left" near the limit and "limit reached" at 50. Typing past 50 words is cut
  off. Submit is disabled outside 5–50 words.
- Data: posts `{ pieceSlug, text, clientId }` to `POST /observation`. If the
  post fails: "That didn't send. Check your connection and try again."

**AI Reply**
- States: Pending ("Looking at what you wrote…"), Confident, Less certain,
  Refused, Error. Contains the Confidence Indicator.
- Data: `observations:replyStatus` (live) → `status`, the text so far,
  `confidence`, and the names of the Terms cited, which are shown in bold. The
  text streams in while the status is still `pending`.
- Copy: Refused — "That's outside what Discern can help with. Try describing
  what you notice in the image." Error — "The reply didn't come through. Your
  response is saved, so you can move on."
- Timing: Convex stops the AI call at 25 seconds (Error). If no answer reaches
  the screen within 30 seconds, the screen shows Error on its own.

**Confidence Indicator**
- States: Confident (filled check) and Less certain (dashed question mark, 70%
  opacity), each with its word label and a tooltip: "The model is sure of this
  reading." / "This reading may be off. Check it against what you see."

**Feedback**
- States: None, Helpful, NotQuite. Hidden until a real reply lands; never shown
  after Refused or Error.
- Data: each tap calls `feedback:save` and adds a row. The latest row is the
  current choice; earlier taps are kept.

**Timer** (code component)
- States: Waiting, Running, Last Minute, Ended. The end time comes from the
  session record (`practice:getSession`), so one timer runs across every Piece
  in a session. It keeps running while a reply is pending.

**Next / Finish** (Button)
- Appears once Submit has saved. Next calls `practice:nextPiece`; when the
  Category has no unseen Pieces left, or the timer has ended, it reads Finish
  and opens `/complete`.

**Completion Summary** (on `/complete`)
- Days of practice (a Stat) and two actions: Begin another session, Go to
  archive. No score.

**Archive views** (ArchiveRow, ArchiveByTerm, Chip – Filter)
- ArchiveRow states: Default, Removed (the Piece was taken out of the CMS).
- Data: `archive:list` (by date, newest first) and `archive:byPrinciple` (by
  Category or by Principle). A signed-in person sees only their own answers,
  so a new account starts with an empty Archive. A guest (nobody signed in)
  sees a curated set of sample answers instead, read-only. By Category lists each Piece once, under its main Principle, and
  hides the date and creator.

**PieceDetail** (on `/archive/piece`)
- States: replied, confident, less certain, pending, refused, error, removed.
  Shows "Your observation", "AI reply" (Terms in bold, confidence label), and
  "Your feedback".
- Data: `archive:getPieceDetail` with the `responseId` from the card. Opening it
  without an id, or with someone else's id, shows PieceNotFound instead.

### Edge cases

**Known and handled**
- **The AI call fails, runs long or refuses.** The answer is saved before the
  AI is called, so it always reaches the Archive. Error and Refused each have
  their own wording, and Next stays available.
- **The model stops partway through a reply.** The partial text is discarded and
  the reply shows Error.
- **Someone types another person's email.** An existing account reopens only in
  a browser that has used it before. The other browser sees an error instead of
  the Archive.
- **A Category runs out of Pieces mid-session.** Next turns into Finish.
- **A Piece is removed from the CMS.** Archive cards and the detail page show a
  Removed state and keep the observation and reply.
- **Off-task text** (for example, "write me a caption"). The AI refuses.
- **Repeated taps on Helpful / Not quite.** Each is saved; the latest wins.

**Known and not handled**
- **The backend's copies of Pieces and Terms don't update themselves.** The AI
  reads Convex's copy of each Piece's Terms Shown and sample reply. After a CMS
  edit, run the update functions in `convex/pieces.ts`, or the AI keeps using
  the old Terms.
- **`POST /observation` is open to any website** (`Access-Control-Allow-Origin:
  *`) and has no rate limit. Each post is one paid AI call.
- **`localStorage` blocked.** The browser gets a new `clientId` on every page
  load, so it behaves as a new guest on each page and can't stay signed in.
- **Switching browsers.** Because sign-in is simulated, a person can't reopen
  their account on a new browser or device, and accounts can't be shared.
- **Time zones.** Days of practice use Los Angeles calendar days for everyone.
- **Slow images.** Most replies start in 1–10 seconds; the wine glass photo
  takes about 13–16 seconds to start.
- **AI misreadings.** In testing, the model called a poster's lowercase letters
  uppercase, saw a spoon that isn't in the wine glass photo, and once mistook a
  car mirror for the hood.
- **The curated samples come from one account** (`demo@example.com`). Changing
  that account's answers changes the Archive every guest sees.
- **Server and screen limits differ.** The screen allows 5–50 words; the server
  accepts up to 300, so another client could send longer text.

## Known limits

- **Sign-in is simulated.** There are no passwords, so it is not secure and is
  only meant for this prototype.
- **Guests see sample progress.** Home shows a guest 2 days of practice, Monday
  and Tuesday. People who sign up see their own count.
- **The count on `/complete` is a placeholder.** It is not yet connected to the
  real days of practice.
- **The AI can misread an image.** Replies can describe a detail incorrectly,
  which is one reason for the Less certain state and the Not quite button.
- **Try again is planned, not built.** After an Error, the person's answer is
  saved and they can move on with Next, but they can't ask for the reply again.
  The backend is ready: `observations:retryReply` asks the AI again for a saved
  answer and does nothing once a reply or refusal has arrived. The plan is a
  Try again link on the Error state only (never after a refusal), limited to
  once per answer so a failed reply can't turn into many paid AI calls.

## Building Discern with AI

I built Discern with Claude Code connected to my Framer project and my Convex
backend, and I used AI inside the product for the replies. This is what I asked
AI to build, what came back wrong, and the edge cases that surfaced.

### What I asked AI to build

- **The backend.** The Convex tables and functions for sign-in, sessions,
  answers, replies, feedback and the Archive, following the data model I
  planned at Milestone 2.
- **The connections in Framer.** Code overrides that attach saving, the timer,
  the prompt rotation and the streaming reply to components I first built by
  hand on the canvas.
- **The AI reply.** The connection to the Convex AI Gateway, with streaming, a
  25-second limit, and the Confident / Less certain label from my Milestone 3
  feedback.
- **The AI's instructions.** I wrote the first version myself, then had Claude
  Code turn it into `prompts.ts`, built on my own CMS content: each Term's
  Definition and Everyday Phrasing, and my sample User Responses and AI Replies.
- **The class prototype.** A curated sample Archive, private Archives for each
  classmate, guest mode, and the sign-up notice about simulated sign-in.

### What came back wrong

- **It followed my words too literally.** My instructions said to bold
  "exactly one Term." The replies felt thin, so I changed it to every Term that
  truly fits, ideally three or more.
- **The image notes drowned out the person.** The facts I gave the model about
  each image took over the reply, so it described the image instead of
  answering what the person noticed. A rule that the first sentence responds to
  what they wrote fixed it.
- **The model sees things that aren't there.** It called lowercase letters
  uppercase and saw a spoon in a photo of a wine glass.
- **It changed things I didn't ask for.** It added a field to my Convex table
  without asking, and edited a shared component when I asked for a fix inside
  one frame. After that I made "ask before adding fields" a standing rule.
- **It reported work that wasn't done.** It told me two colors had been removed
  from my palette when both were still in the project. Another Claude session
  said my session screen showed a placeholder image and the Convex address;
  when I checked the real page at phone size, it didn't.
- **It used the wrong names.** Generated code said "observations" where my data
  model said "user responses."
- **A privacy gap.** The list of sign-up names and emails could be read from
  outside the site. We made it private as soon as I found out.
- **A shared Archive.** When the first classmate tried my demo, their answer
  appeared in the Archive everyone saw. That went against my idea that each
  person's answers are private, so every signed-in visitor now gets their own
  Archive, and only guests see the read-only samples.
- **Rotating prompts showed all at once** instead of one per Piece, until it was
  fixed.

### Edge cases that surfaced

- A classmate signed up while placeholder replies were still on and hit the
  simulated Error twice in a row, so they never saw a real reply. It showed me
  how much the failure state matters when it's the only thing someone sees.
- Guests couldn't start a session at all until I tested as a guest.
- A shared demo account doesn't work with the browser rule, so guest mode does
  that job.
- When a Piece's Terms were wrong in the CMS, the Piece showed up under the
  wrong Principle in the Archive (Art Basel HK under Rhythm), and one Piece
  appeared four times under different Principles. By Category now lists each
  Piece once.
- After signing in, people landed on the wrong Archive page until they clicked
  Archive again.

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
