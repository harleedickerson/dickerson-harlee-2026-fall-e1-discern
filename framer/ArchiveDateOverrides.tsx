// ArchiveDateOverrides — connect the Archive list cards (/archive/category and
// /archive/date, CMS lists of ArchiveRow) to the signed-in person's archive.
//   withArchiveDatePiece: on the repeated Piece frame. Hides pieces the person
//     hasn't answered (and every piece while loading) and sorts the rest by
//     their most recent answer, newest first.
//     A tap opens /archive/piece?id=<chosen response> instead of the CMS link
//     (the CMS link stays only so the slug can be read from it).
//   withArchiveRowData: on the Archive Card (ArchiveRow) inside it. Sets Date to
//     the submission date of their most recent answer and Response to that answer.
//   withArchiveDateEmpty: on Empty State. Shown when no piece is visible.
//   withArchiveRemovedRows: on an extra ArchiveRow at the end of the list. Draws
//     a Removed card for each answered piece no longer in the collection.
//   withArchiveWhenEmpty: on the "No pieces yet" block. Shown only once the
//     data has loaded and nothing is answered (or nobody is signed in).
//   withArchiveWhenNotEmpty: on the title, filters and list. Shown only once
//     the data has loaded and at least one piece is answered.
// All read archive:list: every answered piece, whatever happened to its reply.
// Read-only. No API keys.
import type { ComponentType } from "react"
import { useEffect, useRef, useState } from "react"
// @ts-ignore
import { ConvexClient } from "https://esm.sh/convex@1.46.0/browser"

// Public deployment address, not a secret.
const CONVEX_URL = "https://determined-shrimp-764.convex.cloud"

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

// "Nov. 19, 2026" and "2026-11-19", both as calendar days in Los Angeles.
const LABEL_FORMAT = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "short", day: "numeric" })
const ISO_FORMAT = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" })

// "Nov." for a shortened month; "May" stays as is (no period when nothing was cut).
const MONTH_LONG = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "long" })
function monthLabel(short: string, ms: number): string {
    return short === MONTH_LONG.format(new Date(ms)) ? short : short + "."
}

function dateParts(format: Intl.DateTimeFormat, ms: number): Record<string, string> {
    const parts: Record<string, string> = {}
    for (const part of format.formatToParts(new Date(ms))) parts[part.type] = part.value
    return parts
}

// ms is the response's _creationTime (answeredAt). Uppercase comes from the text style.
function formatAnswered(ms: number): { label: string; iso: string } {
    const a = dateParts(LABEL_FORMAT, ms)
    const b = dateParts(ISO_FORMAT, ms)
    return { label: monthLabel(a.month, ms) + " " + a.day + ", " + a.year, iso: b.year + "-" + b.month + "-" + b.day }
}

// ---------- One shared subscription ----------

type ReplyStatus = "replied" | "pending" | "refused" | "error"

// One answered piece from archive:list.
interface ListPiece {
    slug: string
    title: string
    creator?: string
    category?: string
    imageUrl?: string
    answeredAt: number
    response: string
    responseId: string
    status: ReplyStatus
    confidence?: "confident" | "less_certain"
    removed: boolean
}

interface Entry extends ListPiece {
    rank: number // 0 = most recently answered
}

type ArchiveData =
    | { kind: "loading" }
    | { kind: "error" }
    | { kind: "ready"; bySlug: Map<string, Entry>; removed: Entry[]; total: number }

let current: ArchiveData = { kind: "loading" }
const listeners = new Set<(d: ArchiveData) => void>()
let stop: (() => void) | null = null

// archive:list already returns one entry per piece, newest answer first.
// Pieces still in the collection are matched to their CMS cards by slug;
// removed pieces have no CMS card, so withArchiveRemovedRows draws them.
function toData(result: { pieces: ListPiece[] } | null): ArchiveData {
    const bySlug = new Map<string, Entry>()
    const removed: Entry[] = []
    ;(result?.pieces ?? []).forEach((piece, i) => {
        const entry = { ...piece, rank: i }
        if (piece.removed) removed.push(entry)
        else bySlug.set(piece.slug, entry)
    })
    return { kind: "ready", bySlug, removed, total: result?.pieces.length ?? 0 }
}

function subscribe(listener: (d: ArchiveData) => void): () => void {
    listeners.add(listener)
    listener(current)
    if (!stop) {
        const client = new ConvexClient(CONVEX_URL)
        const publish = (next: ArchiveData) => {
            current = next
            listeners.forEach((l) => l(next))
        }
        const unsubscribe = client.onUpdate(
            "archive:list",
            { clientId: getClientId() },
            (result: { pieces: ListPiece[] } | null) => publish(toData(result)),
            () => publish({ kind: "error" })
        )
        stop = () => {
            unsubscribe()
            client.close()
            stop = null
            current = { kind: "loading" }
        }
    }
    return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && stop) stop()
    }
}

function useArchiveData(): ArchiveData {
    const [data, setData] = useState<ArchiveData>(current)
    useEffect(() => subscribe(setData), [])
    return data
}

// The status line under "You wrote" (empty for a real reply, so it stays hidden).
function statusLine(entry: Entry): string {
    if (entry.removed) return "No longer available"
    if (entry.status === "pending") return "Reply being prepared"
    if (entry.status === "refused") return "No reply for this piece"
    if (entry.status === "error") return "Reply didn’t come through"
    return ""
}

