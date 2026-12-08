import { Button, ButtonText, ServerActionButton } from '@tinycld/core/ui/button'
import { Image } from 'expo-image'
import { View } from 'react-native'
import { useBookLogo } from '../../hooks/useBookLogo'
import type { BooksSettings } from '../../types'
import { FieldNote, SectionCard } from './SectionCard'

const FALLBACK_NOTE = 'PDFs and emails use the organization logo.'

// While the file token loads there is a logo but no URL yet: neither the image nor the note.
function LogoImage({ hasLogo, url }: { hasLogo: boolean; url: string | null }) {
    if (!hasLogo) return <FieldNote text={FALLBACK_NOTE} testID="books-settings-logo-fallback" />
    if (!url) return null
    return (
        <Image
            testID="books-settings-logo-image"
            source={{ uri: url }}
            contentFit="contain"
            contentPosition="left"
            style={{ width: 160, height: 80 }}
        />
    )
}

function RemoveButton({
    isVisible,
    isDisabled,
    onPress,
}: {
    isVisible: boolean
    isDisabled: boolean
    onPress: () => void
}) {
    if (!isVisible) return null
    return (
        <ServerActionButton
            testID="books-settings-logo-remove"
            variant="outline"
            isDisabled={isDisabled}
            onPress={onPress}
        >
            <ButtonText>Remove</ButtonText>
        </ServerActionButton>
    )
}

function LogoActions({
    isVisible,
    logo,
}: {
    isVisible: boolean
    logo: ReturnType<typeof useBookLogo>
}) {
    if (!isVisible) return null
    return (
        <View className="flex-row gap-2">
            <Button
                testID="books-settings-logo-upload"
                variant="outline"
                isDisabled={logo.isBusy}
                onPress={logo.upload}
            >
                <ButtonText>Upload logo</ButtonText>
            </Button>
            <RemoveButton isVisible={logo.hasLogo} isDisabled={logo.isBusy} onPress={logo.remove} />
        </View>
    )
}

// Every reader sees the book's logo; only an admin, who may edit the settings row, changes it.
export function BookLogoCard({ settings, canEdit }: { settings: BooksSettings; canEdit: boolean }) {
    const logo = useBookLogo(settings)
    return (
        <SectionCard title="Logo">
            <View className="gap-3 py-3">
                <LogoImage hasLogo={logo.hasLogo} url={logo.logoUrl} />
                <LogoActions isVisible={canEdit} logo={logo} />
            </View>
        </SectionCard>
    )
}
