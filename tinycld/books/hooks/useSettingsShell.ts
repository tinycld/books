import { useBreakpoint } from '@tinycld/core/components/workspace/useBreakpoint'
import { log } from '@tinycld/core/lib/logger'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { router } from 'expo-router'
import { mergeRecoveries } from '../lib/live-recovery'
import {
    SETTINGS_SECTIONS,
    type SectionId,
    sectionSummary,
    visibleSections,
} from '../lib/settings-sections'
import type { BooksSettings } from '../types'
import { useBookHref } from './useBookHref'
import { useBooksAccess } from './useBooksAccess'
import { useBooksSettings } from './useBooksSettings'
import { useDepositAccounts } from './useDepositAccounts'
import { useDocSequences } from './useDocSequences'
import { useExpenseGroupAccounts } from './useForm1099Section'
import { useLastDefined } from './useLastDefined'
import { usePopToScreenBelow } from './useStackScreens'

export type ShellPart = 'loading' | 'error' | 'list' | 'detail'

export function sectionFromParam(value: string | undefined): SectionId | undefined {
    return SETTINGS_SECTIONS.find(s => s.id === value)?.id
}

// The Books stack's route for the section list (the `settings/index` route file).
const LIST_ROUTE = 'settings/index'

export function useSettingsShell(section: SectionId | undefined) {
    // Pops back to the section list when it is the screen right below (as useBackToChart).
    const popToList = usePopToScreenBelow(LIST_ROUTE)
    const access = useBooksAccess()
    const booksSettings = useBooksSettings()
    const docSequences = useDocSequences()
    const accounts = useExpenseGroupAccounts()
    const deposit = useDepositAccounts()
    const bookHref = useBookHref()
    const isWide = useBreakpoint() !== 'mobile'
    const { isAdmin } = access

    const allowed = visibleSections(isAdmin, access.isBooksAdmin, access.isBookAdmin)
    const requested = allowed.find(s => s.id === section)?.id
    const open = isWide ? (requested ?? 'company') : requested

    const sequences = docSequences.hasLoadError ? undefined : docSequences.sequences
    // Only the 1099s summary needs the accounts; like the sequences, their failure or a slow
    // load never blocks the shell, and the summary then shows the threshold alone.
    const accounts1099 = accounts.isReady && !accounts.isError ? accounts.rows : undefined
    // The Sales summary names the set account only once these are read; until then (or
    // after a failure) it says "an account", and the shell does not wait for them.
    const depositAccounts = deposit.isReady && !deposit.isError ? deposit.rows : undefined
    const sections = allowed.map(s => ({
        id: s.id,
        label: s.label,
        summary: summaryFor(s.id, {
            settings: booksSettings.settings,
            sequenceCount: sequences?.length,
            accounts1099,
            depositAccounts,
        }),
        isActive: s.id === open,
    }))

    const settled = shellPart({
        // Only the Numbering summary needs sequences, so their failure must not block the shell.
        isReady:
            access.isReady &&
            booksSettings.isReady &&
            (docSequences.isReady || docSequences.hasLoadError),
        // A ready query with no settings row has nothing to show, so it takes the error path.
        hasError: booksSettings.hasLoadError || (booksSettings.isReady && !booksSettings.settings),
        hasOpen: open !== undefined,
    })
    // A drawn section stays under a later loading or error state of the reads: it can hold
    // unsaved text, and its panel shows the error with Retry (over `recovery`) itself.
    const drawnOpen = useLastDefined(settled === 'detail' ? open : undefined)
    const keepsDetail = settled !== 'list' && open !== undefined && drawnOpen === open
    const part: ShellPart = keepsDetail ? 'detail' : settled
    const recovery = mergeRecoveries([
        booksSettings.recovery,
        docSequences.recovery,
        accounts.recovery,
        deposit.recovery,
    ])

    return {
        part,
        recovery,
        sections,
        openId: open,
        isAdmin,
        // The wide rail swaps the open section in place; only a phone row enters a new screen.
        // The index and [section] routes are separate files, so navigating to the section that is
        // already open would remount the screen and drop a dirty form.
        openSection: (id: SectionId) => {
            if (id === open) return
            const href = bookHref(`settings/${id}`)
            if (isWide) router.replace(href)
            else router.push(href)
        },
        // A phone row pushed the section over the list: pop back to it, so the stack (and the
        // browser history) holds the list once. A section with no list below it (the wide
        // rail replaced it in, or a link opened it) is replaced with the list.
        back: () => {
            if (!popToList()) router.replace(bookHref('settings'))
        },
        // One call over every failed query, so a retry rebuilds them together.
        retry: () => {
            void recoverLiveQueries({
                ...recovery,
                onError: error => log.error('books.settings', error),
            })
        },
    }
}

function summaryFor(
    id: SectionId,
    data: {
        settings: BooksSettings | undefined
        sequenceCount: number | undefined
        accounts1099: Parameters<typeof sectionSummary>[1]['accounts1099']
        depositAccounts: Parameters<typeof sectionSummary>[1]['depositAccounts']
    }
): string {
    const { sequenceCount, ...rest } = data
    if (id === 'numbering' && sequenceCount === undefined) return 'Document numbering'
    return sectionSummary(id, { ...rest, sequenceCount: sequenceCount ?? 0 })
}

function shellPart(state: { isReady: boolean; hasError: boolean; hasOpen: boolean }): ShellPart {
    if (state.hasError) return 'error'
    if (!state.isReady) return 'loading'
    return state.hasOpen ? 'detail' : 'list'
}
