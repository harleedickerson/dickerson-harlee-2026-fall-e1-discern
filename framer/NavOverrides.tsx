// NavOverrides — header navigation states.
//   withArchiveActive: on the Archive NavLink inside the NavBar component.
//     Shows the "On" (underlined) variant on /archive and on every route
//     under it, such as /archive/date. Elsewhere the link keeps its own
//     variant ("Auto"), which underlines only on the exact page it points to.
import type { ComponentType } from "react"
// @ts-ignore
import { useRouter } from "framer"

// "/archive", "/archive/" and "/archive/<anything>"; not "/archived".
function isArchivePath(pathname: string): boolean {
    const path = pathname.replace(/\/+$/, "") || "/"
    return path === "/archive" || path.startsWith("/archive/")
}

// The current page's path. Framer's router re-renders the header on every
// page change, so this stays right even though the header itself persists.
function useCurrentPath(): string {
    const router = useRouter ? useRouter() : null
    const route = router && router.routes && router.currentRouteId ? router.routes[router.currentRouteId] : null
    if (route && typeof route.path === "string") return route.path
    return typeof window !== "undefined" ? window.location.pathname : ""
}

export function withArchiveActive(Component: ComponentType<any>): ComponentType {
    return (props: any) => {
        const path = useCurrentPath()
        return <Component {...props} variant={isArchivePath(path) ? "On" : props.variant} />
    }
}
