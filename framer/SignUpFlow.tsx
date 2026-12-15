// SignUpFlow — mock sign-in for the Sign up form.
// Apply withSignUpFlow to the SignUp component instance on /signup.
// When the form is submitted it calls the Convex mutation auth:signIn,
// then opens /categories so the person can begin a session. The form shows
// Submitting until the page changes. Framer's own form submission (the
// /contact write to submissions) still starts.
// Apply withContinueAsGuest to the "Continue as guest" text on /signup: it
// signs this browser out (auth:signOut) and opens /archive.
// Mock authentication only: sign-in is simulated and not secure.
import type { ComponentType, FormEvent, MouseEvent } from "react"
import { useRef, useState } from "react"
// @ts-ignore
import { ConvexClient } from "https://esm.sh/convex@1.46.0/browser"

// Public deployment address, not a secret. Overrides have no property
// panel, so it is set here. Never put API keys in Framer code.
export const CONVEX_URL = "https://determined-shrimp-764.convex.cloud"

const CLIENT_ID_KEY = "discern.clientId"

// Used when localStorage is unavailable (private window, blocked storage):
// one ID for this page load.
let pageLoadClientId: string | null = null

function randomId(): string {
    try {
        if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID()
    } catch {
        // fall through to the simple ID below
    }
    return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

// A random ID that identifies this browser to Convex (sessions.by_client).
export function getClientId(): string {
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

// ConvexError messages (e.g. "Please enter a valid email address.") arrive on
// error.data; anything else gets a general message.
function readableError(error: unknown): string {
    const data = (error as { data?: unknown } | null)?.data
    if (typeof data === "string" && data.trim() !== "") return data
    return "Sign-up didn’t go through. Check your connection and try again."
}

type Status = "Form" | "Submitting" | "Done"

export function withSignUpFlow(Component: ComponentType<any>): ComponentType {
    return (props) => {
        const [status, setStatus] = useState<Status>("Form")
        const [userName, setUserName] = useState("")
        const [errorMessage, setErrorMessage] = useState("")
        const busyRef = useRef(false)

        async function handleSubmit(event: FormEvent<HTMLElement>) {
            const form = event.target
            if (!(form instanceof HTMLFormElement) || busyRef.current) return
            // No preventDefault: Framer's own submission carries on.
            const data = new FormData(form)
            const name = String(data.get("name") ?? "")
            const email = String(data.get("email") ?? "")

            busyRef.current = true
            setErrorMessage("")
            setStatus("Submitting")
            const client = new ConvexClient(CONVEX_URL)
            try {
                const user = await client.mutation("auth:signIn", {
                    name,
                    email,
                    clientId: getClientId(),
                })
                setUserName(user.name)
                client.close()
                // A real sign-in ends "guest" mode (see DiscernOverrides.tsx).
                try {
                    window.localStorage.removeItem("discern.guest")
                } catch {
                    // storage blocked: nothing to clear
                }
                // Signed in: go to /categories to begin a session (busyRef stays
                // set so a second submit can't run while the page changes).
                window.location.href = "/categories"
            } catch (error) {
                setErrorMessage(readableError(error))
                setStatus("Form")
                busyRef.current = false
                client.close()
            }
        }

        return (
            <div onSubmitCapture={handleSubmit} style={{ display: "contents" }}>
                <Component
                    {...props}
                    variant={status}
                    userName={userName}
                    errorMessage={errorMessage}
                />
            </div>
        )
    }
}

// "Continue as guest" on /signup: sign this browser out and keep it signed out
// (no automatic demo sign-in), then open /archive.
// If Convex can't be reached, the text's own link (/archive) still runs.
export function withContinueAsGuest(Component: ComponentType<any>): ComponentType {
    return (props) => {
        const busyRef = useRef(false)

        function handleClick(event: MouseEvent<HTMLElement>) {
            event.preventDefault()
            event.stopPropagation()
            if (busyRef.current) return
            busyRef.current = true
            // Stay a guest: stops the automatic demo sign-in (DiscernOverrides.tsx).
            try {
                window.localStorage.setItem("discern.guest", "1")
            } catch {
                // storage blocked: the demo sign-in may come back on the next page
            }
            const client = new ConvexClient(CONVEX_URL)
            client
                .mutation("auth:signOut", { clientId: getClientId() })
                .catch((error: unknown) => console.error("sign-out failed:", error))
                .finally(() => {
                    client.close()
                    window.location.href = "/archive/category"
                })
        }

        return (
            <div onClickCapture={handleClick} style={{ display: "contents" }}>
                <Component {...props} />
            </div>
        )
    }
}
