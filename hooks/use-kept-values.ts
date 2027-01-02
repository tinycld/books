// When the typed text of a form is copied to the kept forms. A copy reads all lines, so it does not run at each key:
// it runs after a pause, at a blur, when the form goes and when the app goes to the background
import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

const KEEP_DELAY_MS = 400

export function useKeptValues(keep: () => void) {
    // True from a key until the copy. The way out asks during that time
    const [isTyped, setTyped] = useState(false)
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const latest = useRef(keep)
    latest.current = keep

    const [kept] = useState(() => {
        const stop = () => {
            if (timer.current !== null) clearTimeout(timer.current)
            timer.current = null
            setTyped(false)
        }
        const now = () => {
            stop()
            latest.current()
        }
        /** The copy that waits, at once */
        const flush = () => {
            if (timer.current !== null) now()
        }
        const later = () => {
            setTyped(true)
            if (timer.current !== null) clearTimeout(timer.current)
            timer.current = setTimeout(now, KEEP_DELAY_MS)
        }
        return { now, flush, later, stop }
    })

    useEffect(() => {
        const state = AppState.addEventListener('change', next => {
            if (next !== 'active') kept.flush()
        })
        return () => {
            state.remove()
            kept.flush()
        }
    }, [kept])

    return { isTyped, ...kept }
}