// "/session/roadtrip-view?x=1" -> "roadtrip-view"
function slugFromHref(href: string | null | undefined): string | null {
    if (!href) return null
    const path = href.split(/[?#]/)[0].replace(/\/+$/, "")
    const slug = path.slice(path.lastIndexOf("/") + 1)
    return slug ? decodeURIComponent(slug) : null
}

// Reads the slug from the CMS link of the repeated Piece frame.
function useSlug(mode: "inside" | "around"): [React.MutableRefObject<HTMLDivElement | null>, string | null] {
    const ref = useRef<HTMLDivElement | null>(null)
    const [slug, setSlug] = useState<string | null>(null)
    useEffect(() => {
        if (slug || !ref.current) return
        const anchor = mode === "inside" ? ref.current.querySelector("a") : ref.current.closest("a")
        const found = slugFromHref(anchor ? anchor.getAttribute("href") : null)
        if (found) setSlug(found)
    })
    return [ref, slug]
}

export function withArchiveDatePiece(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const data = useArchiveData()
        const [ref, slug] = useSlug("inside")
        const entry = data.kind === "ready" && slug ? data.bySlug.get(slug) : undefined
        // Open the piece detail page for the chosen response, not the CMS session page.
        function openDetail(event: React.MouseEvent<HTMLElement>) {
            if (!entry) return
            event.preventDefault()
            event.stopPropagation()
            window.location.href = "/archive/piece?id=" + encodeURIComponent(entry.responseId)
        }
        // display: contents keeps the frame as the list's flex item, so CSS order sorts the list.
        return (
            <div ref={ref} onClickCapture={openDetail} style={{ display: "contents" }}>
                <Component
                    {...props}
                    style={{ ...props.style, order: entry ? entry.rank : 0, display: entry ? props.style?.display : "none" }}
                />
            </div>
        )
    }
}

export function withArchiveRowData(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const data = useArchiveData()
        const [ref, slug] = useSlug("around")
        const entry = data.kind === "ready" && slug ? data.bySlug.get(slug) : undefined
        // No entry: the card is hidden by withArchiveDatePiece; keep it blank, not sample text.
        const date = entry ? formatAnswered(entry.answeredAt).label : ""
        const response = entry ? entry.response ?? "" : ""
        const status = entry ? statusLine(entry) : ""
        return (
            <div ref={ref} style={{ display: "contents" }}>
                <Component {...props} date={date} response={response} status={status} />
            </div>
        )
    }
}

export function withArchiveDateEmpty(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const data = useArchiveData()
        const ref = useRef<HTMLDivElement | null>(null)
        const [visibleCount, setVisibleCount] = useState(-1)
        useEffect(() => {
            const own = ref.current
            const list = own ? own.parentElement : null
            if (!own || !list) return
            // A card counts only if something in it actually takes up space on
            // screen. Framer can wrap each CMS item in extra containers, so the
            // hidden card itself may sit a few levels down.
            const takesSpace = (el: Element): boolean => {
                if (el.getClientRects().length > 0 && el.getBoundingClientRect().height > 0) return true
                for (const inner of Array.from(el.querySelectorAll("*"))) {
                    if (inner.getClientRects().length > 0 && inner.getBoundingClientRect().height > 0) return true
                }
                return false
            }
            const count = () => {
                let n = 0
                for (const child of Array.from(list.children)) {
                    if (child === own || child.contains(own)) continue
                    if (takesSpace(child)) n++
                }
                setVisibleCount(n)
            }
            count()
            const settle = window.setTimeout(count, 300)
            const observer = new MutationObserver(count)
            observer.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] })
            return () => {
                window.clearTimeout(settle)
                observer.disconnect()
            }
        }, [])
        const show = data.kind === "ready" && visibleCount === 0
        return (
            <div ref={ref} style={{ display: "contents" }}>
                {show ? <Component {...props} /> : null}
            </div>
        )
    }
}

// On one extra ArchiveRow placed at the end of the Pieces List. Draws a card,
// in the Removed variant, for each answered piece that is no longer in the
// collection (it has no CMS card of its own). Tapping one opens its piece page.
// Hidden when there are none.
export function withArchiveRemovedRows(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const data = useArchiveData()
        if (data.kind !== "ready" || data.removed.length === 0) return null
        return (
            <>
                {data.removed.map((entry) => (
                    <div
                        key={entry.responseId}
                        onClick={() => (window.location.href = "/archive/piece?id=" + encodeURIComponent(entry.responseId))}
                        style={{ display: "contents", cursor: "pointer" }}
                    >
                        <Component
                            {...props}
                            variant="Removed"
                            title={entry.title}
                            creator={entry.creator ?? "Unknown creator"}
                            category={entry.category ?? "Removed"}
                            date={formatAnswered(entry.answeredAt).label}
                            response={entry.response}
                            status={statusLine(entry)}
                            image={undefined}
                            style={{ ...props.style, order: entry.rank, cursor: "pointer" }}
                        />
                    </div>
                ))}
            </>
        )
    }
}

// On the "No pieces yet" block at the top of the Archive pages: shown only once
// the data has loaded and the person has answered nothing (guests included).
export function withArchiveWhenEmpty(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const data = useArchiveData()
        return data.kind === "ready" && data.total === 0 ? <Component {...props} /> : null
    }
}

// On the Archive title, filters and list: shown only once the data has loaded
// and at least one piece is answered. Hidden while loading, so the page never
// flashes the empty list first.
export function withArchiveWhenNotEmpty(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const data = useArchiveData()
        return data.kind === "ready" && data.total > 0 ? <Component {...props} /> : null
    }
}
