// PromptOverrides — picks which General prompt a session turn shows.
//   withPromptForTurn: on the Prompt Slot instance inside the Prompts collection
//     list in Piece. The list shows the General prompts sorted by Slug; each
//     slot knows its position (Index, from 1) and the list size (Count).
//     The session's 1st piece shows prompt 1 ("What do you notice first?"),
//     the 2nd piece prompt 2, the 3rd prompt 3, then it loops. The prompt stays
//     for the whole turn. The turn is this piece's position in the session,
//     remembered per tab (sessionStorage), so a reload keeps the same prompt.
import type { ComponentType } from "react"
import { useEffect, useState } from "react"
import { RenderTarget } from "framer"

const TURNS_KEY = "discern.promptTurns."

// Position (from 0) of this piece in the current session.
function currentTurn(): number {
    try {
        const params = new URLSearchParams(window.location.search)
        const session = params.get("session")
        const slug = window.location.pathname.replace(/\/$/, "").split("/").pop() || ""
        if (!session || !slug) return 0
        const key = TURNS_KEY + session
        let seen: string[] = []
        try {
            seen = JSON.parse(window.sessionStorage.getItem(key) || "[]")
        } catch {
            seen = []
        }
        let turn = seen.indexOf(slug)
        if (turn === -1) {
            seen.push(slug)
            turn = seen.length - 1
            try {
                window.sessionStorage.setItem(key, JSON.stringify(seen))
            } catch {
                // storage blocked: this turn still gets a prompt, it just isn't remembered
            }
        }
        return turn
    } catch {
        return 0
    }
}

export function withPromptForTurn(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        // Framer passes Prompt Slot's variables by ID: JOCB2j9TI is Index,
        // og3__AtqE is Count (see the Prompt Slot component).
        const index = Number(props.JOCB2j9TI ?? props.index)
        const count = Number(props.og3__AtqE ?? props.count)
        const [turn, setTurn] = useState<number | null>(null)

        useEffect(() => setTurn(currentTurn()), [])

        // In the Framer editor, show the first prompt so the layout is visible.
        if (RenderTarget.current() === RenderTarget.canvas) {
            return index === 1 ? <Component {...props} /> : null
        }
        // Wait until the turn is known so the wrong prompt never flashes. If the
        // position is missing, show nothing rather than every prompt at once.
        if (turn === null || !(index >= 1) || !(count >= 1)) return null
        return (turn % count) + 1 === index ? <Component {...props} /> : null
    }
}
