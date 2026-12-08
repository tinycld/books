import { Image } from 'expo-image'
import { View } from 'react-native'
import { usePublicBookLogo } from '../../hooks/usePublicBookLogo'
import type { PublicPageKind } from '../../lib/public-page'

// The logo the document's PDF prints (the book's, else the organization's), above the
// business name. Nothing when neither is set.
export function PublicBookLogo({ kind, token }: { kind: PublicPageKind; token: string }) {
    const url = usePublicBookLogo(kind, token)
    if (!url) return null
    return (
        <View className="items-center">
            <Image
                testID={`${kind}-public-logo`}
                source={{ uri: url }}
                contentFit="contain"
                style={{ width: 160, height: 48 }}
            />
        </View>
    )
}
