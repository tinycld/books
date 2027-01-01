import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { SidebarItem } from '@tinycld/core/client/components/sidebar-primitives'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useNavigateBack } from '@tinycld/core/client/lib/use-navigate-back'
import { Button } from '@tinycld/core/client/ui/button'
import { ArrowLeft } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { useBookHref } from '../../hooks/use-book'
import { useBookAccess } from '../../hooks/use-book-access'
import { canOpenSection, SECTIONS, type SectionId } from '../../lib/settings-sections'
import { AccessSection } from '../access/AccessSection'
import { BookPage } from '../book/BookPage'
import { BooksSection } from '../book/BooksSection'
import { OpenSidebarButton } from '../book/OpenSidebarButton'

type Section = (typeof SECTIONS)[number]

interface SectionsProps {
    isVisible: boolean
    sections: Section[]
    openId: SectionId | undefined
    onOpen: (id: SectionId) => void
}

function SectionRail({ isVisible, sections, openId, onOpen }: SectionsProps) {
    if (!isVisible) return null
    const items = sections.map(section => (
        <SidebarItem
            key={section.id}
            label={section.label}
            isActive={section.id === openId}
            onPress={() => onOpen(section.id)}
            testID={`books-settings-section-${section.id}`}
        />
    ))
    return (
        <View className="w-60 gap-1 border-r border-border bg-surface-secondary p-3">{items}</View>
    )
}

function SectionRows({ isVisible, sections, onOpen }: Omit<SectionsProps, 'openId'>) {
    if (!isVisible) return null
    const rows = sections.map(section => (
        <Pressable
            key={section.id}
            testID={`books-settings-section-${section.id}`}
            accessibilityRole="link"
            onPress={() => onOpen(section.id)}
            className="min-h-14 rounded-md border border-border p-3 hover:bg-accent"
        >
            <Text className="text-sm font-semibold text-foreground">{section.label}</Text>
            <Text className="text-xs text-muted-foreground">{section.summary}</Text>
        </Pressable>
    ))
    return <View className="gap-2">{rows}</View>
}

function SectionBody({ id }: { id: SectionId | undefined }) {
    if (id === 'access') return <AccessSection />
    if (id === 'books') return <BooksSection />
    return null
}

function BackButton({ onPress }: { onPress: () => void }) {
    const color = useThemeColor('foreground')
    return (
        <Button
            variant="ghost"
            size="icon"
            testID="books-settings-back"
            accessibilityLabel="Back to settings"
            onPress={onPress}
        >
            <ArrowLeft size={18} color={color} />
        </Button>
    )
}

function useSettingsShell(section: SectionId | undefined) {
    const access = useBookAccess()
    const isWide = useBreakpoint() !== 'mobile'
    const href = useBookHref()
    const back = useNavigateBack(() => href('settings'))
    const sections = SECTIONS.filter(s => canOpenSection(s.id, access))
    // A wide window always shows one section beside the list
    const openId = section ?? (isWide ? sections[0]?.id : undefined)
    return {
        isLoading: access.isLoading,
        isWide,
        sections,
        openId,
        title: SECTIONS.find(s => s.id === openId)?.label ?? 'Settings',
        back,
        // A press of the open section must not mount it again: a form in it would lose its text
        open: (id: SectionId) => {
            if (id === openId) return
            openPage(href(`settings/${id}`), { action: isWide ? 'replace' : 'push' })
        },
    }
}

/** The settings of a book: the list and one section side by side, or on a phone the list and then the section. */
export function SettingsShell({ section }: { section?: SectionId }) {
    const { isLoading, isWide, sections, openId, title, back, open } = useSettingsShell(section)
    if (isLoading) return <LoadingState />
    const hasBack = !isWide && openId !== undefined
    return (
        <View className="flex-1 flex-row bg-background" testID="books-settings">
            <SectionRail isVisible={isWide} sections={sections} openId={openId} onOpen={open} />
            <View className="flex-1">
                <BookPage
                    title={title}
                    leading={hasBack ? <BackButton onPress={back} /> : <OpenSidebarButton />}
                >
                    <SectionRows
                        isVisible={openId === undefined}
                        sections={sections}
                        onOpen={open}
                    />
                    <SectionBody id={openId} />
                </BookPage>
            </View>
        </View>
    )
}
