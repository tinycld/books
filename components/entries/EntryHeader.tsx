// The top of the form and of the page of an entry

import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { PageHeading } from '@tinycld/core/client/components/PageHeading'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { ArrowLeft } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { OpenSidebarButton } from '../book/OpenSidebarButton'

export interface BackTarget {
    label: string
    go: () => void
}

interface EntryHeaderProps {
    title: string
    back: BackTarget
    badge: ReactNode
    /** The amount at the right */
    total?: ReactNode
    menu?: ReactNode
    children?: ReactNode
}

export function EntryHeader({ title, back, badge, total, menu, children }: EntryHeaderProps) {
    const color = useThemeColor('muted-foreground')
    return (
        <View className="gap-1 border-b border-border px-4 pb-3 pt-2">
            <DocumentTitle pkg="Books" title={title} />
            <View className="flex-row items-center gap-2">
                <OpenSidebarButton />
                <Pressable
                    testID="entry-back"
                    accessibilityRole="link"
                    onPress={back.go}
                    className="min-h-11 flex-row items-center gap-1"
                >
                    <ArrowLeft size={16} color={color} />
                    <Text className="text-sm text-muted-foreground">{back.label}</Text>
                </Pressable>
                <View className="flex-1" />
                <HelpIcon topic="books:journal-entries" />
                {menu}
            </View>
            <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <View className="min-w-0 shrink flex-row items-center gap-2">
                    <View testID="entry-title" className="min-w-0 shrink">
                        <PageHeading className="text-xl font-semibold text-foreground">
                            {title}
                        </PageHeading>
                    </View>
                    <View testID="entry-badge" className="shrink-0">
                        {badge}
                    </View>
                </View>
                {total}
            </View>
            {children}
        </View>
    )
}
