import type { ComponentType } from 'react'
import { BookScope } from './BookScope'

// Core's form builder draws Books fields in core Settings, outside any book; inside a
// Books screen BookScope passes the screen's book through.
export function withBookScope<P extends object>(Component: ComponentType<P>) {
    return function InBook(props: P) {
        return (
            <BookScope>
                <Component {...props} />
            </BookScope>
        )
    }
}
