// ConversationOverrides — one turn of the session: the user writes an
// observation, Convex asks the AI Gateway, and the reply streams back.
//
//   1. withCaptureObservation  on the Observation Input instance in Piece.
//      Captures what the user types, counts the words (5 to 50) and shows the
//      matching variant (Default, Ready, Near Limit, At Limit, Submitting, Save Failed).
//   2. withSubmitObservation   on the Submit button inside Observation Input.
//      Sends the captured text to Convex (POST /observation). Convex saves it
//      and calls the AI Gateway.
//   3. withConversation        on the Piece instance on /session/:slug.
//      Once the text is saved, switches Piece to its "AI Response" variant, fills
//      in "Your response", and watches observations:replyStatus for the reply.
//   4. withStreamedReply       on the AI Reply instance in Piece's Conversation.
//      Shows the reply as it is written: Pending, then Confident or Less certain,
//      or Refused / Error.
//
// The four share one small store (below), because each sits on a different layer.
// Page events, used by the Feedback, Next button and PieceBlock overrides:
//   "discern:observation-saved" (detail: { userResponseId }) and "discern:reply-landed".
// No API keys here: the Gateway is only ever called from Convex.
import { forwardRef, useEffect, useSyncExternalStore, type ComponentType, type FormEvent, type MouseEvent, type ReactNode } from "react"
// @ts-ignore
import { ConvexClient } from "https://esm.sh/convex@1.46.0/browser"

// Public deployment addresses, not secrets.
const CONVEX_URL = "https://determined-shrimp-764.convex.cloud"
const DEFAULT_ENDPOINT = "https://determined-shrimp-764.convex.site/observation"

const MIN_WORDS = 5
const MAX_WORDS = 50
const NEAR_LIMIT_AT = 45
// Convex gives up on the AI after 25 seconds and reports an error itself. This is
// the fallback for when that answer never arrives (for example, the visitor went offline).
const NO_REPLY_MS = 30_000

const LOADING_COPY = "Looking at what you wrote…"
const NOT_SENT_COPY = "That didn’t send. Check your connection and try again."
const REFUSED_COPY = "That’s outside what Discern can help with. Try describing what you notice in the image."
const ERROR_COPY = "The reply didn’t come through. Your response is saved, so you can move on."

// ---------- Shared store ----------

type Status = "editing" | "submitting" | "submitted"
type Reply = "pending" | "streaming" | "replied" | "refused" | "error"

interface PieceInfo {
    endpoint: string
    pieceSlug: string
    pieceTitle: string
    altText: string
    imageUrl: string
}

interface Turn {
    text: string // what the user typed
    status: Status
    notSent: boolean
    responseId: string | null
    reply: Reply
    replyText: string // the reply so far
    confidence: "confident" | "less_certain"
    terms: string[] // names of the Terms to show in bold
}

const EMPTY_TURN: Turn = {
    text: "",
    status: "editing",
    notSent: false,
    responseId: null,
    reply: "pending",
    replyText: "",
    confidence: "less_certain",
    terms: [],
}

let turn: Turn = EMPTY_TURN
let piece: PieceInfo = { endpoint: "", pieceSlug: "", pieceTitle: "", altText: "", imageUrl: "" }
let request: AbortController | null = null
const listeners = new Set<() => void>()

function updateTurn(change: Partial<Turn>) {
    turn = { ...turn, ...change }
    listeners.forEach((listener) => listener())
}

