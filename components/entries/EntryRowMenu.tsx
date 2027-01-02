import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Menu } from '@tinycld/core/client/ui/menu'
import { EllipsisVertical } from 'lucide-react-native'
import { useState } from 'react'
import { type GestureResponderEvent, Pressable } from 'react-native'
import { useBookHref } from '../../hooks/use-book'
import schema from '../../schema'
import type { EntryActionId } from '../../shared/entry-actions'
import { useEntriesUiStore } from '../../stores/entries-ui-store'

const stopPress = (event: GestureResponderEvent) => event.stopPropagation()

const LABELS: Record<EntryActionId, string> = {
    open: 'Open',
    edit: 'Edit',
    reverse: 'Reverse',
    void: 'Void',
    delete: 'Delete',
}

interface EntryRowMenuProps {
    entryId: string
    title: string
    actions: EntryActionId[]
}

export function EntryRowMenu({ entryId, title, actions }: EntryRowMenuProps) {
    const color = useThemeColor('muted-foreground')
    const href = useBookHref()
    const openDialog = useEntriesUiStore(s => s.openDialog)
    const [isOpen, setOpen] = useState(false)
    // The list gives its rows before it has read their reversals, so the open menu asks for itself
    const entries = usePackage('books').collection(schema.journal_entries)
    const canReverse = isOpen && actions.includes('reverse')
    const reversals = useLiveQuery({
        queryKey: ['books-entry-reversals', entryId],
        query: q =>
            canReverse ? q.from({ e: entries }).where(({ e }) => eq(e.reverses, entryId)) : null,
    })
    const isUnreversed =
        canReverse && reversals.isReady && !reversals.data?.some(row => row.status === 'posted')
    const offered = actions.filter(action => action !== 'reverse' || isUnreversed)
    const run = (action: EntryActionId) => {
        if (action === 'open') openPage(href(`entries/${entryId}`))
        else if (action === 'edit') openPage(href(`entries/new?replacesId=${entryId}`))
        else openDialog(action, entryId)
    }
    const items = offered.map(action => (
        <Menu.Item
            key={action}
            testID={`entries-menu-${action}`}
            label={LABELS[action]}
            isDestructive={action === 'void' || action === 'delete'}
            onSelect={() => run(action)}
        />
    ))
    const trigger = (
        <Pressable
            testID={`entries-row-menu-${entryId}`}
            accessibilityRole="button"
            accessibilityLabel="Entry actions"
            className="size-11 items-center justify-center rounded-md hover:bg-accent"
        >
            <EllipsisVertical size={16} color={color} />
        </Pressable>
    )
    return (
        // The menu is portalled, but React still gives its presses to the row, which would open the entry
        <Pressable accessible={false} focusable={false} tabIndex={-1} onPress={stopPress}>
            <Menu trigger={trigger} title={title} placement="bottom-end" onOpenChange={setOpen}>
                {items}
            </Menu>
        </Pressable>
    )
}
