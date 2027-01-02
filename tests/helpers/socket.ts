// What a spec does to the socket of its page: no user can cause a refused or a late answer from the screen
import type { login } from '@tinycld/core/e2e-helpers'

type Page = Parameters<typeof login>[0]

interface Frame {
    t: string
    id?: string
    name?: string
    collection?: string
    limit?: number
    search?: unknown
    where?: unknown
    keys?: unknown
}

const refusal = { code: 'forbidden', message: 'no' }

/**
 * Holds or refuses the answers of `books.registerStart` from the call of `hold` or `refuse` to the call of `pass`. Call
 * it before the page loads the app.
 */
export async function controlSums(page: Page) {
    let mode: 'pass' | 'hold' | 'refuse' = 'pass'
    const calls = new Set<string>()
    const held: string[] = []
    let deliver = (_message: string) => {}
    await page.routeWebSocket('**/ws', socket => {
        const server = socket.connectToServer()
        deliver = message => socket.send(message)
        socket.onMessage(message => {
            const frame = JSON.parse(String(message)) as Frame
            if (frame.t === 'call' && frame.name === 'books.registerStart') {
                calls.add(String(frame.id))
            }
            server.send(message)
        })
        server.onMessage(message => {
            const { t, id = '' } = JSON.parse(String(message)) as Frame
            const isSums = t === 'callResult' && calls.has(id)
            if (!isSums || mode === 'pass') socket.send(message)
            else if (mode === 'hold') held.push(String(message))
            else socket.send(JSON.stringify({ t, id, ok: false, error: refusal }))
        })
    })
    return {
        hold: () => {
            mode = 'hold'
        },
        refuse: () => {
            mode = 'refuse'
        },
        pass: () => {
            mode = 'pass'
            for (const message of held.splice(0)) deliver(message)
        },
        held: () => held.length,
    }
}

/** Refuses each subscription that `isRefused` takes, until `pass`. Call it before the page loads the app. */
export async function refuseSubs(page: Page, isRefused: (frame: Frame) => boolean) {
    let isOn = true
    let count = 0
    await page.routeWebSocket('**/ws', socket => {
        const server = socket.connectToServer()
        socket.onMessage(message => {
            const frame = JSON.parse(String(message)) as Frame
            if (!isOn || frame.t !== 'sub' || !isRefused(frame)) return server.send(message)
            count += 1
            socket.send(JSON.stringify({ t: 'error', id: frame.id, ...refusal }))
        })
    })
    return {
        pass: () => {
            isOn = false
        },
        refused: () => count,
    }
}

/** Keeps back each subscription that `isHeld` takes, until `release`. Call it before the page loads the app. */
export async function holdSubs(page: Page, isHeld: (frame: Frame) => boolean) {
    let isOn = true
    const held: (() => void)[] = []
    await page.routeWebSocket('**/ws', socket => {
        const server = socket.connectToServer()
        socket.onMessage(message => {
            const frame = JSON.parse(String(message)) as Frame
            if (!isOn || frame.t !== 'sub' || !isHeld(frame)) return server.send(message)
            held.push(() => server.send(message))
        })
    })
    return {
        release: () => {
            isOn = false
            for (const send of held.splice(0)) send()
        },
        held: () => held.length,
    }
}
