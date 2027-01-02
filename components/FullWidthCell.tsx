// The cell of each item of a FlashList of rows or cards
import { View, type ViewProps } from 'react-native'

const FULL_WIDTH = { width: '100%' as const }

// FlashList gives each item a width in pixels and corrects it a pass after the list changed its width: for that pass a
// row or a card of the old width runs out of the window. The width of the list itself is right at each moment
export function FullWidthCell({ style, ...props }: ViewProps) {
    return <View {...props} style={[style, FULL_WIDTH]} />
}
