// DiscernOverrides — small overrides that connect canvas layers to Convex.
//   withSignedInName: on the NavBar in the App Template; shows the signed-in
//     person's name in "Logged in as …". A visitor who isn't signed in is
//     sent to /signup to make their own account (skipped after "Continue as
//     guest"). Their Archive shows the curated sample answers plus their own.
//   withStartPracticeSession: on the main frame of /session; records one
//     practice session (practice:startPracticeSession) when the page opens.
//   withSessionFeedback: on the Feedback instance in Piece. Hidden until an AI
//     reply lands (not for errors or refusals), then shows the Helpful or
//     NotQuite variant for the button tapped and saves each tap (feedback:save).
// Mock authentication only. No API keys.
import type { ComponentType } from "react"
import { useEffect, useRef, useState } from "react"
import { RenderTarget } from "framer"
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

// Shown when nobody is signed in on this browser.
const SIGNED_OUT_NAME = "guest"

// A visitor who isn't signed in is sent to /signup, so each person makes their
// own account and sees only their own answers. Skipped after "Continue as
// guest" (SignUpFlow.tsx sets GUEST_KEY; signing up clears it).
const SIGNUP_PATH = "/signup"
const GUEST_KEY = "discern.guest"
let signUpRedirectStarted = false

function choseGuest(): boolean {
    try {
        return window.localStorage.getItem(GUEST_KEY) === "1"
    } catch {
        return false
    }
}

function sendToSignUp() {
    if (signUpRedirectStarted || choseGuest()) return
    // Never redirect inside the Framer editor canvas.
    if (RenderTarget.current() === RenderTarget.canvas) return
    try {
        if (window.location.pathname.replace(/\/$/, "").endsWith(SIGNUP_PATH)) return
        signUpRedirectStarted = true
        window.location.replace(SIGNUP_PATH)
    } catch {
        // no window (rendering ahead of time): nothing to do
    }
}

export function withSignedInName(Component: ComponentType<any>): ComponentType {
    return (props) => {
        const [name, setName] = useState("")

        useEffect(() => {
            const client = new ConvexClient(CONVEX_URL)
            const unsubscribe = client.onUpdate(
                "auth:currentUser",
                { clientId: getClientId() },
                (user: { name: string } | null) => {
                    setName(user ? user.name : SIGNED_OUT_NAME)
                    if (!user) sendToSignUp()
                },
                () => setName(SIGNED_OUT_NAME)
            )
            return () => {
                unsubscribe()
                client.close()
            }
        }, [])

        return <Component {...props} userName={name} />
    }
}

export function withStartPracticeSession(Component: ComponentType<any>): ComponentType {
    return (props) => {
        const startedRef = useRef(false)

        useEffect(() => {
            if (startedRef.current) return
            startedRef.current = true
            let category: string | undefined
            try {
                const params = new URLSearchParams(window.location.search)
                // Pieces opened from a session (/session/<slug>?session=<id>) already
                // belong to a practice session started by practice:startSession.
                if (params.get("session")) return
                category = params.get("category") ?? undefined
            } catch {
                category = undefined
            }
            const client = new ConvexClient(CONVEX_URL)
            client
                .mutation("practice:startPracticeSession", { clientId: getClientId(), category })
                .catch((error: unknown) => console.error("practice session not recorded:", error))
                .finally(() => client.close())
        }, [])

        return <Component {...props} />
    }
}

// ---------- Session screen (listen to ObservationInput's page events) ----------

// Runs `onEvent` when ObservationInput announces it (a window event).
function useWindowEvent(name: string, onEvent: () => void) {
    useEffect(() => {
        window.addEventListener(name, onEvent)
        return () => window.removeEventListener(name, onEvent)
    }, [name])
}

// On the Next button: shown as disabled (and not clickable) until the
// observation is saved, then switches to its normal look.
export function withEnableAfterSave(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const [saved, setSaved] = useState(false)
        useWindowEvent("discern:observation-saved", () => setSaved(true))
        if (saved) return <Component {...props} />
        // "Secondary – Default" -> "Secondary – Disabled"
        const disabledVariant =
            typeof props.variant === "string" ? props.variant.replace(/–\s*\w+$/, "– Disabled") : props.variant
        return (
            <Component
                {...props}
                variant={disabledVariant}
                aria-disabled={true}
                style={{ ...props.style, pointerEvents: "none" }}
            />
        )
    }
}

// On the PieceBlock: reveals title, creator and category when the AI reply lands.
export function withRevealOnReply(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const [revealed, setRevealed] = useState(false)
        useWindowEvent("discern:reply-landed", () => setRevealed(true))
        if (!revealed) return <Component {...props} />
        return <Component {...props} showTitle={true} showCredit={true} showCategory={true} />
    }
}

// On the Feedback instance in Piece: hidden until the AI reply lands
// ("discern:reply-landed" is only announced for a real reply, so errors and
// refusals never show it). Tapping Helpful or Not quite shows that variant and
// saves the tap with feedback:save. Every tap is a new row in Convex, so
// changing your mind keeps the earlier tap too.
type FeedbackChoice = "None" | "Helpful" | "NotQuite"

export function withSessionFeedback(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const [shown, setShown] = useState(false)
        const [choice, setChoice] = useState<FeedbackChoice>("None")
        // The saved answer's id, from ObservationInput's "discern:observation-saved" event.
        const responseIdRef = useRef<string | null>(null)

        useEffect(() => {
            const onSaved = (event: Event) => {
                const id = (event as CustomEvent<{ userResponseId?: string | null }>).detail?.userResponseId
                responseIdRef.current = typeof id === "string" ? id : null
            }
            window.addEventListener("discern:observation-saved", onSaved)
            return () => window.removeEventListener("discern:observation-saved", onSaved)
        }, [])
        useWindowEvent("discern:reply-landed", () => setShown(true))

        function tap(next: "Helpful" | "NotQuite") {
            setChoice(next)
            const userResponseId = responseIdRef.current
            if (!userResponseId) return
            const client = new ConvexClient(CONVEX_URL)
            client
                .mutation("feedback:save", {
                    clientId: getClientId(),
                    userResponseId,
                    choice: next === "Helpful" ? "helpful" : "not_quite",
                })
                .catch((error: unknown) => console.error("feedback not saved:", error))
                .finally(() => client.close())
        }

        if (!shown) return null
        return (
            <Component
                {...props}
                variant={choice}
                onHelpful={() => tap("Helpful")}
                onNotQuite={() => tap("NotQuite")}
            />
        )
    }
}
