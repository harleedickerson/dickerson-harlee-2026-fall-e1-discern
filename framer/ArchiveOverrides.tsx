// ArchiveOverrides — show or hide /archive canvas layers based on the
// signed-in person's archive (archive:byPrinciple).
//   withArchiveEmptyOnly: the "No pieces yet" block. Shown only once the data
//     has loaded and there are no pieces (or nobody is signed in).
//   withArchivePiecesOnly: the Footer CTA. Shown only when there is at least
//     one piece. Hidden while loading and on error.
//   withForwardToArchive: on the /archive page's content. Sends anyone who
//     opens /archive to /archive/category, the designed Archive. The Principle
//     view itself lives at /archive/terms.
// Both share one Convex subscription. Read-only. No API keys.
import type { ComponentType } from "react"
import { useEffect, useLayoutEffect, useState } from "react"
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

// ---------- One shared subscription ----------

// "loading" until the first answer, then the number of term sections.
type Status = { kind: "loading" } | { kind: "error" } | { kind: "ready"; sectionCount: number }

let current: Status = { kind: "loading" }
const listeners = new Set<(s: Status) => void>()
let stop: (() => void) | null = null

function subscribe(listener: (s: Status) => void): () => void {
    listeners.add(listener)
    listener(current)
    if (!stop) {
        const client = new ConvexClient(CONVEX_URL)
        const publish = (next: Status) => {
            current = next
            listeners.forEach((l) => l(next))
        }
        const unsubscribe = client.onUpdate(
            "archive:byPrinciple",
            { clientId: getClientId() },
            (result: { sections: unknown[] } | null) =>
                publish({ kind: "ready", sectionCount: result?.sections.length ?? 0 }),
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

function useArchiveStatus(): Status {
    const [status, setStatus] = useState<Status>(current)
    useEffect(() => subscribe(setStatus), [])
    return status
}

// ---------- Overrides ----------

export function withArchiveEmptyOnly(Component: ComponentType<any>): ComponentType {
    return (props) => {
        const status = useArchiveStatus()
        if (status.kind !== "ready" || status.sectionCount > 0) return null
        return <Component {...props} />
    }
}

export function withArchivePiecesOnly(Component: ComponentType<any>): ComponentType {
    return (props) => {
        const status = useArchiveStatus()
        if (status.kind !== "ready" || status.sectionCount === 0) return null
        return <Component {...props} />
    }
}

// On the /archive page's content: forwards to /archive/category before the page
// shows, keeping any ?query. The Principle view is at /archive/terms.
export function withForwardToArchive(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        useLayoutEffect(() => {
            try {
                window.location.replace("/archive/category" + window.location.search)
            } catch {
                // no window (canvas thumbnails)
            }
        }, [])
        return null
    }
}
