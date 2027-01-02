// The time now, and a new render at the next of the given times
import { useEffect, useState } from 'react'

// The longest time that `setTimeout` takes
const MOST_MS = 2 ** 31 - 1

export function useNow(times: readonly number[]): number {
    const [, setTicks] = useState(0)
    const now = Date.now()
    const ahead = times.filter(time => time > now)
    const next = ahead.length === 0 ? null : Math.min(...ahead)
    useEffect(() => {
        if (next === null) return
        const timer = setTimeout(
            () => setTicks(ticks => ticks + 1),
            Math.min(next - Date.now(), MOST_MS)
        )
        return () => clearTimeout(timer)
    }, [next])
    return now
}
