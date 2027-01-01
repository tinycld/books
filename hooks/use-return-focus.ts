import { useLayerFocus } from '@tinycld/core/client/ui/overlay/focus'
import { useState } from 'react'
import type { ViewInstance } from 'react-native'

/**
 * A panel beside a list is no layer, and gives the focus back to nothing by itself. This gives it back, at the close,
 * to what had it at the open. Gives the ref of the view around the panel.
 */
export function useReturnFocus(isActive: boolean) {
    const [node, setNode] = useState<ViewInstance | null>(null)
    useLayerFocus({
        isActive,
        container: node as unknown as HTMLElement | null,
        trap: false,
    })
    return setNode
}
