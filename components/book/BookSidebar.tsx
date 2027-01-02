import {
    SidebarItem,
    SidebarNav,
    SidebarSlot,
} from '@tinycld/core/client/components/sidebar-primitives'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useUrl } from '@tinycld/core/client/lib/use-url'
import { BookText, ChartColumn, LayoutDashboard, ListTree, Settings } from 'lucide-react-native'
import { useBookHref } from '../../hooks/use-book'
import { useHasBookSettings } from '../../hooks/use-book-access'
import { BookSwitcher } from './BookSwitcher'

function useScreenItem() {
    const href = useBookHref()
    const { pathname } = useUrl()
    return (path: string) => ({
        isActive: pathname.startsWith(href(path) as string),
        closesDrawer: true,
        testID: `books-nav-${path}`,
        onPress: () => openPage(href(path)),
    })
}

function SettingsItem() {
    const item = useScreenItem()
    const hasSettings = useHasBookSettings()
    if (!hasSettings) return null
    return <SidebarItem label="Settings" icon={Settings} {...item('settings')} />
}

export function BookSidebar() {
    const item = useScreenItem()
    return (
        <SidebarNav>
            <BookSwitcher />
            <SidebarSlot name="core.sidebarAfterNew" />
            <SidebarItem label="Dashboard" icon={LayoutDashboard} {...item('dashboard')} />
            <SidebarItem label="Chart of Accounts" icon={ListTree} {...item('accounts')} />
            <SidebarItem label="Journal Entries" icon={BookText} {...item('entries')} />
            <SidebarItem label="Reports" icon={ChartColumn} {...item('reports')} />
            <SettingsItem />
            <SidebarSlot name="core.sidebarAfterNavigation" />
            <SidebarSlot name="core.sidebarAfterReports" />
        </SidebarNav>
    )
}
