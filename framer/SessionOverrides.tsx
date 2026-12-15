// SessionOverrides — one practice session moves from piece to piece until its
// 5-minute timer ends.
//   withStartSpaces / withStartObjects / withStartGraphics: on the category cards
//     on /categories. A tap runs practice:startSession for that category and
//     opens /session/<slug>?session=<id>. Not signed in, or the call fails: the
//     card's own CMS link runs instead.
//   withSessionTimer: on the Timer inside Piece. Reads ?session=, loads
//     practice:getSession and passes its stored end time (startedAt + 5 min) to
//     the Timer, so the countdown continues across pieces. Announces when time is up.
//   withSessionNext: on the Next Button inside Piece. Hidden until the
//     observation is saved (Submit, 5–50 words), even if time is already up. While time remains it reads
//     "Next" and runs practice:nextPiece, then opens the next piece in the same
//     session. Once time is up it reads "Finish" and goes to /complete.
// Mock authentication only. No API keys.
import type { ComponentType, MouseEvent } from "react"
import { useEffect, useRef, useState } from "react"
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

function readSessionId(): string | null {
    try {
        const id = new URLSearchParams(window.location.search).get("session")
        return id && id.trim() !== "" ? id.trim() : null
    } catch {
        return null
    }
}

function sessionPieceUrl(slug: string, sessionId: string): string {
    return "/session/" + encodeURIComponent(slug) + "?session=" + encodeURIComponent(sessionId)
}

type PieceResult = { exhausted: false; slug: string; pieceId: string } | { exhausted: true }

// ---------- /categories: start a session ----------

function withStartSession(category: string) {
    return (Component: ComponentType<any>): ComponentType => {
        return (props: any) => {
            const busyRef = useRef(false)

            function handleClick(event: MouseEvent<HTMLElement>) {
                const anchor = (event.target as HTMLElement).closest("a")
                const fallback = anchor ? anchor.href : null
                event.preventDefault()
                event.stopPropagation()
                if (busyRef.current) return
                busyRef.current = true
                const client = new ConvexClient(CONVEX_URL)
                client
                    .mutation("practice:startSession", { clientId: getClientId(), category })
                    .then((result: { practiceSessionId: string; first: PieceResult } | null) => {
                        if (result && "slug" in result.first) {
                            window.location.href = sessionPieceUrl(result.first.slug, result.practiceSessionId)
                        } else if (fallback) {
                            window.location.href = fallback
                        }
                    })
                    .catch((error: unknown) => {
                        console.error("session not started:", error)
                        if (fallback) window.location.href = fallback
                    })
                    .finally(() => {
                        busyRef.current = false
                        client.close()
                    })
            }

            return (
                <div onClickCapture={handleClick} style={{ display: "contents" }}>
                    <Component {...props} />
                </div>
            )
        }
    }
}

export function withStartSpaces(Component: ComponentType<any>): ComponentType {
    return withStartSession("Spaces")(Component)
}
export function withStartObjects(Component: ComponentType<any>): ComponentType {
    return withStartSession("Objects")(Component)
}
export function withStartGraphics(Component: ComponentType<any>): ComponentType {
    return withStartSession("Graphics")(Component)
}

// ---------- Time up (shared by the Timer and the Next button) ----------

let timeUp = false
const timeUpListeners = new Set<() => void>()

function announceTimeUp() {
    if (timeUp) return
    timeUp = true
    timeUpListeners.forEach((l) => l())
}

function useTimeUp(): boolean {
    const [up, setUp] = useState(timeUp)
    useEffect(() => {
        const listener = () => setUp(true)
        timeUpListeners.add(listener)
        if (timeUp) setUp(true)
        return () => {
            timeUpListeners.delete(listener)
        }
    }, [])
    return up
}

// ---------- Timer ----------

export function withSessionTimer(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const sessionId = readSessionId()
        // undefined = loading, null = no session (or not this person's)
        const [endsAt, setEndsAt] = useState<number | null | undefined>(sessionId ? undefined : null)

        useEffect(() => {
            if (!sessionId) return
            const client = new ConvexClient(CONVEX_URL)
            const unsubscribe = client.onUpdate(
                "practice:getSession",
                { clientId: getClientId(), practiceSessionId: sessionId },
                (result: { endsAt: number } | null) => setEndsAt(result ? result.endsAt : null),
                () => setEndsAt(null)
            )
            return () => {
                unsubscribe()
                client.close()
            }
        }, [sessionId])

        const onEnd = () => {
            announceTimeUp()
            if (typeof props.onEnd === "function") props.onEnd()
        }
        // While the session loads, show Waiting rather than a fresh 5:00 countdown.
        if (endsAt === undefined) return <Component {...props} autoStart={false} onEnd={onEnd} />
        return <Component {...props} endsAt={endsAt ?? undefined} onEnd={onEnd} />
    }
}

// ---------- Next / Finish ----------

export function withSessionNext(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const [savedId, setSavedId] = useState<string | null | undefined>(undefined) // undefined = not saved yet
        const [busy, setBusy] = useState(false)
        const up = useTimeUp()

        useEffect(() => {
            const onSaved = (event: Event) => {
                const detail = (event as CustomEvent).detail as { userResponseId?: string | null } | undefined
                setSavedId(detail && typeof detail.userResponseId === "string" ? detail.userResponseId : null)
            }
            window.addEventListener("discern:observation-saved", onSaved)
            return () => window.removeEventListener("discern:observation-saved", onSaved)
        }, [])

        const saved = savedId !== undefined
        const label = up ? "Finish" : "Next"

        function handleClick(event: MouseEvent<HTMLElement>) {
            // The button's own link (/complete) and onNext event are replaced here.
            event.preventDefault()
            event.stopPropagation()
            if (!saved || busy) return
            const sessionId = readSessionId()
            if (up || !sessionId || !savedId) {
                window.location.href = "/complete"
                return
            }
            setBusy(true)
            const client = new ConvexClient(CONVEX_URL)
            client
                .mutation("practice:nextPiece", { clientId: getClientId(), practiceSessionId: sessionId, responseId: savedId })
                .then((result: PieceResult | null) => {
                    if (result && "slug" in result) {
                        window.location.href = sessionPieceUrl(result.slug, sessionId)
                    } else {
                        // { exhausted: true } (no unseen piece left in the category) or no
                        // session: placeholder until the product decision is made. For now
                        // the button does what it did before: go to /complete.
                        window.location.href = "/complete"
                    }
                })
                .catch((error: unknown) => {
                    console.error("next piece not loaded:", error)
                    setBusy(false)
                })
                .finally(() => client.close())
        }

        // Not submitted yet: hide the button (it takes no space). This applies
        // after the timer ends too; Finish appears only once Submit has saved.
        if (!saved) return null

        if (busy) {
            // "Primary – Default" -> "Primary – Disabled" (same as withEnableAfterSave)
            const disabledVariant =
                typeof props.variant === "string" ? props.variant.replace(/–\s*\w+$/, "– Disabled") : props.variant
            return (
                <div onClickCapture={handleClick} style={{ display: "contents" }}>
                    <Component
                        {...props}
                        label={label}
                        variant={disabledVariant}
                        aria-disabled={true}
                        style={{ ...props.style, pointerEvents: "none" }}
                    />
                </div>
            )
        }
        return (
            <div onClickCapture={handleClick} style={{ display: "contents" }}>
                <Component {...props} label={label} />
            </div>
        )
    }
}
