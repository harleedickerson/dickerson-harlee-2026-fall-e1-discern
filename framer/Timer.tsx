// Timer — session countdown for Discern.
// Shows a label, the time left, and a bar whose fill shrinks as time runs out.
// States: Waiting (not started), Running, LastMinute (60 seconds or less),
// Ended (time is up). Counts from the clock, so it stays accurate in a
// background tab. No API keys and no network calls.
import { useEffect, useRef, useState, type CSSProperties } from "react"
import { addPropertyControls, ControlType } from "framer"

type TimerState = "waiting" | "running" | "lastMinute" | "ended"
type Preview = "live" | TimerState

interface TimerProps {
    durationSeconds: number
    autoStart: boolean
    lastMinuteSeconds: number
    preview: Preview
    label: string
    lastMinuteLabel: string
    endedLabel: string
    trackColor: string
    fillColor: string
    textColor: string
    mutedColor: string
    onEnd?: () => void
    // Optional end time (ms since epoch). When set, the countdown runs to this
    // moment instead of starting fresh on page load, so a session's timer carries
    // across pieces. When unset, the timer behaves exactly as before.
    endsAt?: number
    style?: CSSProperties
}

// 192 -> "3:12"
function formatTime(totalSeconds: number): string {
    const seconds = Math.max(0, Math.ceil(totalSeconds))
    const minutes = Math.floor(seconds / 60)
    return `${minutes}:${String(seconds % 60).padStart(2, "0")}`
}

// Seconds left shown for each Preview state.
function previewSecondsLeft(preview: TimerState, duration: number, lastMinute: number): number {
    if (preview === "waiting") return duration
    if (preview === "running") return Math.round(duration * 0.64)
    if (preview === "lastMinute") return Math.min(lastMinute, 42)
    return 0
}

/**
 * Timer
 *
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 */
export default function Timer(props: TimerProps) {
    const {
        durationSeconds = 300,
        autoStart = true,
        lastMinuteSeconds = 60,
        preview = "live",
        label = "Session time",
        lastMinuteLabel = "Last minute",
        endedLabel = "Time’s up",
        trackColor = "#F2F7FA",
        fillColor = "#2A2825",
        textColor = "#1E1D1F",
        mutedColor = "#5D646A",
        onEnd,
        endsAt,
        style,
    } = props

    const isLive = preview === "live"
    const [secondsLeft, setSecondsLeft] = useState(durationSeconds)
    const [started, setStarted] = useState(false)
    const endsAtRef = useRef<number | null>(null)
    const endedRef = useRef(false)

    // Start (or restart when the duration changes) on the live page.
    useEffect(() => {
        if (!isLive) return
        endedRef.current = false
        setSecondsLeft(durationSeconds)
        if (!autoStart) {
            setStarted(false)
            endsAtRef.current = null
            return
        }
        setStarted(true)
        endsAtRef.current = typeof endsAt === "number" && endsAt > 0 ? endsAt : Date.now() + durationSeconds * 1000
        const tick = () => {
            if (endsAtRef.current === null) return
            const left = (endsAtRef.current - Date.now()) / 1000
            setSecondsLeft(Math.max(0, left))
            if (left <= 0 && !endedRef.current) {
                endedRef.current = true
                onEnd?.()
            }
        }
        tick()
        const id = window.setInterval(tick, 250)
        return () => window.clearInterval(id)
    }, [isLive, autoStart, durationSeconds, endsAt])

    // What to show: live values, or a fixed example for the Preview setting.
    const shownSeconds = isLive ? secondsLeft : previewSecondsLeft(preview, durationSeconds, lastMinuteSeconds)
    let state: TimerState
    if (!isLive) state = preview
    else if (!started) state = "waiting"
    else if (shownSeconds <= 0) state = "ended"
    else if (shownSeconds <= lastMinuteSeconds) state = "lastMinute"
    else state = "running"

    const fraction = durationSeconds > 0 ? Math.min(1, Math.max(0, shownSeconds / durationSeconds)) : 0
    const urgent = state === "lastMinute" || state === "ended"
    const shownLabel = state === "lastMinute" ? lastMinuteLabel : state === "ended" ? endedLabel : label

    // Label: 12 / 16, Medium, uppercase, 6% letter spacing (Style Guide "Label").
    const labelStyle: CSSProperties = {
        margin: 0,
        fontSize: 12,
        lineHeight: "16px",
        fontWeight: 500,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        color: urgent ? textColor : mutedColor,
    }

    // Time: 13 / 18 (Caption size), tabular numbers so digits don't jump.
    const timeStyle: CSSProperties = {
        margin: 0,
        fontSize: 13,
        lineHeight: "18px",
        fontWeight: urgent ? 600 : 500,
        fontVariantNumeric: "tabular-nums",
        color: textColor,
    }

    return (
        <div
            role="timer"
            aria-label={`${shownLabel}: ${formatTime(shownSeconds)} left`}
            style={{
                ...style,
                width: "100%",
                display: "flex",
                flexDirection: "column",
                gap: 10,
                fontFamily: "Inter, system-ui, sans-serif",
            }}
        >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
                <p style={labelStyle}>{shownLabel}</p>
                <p style={timeStyle} aria-live={urgent ? "polite" : "off"}>
                    {formatTime(shownSeconds)}
                </p>
            </div>
            <div
                style={{ position: "relative", height: 4, borderRadius: 999, background: trackColor, overflow: "hidden" }}
            >
                <div
                    style={{
                        position: "absolute",
                        top: 0,
                        right: 0,
                        bottom: 0,
                        width: `${fraction * 100}%`,
                        borderRadius: 999,
                        background: fillColor,
                        transition: isLive ? "width 0.25s linear" : "none",
                    }}
                />
            </div>
        </div>
    )
}

addPropertyControls(Timer, {
    preview: {
        type: ControlType.Enum,
        title: "Preview",
        defaultValue: "live",
        options: ["live", "waiting", "running", "lastMinute", "ended"],
        optionTitles: ["Live", "Waiting", "Running", "Last minute", "Ended"],
        description: "Preview only. Keep on Live in the app.",
    },
    durationSeconds: {
        type: ControlType.Number,
        title: "Duration (s)",
        defaultValue: 300,
        min: 10,
        max: 3600,
        step: 10,
        displayStepper: true,
    },
    autoStart: {
        type: ControlType.Boolean,
        title: "Auto Start",
        defaultValue: true,
        description: "Off shows Waiting until the page restarts it.",
    },
    lastMinuteSeconds: {
        type: ControlType.Number,
        title: "Last Minute (s)",
        defaultValue: 60,
        min: 5,
        max: 600,
        step: 5,
        displayStepper: true,
    },
    label: { type: ControlType.String, title: "Label", defaultValue: "Session time" },
    lastMinuteLabel: { type: ControlType.String, title: "Last Minute Label", defaultValue: "Last minute" },
    endedLabel: { type: ControlType.String, title: "Ended Label", defaultValue: "Time’s up" },
    trackColor: { type: ControlType.Color, title: "Track", defaultValue: "#F2F7FA" },
    fillColor: { type: ControlType.Color, title: "Fill", defaultValue: "#2A2825" },
    textColor: { type: ControlType.Color, title: "Text", defaultValue: "#1E1D1F" },
    mutedColor: { type: ControlType.Color, title: "Muted", defaultValue: "#5D646A" },
    onEnd: { type: ControlType.EventHandler, title: "On End" },
})
