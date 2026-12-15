// ObservationInputOverrides — runs the layered "Observation Input" component.
// Put withObservationInput on each Observation Input instance.
// It keeps the text, word count, save and AI reply state, and drives the
// component through its properties:
//   variant        Default / Ready / Near Limit / At Limit / Submitting /
//                  Save Failed / Locked / Locked – Confident /
//                  Locked – Less certain / Locked – Refused / Locked – Error
//                  (a reply shows Locked – Confident or Locked – Less certain
//                  from its stored confidence; Locked when none was stored)
//                  (Default covers empty and under the minimum: the field
//                  itself shows what's typed; the button stays disabled)
//   fieldValue     the typed text          countText   "12 / 50 words …"
//   submittedText  the saved text          replyText   the AI reply (or "Looking…")
//   reply          the AI reply as rich text, with each cited Term in bold
//                  (shown by the Locked – Confident / Less certain variants)
// It reads Endpoint, Piece Slug, Piece Title, Piece Image and Alt Text from the
// instance. With no Endpoint, Submit pretends to save for about 1 second.
// Same Convex calls and page events as ObservationInput.tsx v5:
//   POST <endpoint>  ->  { saved, userResponseId }
//   live query observations:replyStatus
//   window events "discern:observation-saved" and "discern:reply-landed"
import { forwardRef, useEffect, useRef, useState, type ComponentType, type FormEvent, type MouseEvent, type ReactNode } from "react"
// @ts-ignore
import { ConvexClient } from "https://esm.sh/convex@1.46.0/browser"

const MIN_WORDS = 5
const MAX_WORDS = 50
const NEAR_LIMIT_AT = 45
const SLOW_REPLY_MS = 15_000
const PRETEND_SAVE_MS = 1000
const LOADING_COPY = "Looking at what you wrote…"
const NOT_SENT_COPY = "That didn’t send. Check your connection and try again."
// The Submit button: the instance layer inside the component, or the Button's variant root.
const SUBMIT_SELECTOR = '[data-framer-name="Observation – Submit"], [data-framer-name="Primary – Default"]'

type Status = "editing" | "submitting" | "submitted"
type Reply = "none" | "pending" | "replied" | "refused" | "error"
// Stored values in Convex; shown as "Confident" and "Less certain".
type Confidence = "confident" | "less_certain" | null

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

function convexUrlFromEndpoint(endpoint: string): string | null {
    try {
        const url = new URL(endpoint)
        if (!url.hostname.endsWith(".convex.site")) return null
        return "https://" + url.hostname.replace(/\.convex\.site$/, ".convex.cloud")
    } catch {
        return null
    }
}

