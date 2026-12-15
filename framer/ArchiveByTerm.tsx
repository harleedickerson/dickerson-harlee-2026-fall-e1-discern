// ArchiveByTerm — the Principle sections of the Archive (/archive/terms, and
// "By category" on /archive/category, filtered by the Category property).
// Reads archive:byPrinciple from Convex for the person signed in on this
// browser and shows one section per Principle, each with a horizontal strip
// of piece cards. Read-only: no mutations, no AI calls, no API keys.
// The empty state ("No pieces yet") and the footer are canvas layers on the
// page, shown or hidden by ArchiveOverrides.tsx; this component draws nothing
// when there are no pieces.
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

// ---------- Types ----------

interface Card {
    slug: string
    title: string
    creator?: string
    imageUrl?: string
    answeredAt: number
    responseId: string // the chosen response (archive:chooseResponsesByPiece)
}
interface Section {
    principle: string
    count: number
    pieces: Card[]
}
type View = { kind: "loading" } | { kind: "error" } | { kind: "ready"; sections: Section[] }
type Preview = "live" | "loading" | "error"

const CARD_WIDTH = 120

// ---------- Live data ----------

function useArchive(enabled: boolean, category: string, onePerPiece: boolean): [View, () => void] {
    const [view, setView] = useState<View>({ kind: "loading" })
    const [attempt, setAttempt] = useState(0) // bumped by Try again

    useEffect(() => {
        if (!enabled) return
        setView({ kind: "loading" })
        const client = new ConvexClient(CONVEX_URL)
        const unsubscribe = client.onUpdate(
            "archive:byPrinciple",
            {
                clientId: getClientId(),
                ...(category ? { category } : {}),
                ...(onePerPiece ? { onePerPiece: true } : {}),
            },
            // null = nobody signed in: same as no pieces
            (result: { sections: Section[] } | null) => setView({ kind: "ready", sections: result?.sections ?? [] }),
            () => setView({ kind: "error" })
        )
        return () => {
            unsubscribe()
            client.close()
        }
    }, [enabled, attempt, category, onePerPiece])

    return [view, () => setAttempt((n) => n + 1)]
}

// ---------- Component ----------

interface ArchiveByTermProps {
    preview: Preview
    category: string // "Spaces", "Objects" or "Graphics"; empty shows every category
    showDate: boolean // the answered date under each piece; off on /archive/category
    onePerPiece: boolean // list each piece once, under its main Principle; on for /archive/category
    inkColor: string
    mutedColor: string
    placeholderColor: string
    borderColor: string
    style?: CSSProperties
}

