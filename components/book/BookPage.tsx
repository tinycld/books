import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { PageHeading } from '@tinycld/core/client/components/PageHeading'
import type { ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { OpenSidebarButton } from './OpenSidebarButton'

/** The frame of a screen of a book. */
export function BookPage({
    title,
    leading = <OpenSidebarButton />,
    children,
}: {
    title: string
    /** Before the title */
    leading?: ReactNode
    children?: ReactNode
}) {
    return (
        <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-4 p-4">
            <DocumentTitle pkg="Books" title={title} />
            <View className="flex-row items-center gap-2">
                {leading}
                <PageHeading className="text-lg font-semibold text-foreground">{title}</PageHeading>
            </View>
            {children}
        </ScrollView>
    )
}