function resetTurn() {
    request?.abort()
    request = null
    updateTurn(EMPTY_TURN)
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

function useTurn(): Turn {
    return useSyncExternalStore(
        subscribe,
        () => turn,
        () => EMPTY_TURN
    )
}

// ---------- Helpers ----------

function countWords(text: string): number {
    const trimmed = text.trim()
    return trimmed === "" ? 0 : trimmed.split(/\s+/).length
}

function limitWords(text: string, max: number): string {
    if (countWords(text) <= max) return text
    const wordPattern = /\S+/g
    let seen = 0
    let match: RegExpExecArray | null
    while ((match = wordPattern.exec(text)) !== null) {
        seen++
        if (seen === max) return text.slice(0, match.index + match[0].length)
    }
    return text
}

function announce(name: "discern:observation-saved" | "discern:reply-landed", detail?: { userResponseId: string | null }) {
    window.dispatchEvent(new CustomEvent(name, { detail }))
}

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// The reply as paragraphs, with each cited Term in bold (whole words, any case).
// Same rule as ArchivePieceOverrides.tsx, so a reply reads the same in both places.
function replyWithBoldTerms(text: string, terms: string[]): ReactNode {
    const names = terms.filter((t) => t.trim() !== "").sort((a, b) => b.length - a.length).map(escapeRegExp)
    const pattern = names.length > 0 ? new RegExp("\\b(" + names.join("|") + ")\\b", "gi") : null
    const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim() !== "")
    return (
        <>
            {paragraphs.map((paragraph, i) => (
                <p key={i}>
                    {pattern
                        ? paragraph.split(pattern).map((piece, j) => (j % 2 === 1 ? <strong key={j}>{piece}</strong> : piece))
                        : paragraph}
                </p>
            ))}
        </>
    )
}

// Browser ID (same key and code as SignUpFlow.tsx)
const CLIENT_ID_KEY = "discern.clientId"
let pageLoadClientId: string | null = null
function randomId(): string {
    try {
        if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID()
    } catch {
        // fall through
    }
    return Math.random().toString(36).slice(2) + Date.now().toString(36)
}
function getClientId(): string {
    try {
        const saved = window.localStorage.getItem(CLIENT_ID_KEY)
        if (saved) return saved
        const id = randomId()
        window.localStorage.setItem(CLIENT_ID_KEY, id)
        return id
    } catch {
        if (!pageLoadClientId) pageLoadClientId = randomId()
        return pageLoadClientId
    }
}

// ---------- 1. Capture what the user types ----------

export function withCaptureObservation(Component: ComponentType<any>): ComponentType<any> {
    return forwardRef<any, any>(function CaptureObservation(props, ref) {
        const { text, status, notSent } = useTurn()

        // The piece being looked at, kept for the Submit button. Framer may pass a
        // variable by name or by ID, so both are read.
        const image = props.pieceImage ?? props.iuFifCrD8
        const endpoint = String(props.endpoint ?? props.XyOEPiEAm ?? "").trim() || DEFAULT_ENDPOINT
        const pieceSlug = String(props.pieceSlug ?? props.Upf91n9b9 ?? "")
        const pieceTitle = String(props.pieceTitle ?? props.YzXZSga9h ?? "")
        const altText = String(props.altText || props.Mq_2MOBL9 || image?.alt || "")
        const imageUrl = String(image?.src ?? "")
        useEffect(() => {
            piece = { endpoint, pieceSlug, pieceTitle, altText, imageUrl }
        }, [endpoint, pieceSlug, pieceTitle, altText, imageUrl])

        // The text field sits inside the component; its input events bubble up to here.
        function handleInput(event: FormEvent<HTMLDivElement>) {
            const field = event.target as HTMLTextAreaElement
            if (field?.tagName !== "TEXTAREA") return
            if (turn.status !== "editing") {
                field.value = turn.text
                return
            }
            const limited = limitWords(field.value, MAX_WORDS)
            if (limited !== field.value) field.value = limited
            updateTurn({ text: limited, notSent: false })
        }

        const words = countWords(text)
        let countText = words + " / " + MAX_WORDS + " words"
        if (words >= MAX_WORDS) countText += " · limit reached"
        else if (words >= NEAR_LIMIT_AT) countText += " · " + (MAX_WORDS - words) + " left"
        else if (words > 0 && words < MIN_WORDS) countText += " · at least " + MIN_WORDS + " to submit"

        let variant = "Ready"
        if (status !== "editing") variant = "Submitting"
        else if (notSent) variant = "Save Failed"
        else if (words < MIN_WORDS) variant = "Default"
        else if (words >= MAX_WORDS) variant = "At Limit"
        else if (words >= NEAR_LIMIT_AT) variant = "Near Limit"

        return (
            <div style={{ display: "contents" }} onInput={handleInput}>
                <Component
                    {...props}
                    ref={ref}
                    variant={variant}
                    fieldValue={text}
                    countText={notSent ? NOT_SENT_COPY : countText}
                    submittedText={text}
                />
            </div>
        )
    })
}

// ---------- 2. Send it to Convex, which asks the AI ----------