/**
 * Archive By Term
 *
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 */
export default function ArchiveByTerm(props: ArchiveByTermProps) {
    const {
        preview = "live",
        category = "",
        showDate = true,
        onePerPiece = false,
        inkColor = "#1E1D1F",
        mutedColor = "#5D646A",
        placeholderColor = "#F2F7FA",
        borderColor = "#8E969C",
        style,
    } = props

    const isLive = preview === "live"
    const [live, retry] = useArchive(isLive, category, onePerPiece)
    const view: View = isLive ? live : { kind: preview === "loading" ? "loading" : "error" }

    // Type values copied from the Style Guide text styles (code can't use them).
    const sectionHeading: CSSProperties = { margin: 0, fontSize: 18, lineHeight: "24px", fontWeight: 500, color: inkColor }
    const count: CSSProperties = { margin: 0, fontSize: 13, lineHeight: "18px", fontWeight: 400, color: mutedColor }
    const cardTitle: CSSProperties = { margin: 0, fontSize: 13, lineHeight: "18px", fontWeight: 600, color: inkColor }
    const cardMeta: CSSProperties = { margin: 0, fontSize: 12, lineHeight: "16px", fontWeight: 400, color: mutedColor }
    // Style Guide "Label": 12 / 16, Medium, uppercase, 6% letter spacing.
    const cardDate: CSSProperties = {
        display: "block",
        margin: 0,
        fontSize: 12,
        lineHeight: "16px",
        fontWeight: 500,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        whiteSpace: "nowrap",
        color: mutedColor,
    }
    const body: CSSProperties = { margin: 0, fontSize: 16, lineHeight: "24px", fontWeight: 400, color: inkColor }

    const root: CSSProperties = {
        ...style,
        width: "100%",
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        gap: 32,
        fontFamily: "Inter, system-ui, sans-serif",
    }
    // Only the strips scroll sideways; the page never does.
    const strip: CSSProperties = {
        display: "flex",
        gap: 12,
        overflowX: "auto",
        overscrollBehaviorX: "contain",
        scrollbarWidth: "none",
        paddingBottom: 2,
    }
    const square = (extra: CSSProperties = {}): CSSProperties => ({
        width: CARD_WIDTH,
        height: CARD_WIDTH,
        flex: "none",
        borderRadius: 12,
        background: placeholderColor,
        ...extra,
    })

    if (view.kind === "loading") {
        return (
            <div style={root} aria-busy="true" aria-label="Loading your archive">
                {[0, 1, 2].map((s) => (
                    <div key={s} style={{ display: "flex", flexDirection: "column", gap: 12 }} aria-hidden="true">
                        <div style={{ width: 120, height: 20, borderRadius: 6, background: placeholderColor }} />
                        <div style={strip}>
                            {[0, 1, 2].map((c) => (
                                <div key={c} style={square()} />
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        )
    }

    if (view.kind === "error") {
        return (
            <div style={{ ...root, gap: 16 }} role="alert">
                <p style={body}>We could not load your archive.</p>
                <button
                    type="button"
                    onClick={retry}
                    style={{
                        alignSelf: "stretch",
                        height: 48,
                        borderRadius: 999,
                        border: `1px solid ${borderColor}`,
                        background: "transparent",
                        color: inkColor,
                        font: "inherit",
                        fontSize: 16,
                        fontWeight: 500,
                        cursor: "pointer",
                    }}
                >
                    Try again
                </button>
            </div>
        )
    }

    // No pieces at all: the canvas empty state shows instead. No pieces in the
    // chosen category: say so here.
    if (view.sections.length === 0) {
        if (!category) return null
        return (
            <div
                style={{
                    ...root,
                    gap: 4,
                    padding: "16px 20px",
                    borderRadius: 16,
                    border: "1px dashed #DDE2E6",
                    background: placeholderColor,
                    boxSizing: "border-box",
                }}
            >
                <p style={{ ...body, fontWeight: 500 }}>No pieces in {category} yet.</p>
                <p style={cardMeta}>Pieces you answer in a session will appear here.</p>
            </div>
        )
    }

    return (
        <div style={root}>
            {view.sections.map((section) => (
                <section
                    key={section.principle}
                    style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}
                    aria-label={`${section.principle}, ${section.count} ${section.count === 1 ? "piece" : "pieces"}`}
                >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
                        <h2 style={sectionHeading}>{section.principle}</h2>
                        <p style={count}>
                            {section.count} {section.count === 1 ? "piece" : "pieces"}
                        </p>
                    </div>
                    <div style={strip}>
                        {section.pieces.map((card) => (
                            <a
                                key={card.slug}
                                href={`/archive/piece?id=${encodeURIComponent(card.responseId)}`}
                                style={{
                                    width: CARD_WIDTH,
                                    flex: "none",
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: 8,
                                    textDecoration: "none",
                                }}
                            >
                                <div
                                    role="img"
                                    aria-label={card.title}
                                    style={square(
                                        card.imageUrl
                                            ? {
                                                  backgroundImage: `url("${card.imageUrl}")`,
                                                  backgroundSize: "cover",
                                                  backgroundPosition: "center",
                                              }
                                            : {}
                                    )}
                                />
                                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                                    {showDate && (
                                        <time dateTime={formatAnswered(card.answeredAt).iso} style={cardDate}>
                                            {formatAnswered(card.answeredAt).label}
                                        </time>
                                    )}
                                    <p style={cardTitle}>{card.title}</p>
                                </div>
                            </a>
                        ))}
                    </div>
                </section>
            ))}
        </div>
    )
}

addPropertyControls(ArchiveByTerm, {
    preview: {
        type: ControlType.Enum,
        title: "Preview",
        defaultValue: "live",
        options: ["live", "loading", "error"],
        optionTitles: ["Live", "Loading", "Error"],
        description: "Canvas only. Keep on Live; test real states with the seeded test accounts.",
    },
    category: {
        type: ControlType.String,
        title: "Category",
        defaultValue: "",
        placeholder: "All",
        description: "Spaces, Objects or Graphics. Empty shows every category.",
    },
    showDate: {
        type: ControlType.Boolean,
        title: "Date",
        defaultValue: true,
        enabledTitle: "Show",
        disabledTitle: "Hide",
        description: "The answered date under each piece.",
    },
    onePerPiece: {
        type: ControlType.Boolean,
        title: "One per piece",
        defaultValue: false,
        enabledTitle: "Yes",
        disabledTitle: "No",
        description: "Show each piece once, under the Principle with the most bolded Terms.",
    },
    inkColor: { type: ControlType.Color, title: "Ink", defaultValue: "#1E1D1F" },
    mutedColor: { type: ControlType.Color, title: "Ink Muted", defaultValue: "#5D646A" },
    placeholderColor: { type: ControlType.Color, title: "Placeholder", defaultValue: "#F2F7FA" },
    borderColor: { type: ControlType.Color, title: "Border Control", defaultValue: "#8E969C" },
})
