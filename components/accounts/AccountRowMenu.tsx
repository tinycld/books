import { openPage } from '@tinycld/core/client/lib/open-page'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Menu } from '@tinycld/core/client/ui/menu'
import { EllipsisVertical } from 'lucide-react-native'
import { type GestureResponderEvent, Pressable } from 'react-native'
import type { Account } from '../../hooks/use-accounts'
import { useBookHref } from '../../hooks/use-book'
import { ACCOUNT_SCREEN_LINKS } from '../../lib/account-links'
import { useAccountsUiStore } from '../../stores/accounts-ui-store'

const stopPress = (event: GestureResponderEvent) => event.stopPropagation()

interface AccountRowMenuProps {
    account: Account
    isVisible: boolean
    isWorking: boolean
    onSetInactive: (ids: string[], inactive: boolean) => void
    /** Before the dialog opens: the screen drops the error of an earlier change */
    onDelete: () => void
}

export function AccountRowMenu({
    account,
    isVisible,
    isWorking,
    onSetInactive,
    onDelete,
}: AccountRowMenuProps) {
    const color = useThemeColor('muted-foreground')
    const href = useBookHref()
    const openEdit = useAccountsUiStore(s => s.openEdit)
    const openNew = useAccountsUiStore(s => s.openNew)
    const askDelete = useAccountsUiStore(s => s.askDelete)
    if (!isVisible) return null
    const trigger = (
        <Pressable
            testID={`account-menu-${account.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Actions for ${account.name}`}
            className="size-11 items-center justify-center rounded-md hover:bg-accent"
        >
            <EllipsisVertical size={16} color={color} />
        </Pressable>
    )
    const links = ACCOUNT_SCREEN_LINKS.map(link => (
        <Menu.Item
            key={link.label}
            label={link.label}
            onSelect={() => openPage(href(link.path(account.id)))}
        />
    ))
    const toggle = account.inactive ? 'Make active' : 'Make inactive'
    return (
        // The menu is portalled, but React still gives its presses to the row, which would open the account
        <Pressable accessible={false} focusable={false} tabIndex={-1} onPress={stopPress}>
            <Menu trigger={trigger} title={account.name} placement="bottom-end">
                <Menu.Item label="Edit" onSelect={() => openEdit(account.id)} />
                {links}
                <Menu.Item
                    label="New entry"
                    onSelect={() => openPage(href(`entries/new?from=${account.id}`))}
                />
                <Menu.Item label="Add sub-account" onSelect={() => openNew(account.id)} />
                <Menu.Item
                    label={toggle}
                    isDisabled={isWorking}
                    onSelect={() => onSetInactive([account.id], !account.inactive)}
                />
                <Menu.Item
                    label="Delete"
                    isDestructive
                    isDisabled={isWorking}
                    onSelect={() => {
                        onDelete()
                        askDelete(account.id)
                    }}
                />
            </Menu>
        </Pressable>
    )
}
