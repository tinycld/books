import { OrgLogo } from '@tinycld/core/components/OrgLogo'
import { Image } from 'expo-image'
import { View } from 'react-native'
import { type PublicLogo, usePublicLogo } from '../../hooks/usePublicLogo'
import type { PublicPageKind } from '../../lib/public-page'

// A book logo has no crop, so it shows whole; the organization logo keeps its crop.
function LogoMark({ kind, logo }: { kind: PublicPageKind; logo: PublicLogo }) {
    if (logo.kind === 'book') {
        return (
            <Image
                testID={`${kind}-public-logo`}
                source={{ uri: logo.url }}
                contentFit="contain"
                style={{ width: 160, height: 48 }}
            />
        )
    }
    if (logo.kind === 'org') return <OrgLogo org={logo.org} size={48} />
    return null
}

// Above the business name: the book's logo, else the organization's, else nothing.
export function PublicBookLogo({ kind, token }: { kind: PublicPageKind; token: string }) {
    const logo = usePublicLogo(kind, token)
    if (logo.kind === 'none') return null
    return (
        <View className="items-center">
            <LogoMark kind={kind} logo={logo} />
        </View>
    )
}