async function submitObservation() {
    const words = countWords(turn.text)
    if (turn.status !== "editing" || words < MIN_WORDS || words > MAX_WORDS) return
    const controller = new AbortController()
    request = controller
    updateTurn({ status: "submitting", notSent: false })
    const { endpoint, ...about } = piece
    try {
        const response = await fetch(endpoint || DEFAULT_ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: turn.text, ...about, clientId: getClientId() }),
            signal: controller.signal,
        })
        const data = await response.json()
        if (!response.ok || !data.saved || typeof data.userResponseId !== "string") throw new Error("Not saved")
        if (controller.signal.aborted) return
        updateTurn({ status: "submitted", responseId: data.userResponseId })
        announce("discern:observation-saved", { userResponseId: data.userResponseId })
    } catch (error) {
        if (controller.signal.aborted) return
        console.error("observation not saved:", error)
        updateTurn({ status: "editing", notSent: true })
    }
}

export function withSubmitObservation(Component: ComponentType<any>): ComponentType<any> {
    return forwardRef<any, any>(function SubmitObservation(props, ref) {
        function handleClick(_event: MouseEvent<HTMLDivElement>) {
            void submitObservation()
        }
        return (
            <div style={{ display: "contents" }} onClick={handleClick}>
                <Component {...props} ref={ref} />
            </div>
        )
    })
}

// ---------- 3. Switch Piece to "AI Response" and watch the reply ----------

type ReplyStatus = { status: string; text?: string; confidence?: string; terms?: string[] } | null

export function withConversation(Component: ComponentType<any>): ComponentType<any> {
    return forwardRef<any, any>(function Conversation(props, ref) {
        const { text, status, responseId } = useTurn()
        const slug = props.slug ?? props.mSs7jpcFG

        // A new piece starts a new turn.
        useEffect(() => {
            resetTurn()
            return resetTurn
        }, [slug])

        // Convex sends every change to the reply, so each call has a little more text.
        useEffect(() => {
            if (!responseId) return
            let landed = false
            const client = new ConvexClient(CONVEX_URL)
            const noReplyTimer = window.setTimeout(() => updateTurn({ reply: "error" }), NO_REPLY_MS)
            const unsubscribe = client.onUpdate(
                "observations:replyStatus",
                { userResponseId: responseId },
                (result: ReplyStatus) => {
                    if (!result) return
                    const content: Partial<Turn> = {
                        replyText: result.text ?? "",
                        confidence: result.confidence === "confident" ? "confident" : "less_certain",
                        terms: Array.isArray(result.terms) ? result.terms : [],
                    }
                    if (result.status === "pending") {
                        if (result.text) updateTurn({ ...content, reply: "streaming" })
                        return
                    }
                    window.clearTimeout(noReplyTimer)
                    if (result.status === "replied" && result.text) {
                        updateTurn({ ...content, reply: "replied" })
                        if (!landed) announce("discern:reply-landed")
                        landed = true
                    } else {
                        updateTurn({ reply: result.status === "refused" ? "refused" : "error" })
                    }
                },
                () => {
                    window.clearTimeout(noReplyTimer)
                    updateTurn({ reply: "error" })
                }
            )
            return () => {
                window.clearTimeout(noReplyTimer)
                unsubscribe()
                client.close()
            }
        }, [responseId])

        if (status !== "submitted") return <Component {...props} ref={ref} />
        return <Component {...props} ref={ref} variant="AI Response" userResponse={text} />
    })
}

// ---------- 4. Show the reply as it streams in ----------

export function withStreamedReply(Component: ComponentType<any>): ComponentType<any> {
    return forwardRef<any, any>(function StreamedReply(props, ref) {
        const { reply, replyText, confidence, terms } = useTurn()
        if (reply === "pending") return <Component {...props} ref={ref} variant="Pending" body={LOADING_COPY} />
        if (reply === "refused") return <Component {...props} ref={ref} variant="Refused" body={REFUSED_COPY} />
        if (reply === "error") return <Component {...props} ref={ref} variant="Error" body={ERROR_COPY} />
        return (
            <Component
                {...props}
                ref={ref}
                variant={confidence === "confident" ? "Confident" : "Less certain"}
                reply={replyWithBoldTerms(replyText, terms)}
            />
        )
    })
}
