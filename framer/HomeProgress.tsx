// HomeProgress — the count and week sections of the Home page (option G).
// Reads practice:homeSummary from Convex for the person signed in on this
// browser. Read-only: no mutations, no AI calls, no API keys.
import { useEffect, useState, type CSSProperties } from "react"
import { addPropertyControls, ControlType } from "framer"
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

// ---------- Types and copy ----------

interface Summary {
    userName: string
    daysOfPractice: number
    thisWeek: boolean[]
    todayIndex: number
}

type View = { kind: "loading" } | { kind: "error" } | { kind: "ready"; summary: Summary }
type Preview = "live" | "loading" | "empty" | "example" | "error"

const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"]
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
const EMPTY: Summary = { userName: "", daysOfPractice: 0, thisWeek: Array(7).fill(false), todayIndex: 0 }
const EXAMPLE: Summary = {
    userName: "User002",
    daysOfPractice: 17,
    thisWeek: [true, true, false, true, true, true, false],
    todayIndex: 6,
}
// Sample progress shown to a guest (nobody signed in): 2 days, Monday and Tuesday.
// Display only, nothing is saved. People who sign in see their own real count.
const GUEST_DAYS = [true, true, false, false, false, false, false]

// 0 = Monday … 6 = Sunday, in Los Angeles time like practice:homeSummary.
function todayIndexLosAngeles(ms: number): number {
    const name = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "America/Los_Angeles" }).format(ms)
    return Math.max(0, DAY_NAMES.indexOf(name))
}

function guestSummary(now: number): Summary {
    return {
        userName: "",
        daysOfPractice: GUEST_DAYS.filter(Boolean).length,
        thisWeek: GUEST_DAYS,
        todayIndex: todayIndexLosAngeles(now),
    }
}

const ERROR_TEXT = "Your count couldn’t load. Your sessions are still saved."
const REFRESH_MS = 5 * 60 * 1000 // re-ask with a fresh "now" so the week rolls over at midnight

