// ArchivePieceOverrides — the Archive piece detail page, /archive/piece?id=<responseId>.
//   withPieceDetail: on the PieceDetail instance. Reads ?id= from the address,
//     loads archive:getPieceDetail for the person signed in on this browser,
//     sets the variant from the reply status (pending, refused, error) or, for
//     a reply, from its stored confidence (confident, less certain; replied
//     when none was stored)
//     and fills title, dateLabel, creator, observation and replyText, with the
//     cited terms in bold. Hidden while loading and when there is no record.
//   withPieceNotFound: on the PieceNotFound instance. Shown only when there is
//     no record: no or invalid id, nobody signed in, someone else's response,
//     or the query failed.
// Feedback shows the latest Helpful / Not quite tap saved from the Session
// screen (feedback table). Display only: the chips here can't be tapped.
// Read-only: no buttons, no mutations. Mock authentication only. No API keys.
import type { ComponentType, ReactNode } from "react"
import { useEffect, useState } from "react"
// @ts-ignore
import { ConvexClient } from "https://esm.sh/convex@1.46.0/browser"

// Public deployment address, not a secret.
const CONVEX_URL = "https://determined-shrimp-764.convex.cloud"

// ---------- Browser ID (same key and code as SignUpFlow.tsx) ----------

const CLIENT_ID_KEY = "discern.clientId"
let pageLoadClientId: string | null = null

function randomId(): string {
    try {
        if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID()
    } catch {
        // fall through to the simple ID below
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

// ---------- Formatting ----------

// "Nov. 19, 2026" as a calendar day in Los Angeles, same as the Archive cards.
// Uppercase comes from the Label text style.
const LABEL_FORMAT = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "short", day: "numeric" })

// "Nov." for a shortened month; "May" stays as is (no period when nothing was cut).
const MONTH_LONG = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "long" })
function monthLabel(short: string, ms: number): string {
    return short === MONTH_LONG.format(new Date(ms)) ? short : short + "."
}

function formatDate(ms: number): string {
    const parts: Record<string, string> = {}
    for (const part of LABEL_FORMAT.formatToParts(new Date(ms))) parts[part.type] = part.value
    return monthLabel(parts.month, ms) + " " + parts.day + ", " + parts.year
}

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// The reply as paragraphs, with each cited term in bold (whole words, any case).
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

// PieceDetail's feedback property options (Helpful, Not quite, None).
const FEEDBACK_OPTION = { helpful: "qQG7u24bL", notQuite: "R1vbWYP_t", none: "CX6sEoon0" } as const

// ---------- One shared subscription ----------

type ReplyState = "replied" | "pending" | "refused" | "error"
interface Detail {
    title: string
    creator?: string
    category?: string
    imageUrl?: string
    answeredAt: number
    observation: string
    status: ReplyState
    replyText?: string
    confidence?: "confident" | "less_certain"
    terms: string[]
    feedback: "helpful" | "notQuite" | "none"
    removed: boolean // the piece is no longer in the collection
}
type DetailState = { kind: "loading" } | { kind: "missing" } | { kind: "ready"; detail: Detail }

let current: DetailState = { kind: "loading" }
const listeners = new Set<(s: DetailState) => void>()
let stop: (() => void) | null = null

function readResponseId(): string | null {
    try {
        const id = new URLSearchParams(window.location.search).get("id")
        return id && id.trim() !== "" ? id.trim() : null
    } catch {
        return null
    }
}

function subscribe(listener: (s: DetailState) => void): () => void {
    listeners.add(listener)
    listener(current)
    if (!stop) {
        const publish = (next: DetailState) => {
            current = next
            listeners.forEach((l) => l(next))
        }
        const responseId = readResponseId()
        if (!responseId) {
            publish({ kind: "missing" })
            stop = () => {
                stop = null
                current = { kind: "loading" }
            }
        } else {
            const client = new ConvexClient(CONVEX_URL)
            const unsubscribe = client.onUpdate(
                "archive:getPieceDetail",
                { clientId: getClientId(), responseId },
                (result: Detail | null) => publish(result ? { kind: "ready", detail: result } : { kind: "missing" }),
                // An ID that isn't a userResponses ID fails validation: treat as not found.
                () => publish({ kind: "missing" })
            )
            stop = () => {
                unsubscribe()
                client.close()
                stop = null
                current = { kind: "loading" }
            }
        }
    }
    return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && stop) stop()
    }
}

function useDetail(): DetailState {
    const [state, setState] = useState<DetailState>(current)
    useEffect(() => subscribe(setState), [])
    return state
}

// ---------- Overrides ----------

export function withPieceDetail(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const state = useDetail()
        if (state.kind !== "ready") return null
        const d = state.detail
        const date = formatDate(d.answeredAt)
        const variant =
            d.status !== "replied"
                ? d.status
                : d.removed
                  ? "removed"
                  : d.confidence === "confident"
                    ? "confident"
                    : d.confidence === "less_certain"
                      ? "less certain"
                      : "replied"
        return (
            <Component
                {...props}
                variant={variant}
                title={d.title}
                image={d.imageUrl ? { src: d.imageUrl, alt: d.title } : undefined}
                dateLabel={d.category ? d.category + " · " + date : date}
                creator={d.creator ?? ""}
                observation={d.observation}
                feedback={FEEDBACK_OPTION[d.feedback] ?? FEEDBACK_OPTION.none}
                replyText={d.status === "replied" ? replyWithBoldTerms(d.replyText ?? "", d.terms) : undefined}
            />
        )
    }
}

export function withPieceNotFound(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const state = useDetail()
        return state.kind === "missing" ? <Component {...props} /> : null
    }
}