// detail carries the saved userResponseId for "discern:observation-saved" (used by the Next button).
function announce(name: "discern:observation-saved" | "discern:reply-landed", detail?: { userResponseId: string | null }) {
    try {
        window.dispatchEvent(new CustomEvent(name, { detail }))
    } catch {
        // no window (canvas thumbnails)
    }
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

export function withObservationInput(Component: ComponentType<any>): ComponentType<any> {
    return forwardRef<any, any>(function ObservationInputOverride(props, ref) {
        const { endpoint = "", pieceSlug = "", pieceTitle = "", pieceImage, altText = "" } = props

        const [text, setText] = useState("")
        const [status, setStatus] = useState<Status>("editing")
        const [reply, setReply] = useState<Reply>("none")
        const [replyText, setReplyText] = useState(LOADING_COPY)
        const [confidence, setConfidence] = useState<Confidence>(null)
        const [terms, setTerms] = useState<string[]>([])
        const [notSent, setNotSent] = useState(false)
        const [responseId, setResponseId] = useState<string | null>(null)
        const busyRef = useRef(false)
        const timerRef = useRef<number | undefined>(undefined)
        const requestRef = useRef<AbortController | null>(null)
        const textRef = useRef("")
        textRef.current = text

        // --- Derived from the text ---
        const words = countWords(text)
        const isAtLimit = words === MAX_WORDS
        const isNearLimit = !isAtLimit && words >= NEAR_LIMIT_AT
        const isUnder = words < MIN_WORDS
        const canSubmit = !isUnder && words <= MAX_WORDS && status === "editing"

        let countText = words + " / " + MAX_WORDS + " words"
        if (isAtLimit) countText += " · limit reached"
        else if (isNearLimit) countText += " · " + (MAX_WORDS - words) + " left"
        else if (isUnder && words > 0) countText += " · at least " + MIN_WORDS + " to submit"

        let variant = "Ready"
        if (status === "submitted") {
            if (reply === "refused") variant = "Locked – Refused"
            else if (reply === "error") variant = "Locked – Error"
            else if (reply === "replied" && confidence === "confident") variant = "Locked – Confident"
            else if (reply === "replied" && confidence === "less_certain") variant = "Locked – Less certain"
            else variant = "Locked"
        }
        else if (status === "submitting") variant = "Submitting"
        else if (notSent) variant = "Save Failed"
        else if (isUnder) variant = "Default"
        else if (isAtLimit) variant = "At Limit"
        else if (isNearLimit) variant = "Near Limit"

        useEffect(() => () => {
            window.clearTimeout(timerRef.current)
            requestRef.current?.abort()
        }, [])

        // --- Watch the reply to the saved answer, live ---
        const convexUrl = convexUrlFromEndpoint(endpoint)
        useEffect(() => {
            if (!responseId || !convexUrl) return
            const client = new ConvexClient(convexUrl)
            let settled = false
            const slowTimer = window.setTimeout(() => {
                if (!settled) setReply("error")
            }, SLOW_REPLY_MS)
            const unsubscribe = client.onUpdate(
                "observations:replyStatus",
                { userResponseId: responseId },
                (result: { status: string; text?: string; confidence?: string; terms?: string[] } | null) => {
                    if (!result || result.status === "pending") return
                    settled = true
                    window.clearTimeout(slowTimer)
                    if (result.status === "replied" && result.text) {
                        setReplyText(result.text)
                        setTerms(Array.isArray(result.terms) ? result.terms : [])
                        setConfidence(
                            result.confidence === "confident" || result.confidence === "less_certain" ? result.confidence : null
                        )
                        setReply("replied")
                        announce("discern:reply-landed")
                    } else if (result.status === "refused") {
                        setReply("refused")
                    } else {
                        setReply("error")
                    }
                },
                () => setReply("error")
            )
            return () => {
                window.clearTimeout(slowTimer)
                unsubscribe()
                client.close()
            }
        }, [responseId, convexUrl])

        // --- Typing: the textarea inside the component bubbles its input events here ---
        function handleInput(event: FormEvent<HTMLDivElement>) {
            const el = event.target as HTMLTextAreaElement
            if (!el || el.tagName !== "TEXTAREA") return
            if (status !== "editing") {
                el.value = textRef.current
                return
            }
            const limited = limitWords(el.value, MAX_WORDS)
            if (limited !== el.value) el.value = limited
            setText(limited)
            setNotSent(false)
        }

        async function sendToConvex(submittedText: string) {
            const controller = new AbortController()
            requestRef.current = controller
            try {
                const response = await fetch(endpoint, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        text: submittedText,
                        pieceSlug,
                        pieceTitle,
                        altText: altText || pieceImage?.alt || "",
                        imageUrl: pieceImage?.src ?? "",
                        clientId: getClientId(),
                    }),
                    signal: controller.signal,
                })
                const data = await response.json()
                if (!response.ok || !data.saved) throw new Error("Not saved")
                setStatus("submitted")
                setReply("pending")
                setResponseId(typeof data.userResponseId === "string" ? data.userResponseId : null)
                announce("discern:observation-saved", {
                    userResponseId: typeof data.userResponseId === "string" ? data.userResponseId : null,
                })
            } catch {
                if (controller.signal.aborted) return
                setStatus("editing")
                setReply("none")
                setNotSent(true)
            } finally {
                busyRef.current = false
            }
        }

        function submit() {
            if (!canSubmit || busyRef.current) return
            busyRef.current = true
            setStatus("submitting")
            setNotSent(false)
            const submittedText = textRef.current
            if (endpoint.trim() === "") {
                timerRef.current = window.setTimeout(() => {
                    setStatus("submitted")
                    setReply("pending")
                    busyRef.current = false
                    announce("discern:observation-saved")
                }, PRETEND_SAVE_MS)
                return
            }
            void sendToConvex(submittedText)
        }

        function handleClick(event: MouseEvent<HTMLDivElement>) {
            const target = event.target as HTMLElement
            if (target?.closest?.(SUBMIT_SELECTOR)) submit()
        }

        return (
            <div style={{ display: "contents" }} onInput={handleInput} onClick={handleClick}>
                <Component
                    {...props}
                    ref={ref}
                    variant={variant}
                    fieldValue={text}
                    countText={notSent ? NOT_SENT_COPY : countText}
                    submittedText={text}
                    replyText={reply === "replied" ? replyText : LOADING_COPY}
                    reply={reply === "replied" ? replyWithBoldTerms(replyText, terms) : undefined}
                />
            </div>
        )
    })
}