// "Monday, Tuesday and Thursday" (Oxford-free, as in the brief's example)
function listDays(names: string[]): string {
    if (names.length <= 1) return names.join("")
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

function weekLabel(summary: Summary): string {
    const names = DAY_NAMES.filter((_, i) => summary.thisWeek[i])
    if (names.length === 0) return "No practice yet this week."
    return `Practiced ${listDays(names)} this week.`
}

// ---------- Live data ----------

function useHomeSummary(enabled: boolean): View {
    const [view, setView] = useState<View>({ kind: "loading" })
    const [now, setNow] = useState(() => Date.now())

    useEffect(() => {
        if (!enabled) return
        const id = window.setInterval(() => setNow(Date.now()), REFRESH_MS)
        return () => window.clearInterval(id)
    }, [enabled])

    useEffect(() => {
        if (!enabled) return
        const client = new ConvexClient(CONVEX_URL)
        const unsubscribe = client.onUpdate(
            "practice:homeSummary",
            { clientId: getClientId(), now },
            // null = nobody signed in on this browser: show the guest sample
            (result: Summary | null) => setView({ kind: "ready", summary: result ?? guestSummary(now) }),
            () => setView({ kind: "error" })
        )
        return () => {
            unsubscribe()
            client.close()
        }
    }, [enabled, now])

    return view
}

// ---------- Component ----------

interface HomeProgressProps {
    preview: Preview
    inkColor: string
    mutedColor: string
    accentColor: string
    pageColor: string
    borderColor: string
    placeholderColor: string
    style?: CSSProperties
}

/**
 * Home Progress
 *
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 */
export default function HomeProgress(props: HomeProgressProps) {
    const {
        preview = "live",
        inkColor = "#1E1D1F",
        mutedColor = "#5D646A",
        accentColor = "#2A2825",
        pageColor = "#FFFFFF",
        borderColor = "#DDE2E6",
        placeholderColor = "#F6F8F9",
        style,
    } = props

    const isLive = preview === "live"
    const live = useHomeSummary(isLive)
    let view: View
    if (isLive) view = live
    else if (preview === "loading") view = { kind: "loading" }
    else if (preview === "error") view = { kind: "error" }
    else view = { kind: "ready", summary: preview === "empty" ? EMPTY : EXAMPLE }

    // Circles fade in once, 200 ms, only when reduced motion is not requested.
    const [reduceMotion, setReduceMotion] = useState(true)
    const [circlesShown, setCirclesShown] = useState(false)
    useEffect(() => {
        try {
            setReduceMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches)
        } catch {
            setReduceMotion(true)
        }
    }, [])
    useEffect(() => {
        if (view.kind !== "ready" || circlesShown) return
        const id = window.requestAnimationFrame(() => setCirclesShown(true))
        return () => window.cancelAnimationFrame(id)
    }, [view.kind, circlesShown])

    // ---------- Type, matching the Style Guide text styles ----------
    const font = "Inter, system-ui, sans-serif"
    const label: CSSProperties = {
        margin: 0,
        fontSize: 12,
        lineHeight: "16px",
        fontWeight: 500,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        color: mutedColor,
    }
    const display: CSSProperties = {
        margin: 0,
        fontSize: 40,
        lineHeight: "44px",
        fontWeight: 500,
        letterSpacing: "-0.02em",
        color: inkColor,
        fontVariantNumeric: "tabular-nums",
    }
    const body: CSSProperties = { margin: 0, fontSize: 16, lineHeight: "24px", fontWeight: 400, color: mutedColor }
    const caption: CSSProperties = { margin: 0, fontSize: 13, lineHeight: "18px", fontWeight: 400, color: mutedColor }
    const block = (width: number | string, height: number): CSSProperties => ({
        width,
        height,
        borderRadius: 6,
        background: placeholderColor,
    })

    const summary = view.kind === "ready" ? view.summary : null
    const practicedCount = summary ? summary.thisWeek.filter(Boolean).length : 0

    // ---------- Count section ----------
    let countBody
    if (view.kind === "loading") {
        countBody = (
            <>
                <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 44 }} aria-hidden="true">
                    <div style={block(56, 44)} />
                    <div style={block(150, 20)} />
                </div>
                <div style={block(240, 18)} aria-hidden="true" />
            </>
        )
    } else if (view.kind === "error") {
        countBody = <p style={{ ...body, color: inkColor }}>{ERROR_TEXT}</p>
    } else {
        countBody = (
            <>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                    <p style={display}>{summary!.daysOfPractice}</p>
                    <p style={body}>{summary!.daysOfPractice === 1 ? "day with a session" : "days with a session"}</p>
                </div>
                <p style={caption}>A missed day never resets the count.</p>
            </>
        )
    }

    // ---------- Week section ----------
    const weekTitle =
        summary !== null
            ? `This week · ${practicedCount} ${practicedCount === 1 ? "day" : "days"}`
            : "This week"

    function circleStyle(i: number): CSSProperties {
        const practiced = summary!.thisWeek[i]
        const today = i === summary!.todayIndex
        return {
            boxSizing: "border-box",
            width: 36,
            height: 36,
            borderRadius: 999,
            background: practiced ? accentColor : pageColor,
            border: today ? `2px solid ${inkColor}` : `1px solid ${practiced ? accentColor : borderColor}`,
        }
    }

    const weekGrid: CSSProperties = {
        display: "grid",
        gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
        gap: 6,
        opacity: view.kind === "ready" && !circlesShown && !reduceMotion ? 0 : 1,
        transition: reduceMotion ? "none" : "opacity 200ms ease-out",
    }

    let weekBody = null
    if (view.kind !== "error") {
        weekBody = (
            <div
                role={summary ? "img" : undefined}
                aria-label={summary ? weekLabel(summary) : undefined}
                aria-hidden={summary ? undefined : true}
                style={weekGrid}
            >
                {DAY_LETTERS.map((letter, i) => (
                    <div
                        key={i}
                        aria-hidden="true"
                        style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}
                    >
                        <span style={label}>{letter}</span>
                        <div style={summary ? circleStyle(i) : { ...block(36, 36), borderRadius: 999 }} />
                    </div>
                ))}
            </div>
        )
    }

    return (
        <div
            style={{
                ...style,
                width: "100%",
                display: "flex",
                flexDirection: "column",
                gap: 32,
                fontFamily: font,
            }}
            aria-busy={view.kind === "loading" || undefined}
        >
            <section style={{ display: "flex", flexDirection: "column", gap: 6 }} aria-label="Days of practice">
                <h2 style={label}>Days of practice</h2>
                {countBody}
            </section>
            <section style={{ display: "flex", flexDirection: "column", gap: 12 }} aria-label="This week">
                {view.kind === "loading" ? (
                    <div style={block(150, 16)} aria-hidden="true" />
                ) : (
                    <h2 style={label}>{weekTitle}</h2>
                )}
                {weekBody}
            </section>
        </div>
    )
}

addPropertyControls(HomeProgress, {
    preview: {
        type: ControlType.Enum,
        title: "Preview",
        defaultValue: "live",
        options: ["live", "loading", "empty", "example", "error"],
        optionTitles: ["Live", "Loading", "Empty", "Example", "Error"],
        description: "Preview only. Keep on Live in the app.",
    },
    inkColor: { type: ControlType.Color, title: "Ink", defaultValue: "#1E1D1F" },
    mutedColor: { type: ControlType.Color, title: "Ink Muted", defaultValue: "#5D646A" },
    accentColor: { type: ControlType.Color, title: "Accent", defaultValue: "#2A2825" },
    pageColor: { type: ControlType.Color, title: "Surface Page", defaultValue: "#FFFFFF" },
    borderColor: { type: ControlType.Color, title: "Border Subtle", defaultValue: "#DDE2E6" },
    placeholderColor: { type: ControlType.Color, title: "Placeholder", defaultValue: "#F6F8F9" },
})
