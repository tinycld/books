// The drawer of one account: a new one, or one to change or to read
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useRegisterShortcuts, useShortcutScope } from '@tinycld/core/client/lib/shortcuts'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import {
    Drawer,
    DrawerBackdrop,
    DrawerBody,
    DrawerCloseButton,
    DrawerContent,
    DrawerFooter,
    DrawerHeader,
} from '@tinycld/core/client/ui/drawer'
import {
    FormErrorSummary,
    SelectInput,
    TextAreaInput,
    TextInput,
    useFormErrors,
    useWatch,
} from '@tinycld/core/client/ui/form'
import { ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'
import { X } from 'lucide-react-native'
import { type ReactNode, type Ref, useMemo, useRef } from 'react'
import { type UseFormReturn, useFormState } from 'react-hook-form'
import { Text, type TextInputInstance, View } from 'react-native'
import { useEditAccount, useNewAccount } from '../../hooks/use-account-form'
import { useAccountLines } from '../../hooks/use-account-usage'
import type { Account } from '../../hooks/use-accounts'
import { useBookHref } from '../../hooks/use-book'
import { useBookAccess } from '../../hooks/use-book-access'
import { useReturnFocus } from '../../hooks/use-return-focus'
import { isAccountGone } from '../../lib/account-display'
import { type AccountFormValues, BLANK_ACCOUNT } from '../../lib/account-schema'
import { typeLockMessage } from '../../shared/account-messages'
import { accountPath, parentChoices } from '../../shared/account-tree'
import { ACCOUNT_TYPES, accountTypeDef } from '../../shared/account-types'
import { useAccountsUiStore } from '../../stores/accounts-ui-store'

const GONE = 'This account no longer exists'
const CHECKING_USE = 'Checking whether this account is used...'

interface TypeLock {
    isLocked: boolean
    hint: string | undefined
}

const FREE: TypeLock = { isLocked: false, hint: undefined }

interface FieldsProps {
    form: UseFormReturn<AccountFormValues>
    accounts: Account[]
    editingId: string
    isReadOnly: boolean
    lock: TypeLock
    nameRef?: Ref<TextInputInstance>
}

function parentOptions(accounts: Account[], type: string, editingId: string) {
    const byId = new Map(accounts.map(account => [account.id, account]))
    const choices = parentChoices(accounts, { type, editingId })
    return [
        { value: '', label: 'None (top level)' },
        ...choices.map(account => ({ value: account.id, label: accountPath(account, byId) })),
    ]
}

function AccountFields({ form, accounts, editingId, isReadOnly, lock, nameRef }: FieldsProps) {
    const { control, setValue, clearErrors } = form
    // Hooks, and not `form.formState`: this component draws again only for what it watches
    const errors = useFormErrors({ control })
    const { isSubmitted } = useFormState({ control })
    const type = useWatch({ control, name: 'type' })
    const detailTypes = (accountTypeDef(type)?.detailTypes ?? []).map(({ key, label }) => ({
        value: key,
        label,
    }))
    const types = ACCOUNT_TYPES.map(({ key, label }) => ({ value: key, label }))
    // Of the type before
    const clearDependents = () => {
        setValue('parent', '', { shouldDirty: true })
        setValue('detail_type', '', { shouldDirty: true })
        clearErrors(['parent', 'detail_type'])
    }
    const detailPlaceholder = type === '' ? 'Choose an account type first' : 'Choose a detail type'
    return (
        <View className="gap-3">
            <FormErrorSummary
                errors={errors}
                testID="account-form-errors"
                isEnabled={isSubmitted}
            />
            <TextInput
                control={control}
                name="name"
                label="Account name"
                inputRef={nameRef}
                autoFocus={!isReadOnly}
                editable={!isReadOnly}
            />
            <TextInput
                control={control}
                name="number"
                label="Account number (optional)"
                accessibilityLabel="Account number"
                editable={!isReadOnly}
            />
            <SelectInput
                control={control}
                name="type"
                label="Account type"
                testID="account-type"
                options={types}
                placeholder="Select an account type"
                hint={lock.hint}
                disabled={isReadOnly || lock.isLocked}
                onValueChange={clearDependents}
            />
            <SelectInput
                control={control}
                name="detail_type"
                label="Detail type"
                testID="account-detail-type"
                options={detailTypes}
                placeholder={detailPlaceholder}
                disabled={isReadOnly || type === ''}
            />
            <SelectInput
                control={control}
                name="parent"
                label="Parent account"
                testID="account-parent"
                options={parentOptions(accounts, type, editingId)}
                disabled={isReadOnly}
            />
            <TextAreaInput
                control={control}
                name="description"
                label="Description"
                editable={!isReadOnly}
            />
        </View>
    )
}

const SAVE = { keys: '$mod+Enter', scope: 'compose', allowInInputs: true } as const
const SAVE_AND_NEW = { keys: '$mod+Shift+Enter', scope: 'compose', allowInInputs: true } as const

/** A panel beside the list is no layer, so Escape does not close it by itself. */
function useCloseKey(close: () => void, isInline: boolean) {
    const scopeOwner = useShortcutScope('compose')
    const shortcuts = useMemo(
        () => [
            {
                id: 'books.account.cancel',
                keys: 'Escape',
                scope: 'compose' as const,
                description: 'Close the account',
                allowInInputs: true,
                when: () => isInline,
                run: close,
            },
        ],
        [close, isInline]
    )
    useRegisterShortcuts(shortcuts, scopeOwner)
    return scopeOwner
}

interface FrameProps {
    title: string
    isInline: boolean
    children: ReactNode
    footer: ReactNode
}

function PanelFrame({ title, isInline, children, footer }: FrameProps) {
    const color = useThemeColor('foreground')
    const width = isInline ? 'w-[380px]' : undefined
    return (
        <DrawerContent aria-label={title} testID="account-panel" className={width}>
            <DrawerHeader testID="account-panel-header">
                <Text accessibilityRole="header" className="text-lg font-semibold text-foreground">
                    {title}
                </Text>
                <DrawerCloseButton accessibilityLabel="Close panel">
                    <X size={18} color={color} />
                </DrawerCloseButton>
            </DrawerHeader>
            <DrawerBody className="-mx-1 flex-1" keyboardShouldPersistTaps="handled">
                <View className="px-1">{children}</View>
            </DrawerBody>
            <DrawerFooter testID="account-panel-footer">{footer}</DrawerFooter>
        </DrawerContent>
    )
}

function CancelButton({ label }: { label: string }) {
    const close = useAccountsUiStore(s => s.close)
    return (
        <Button variant="outline" size="sm" onPress={close}>
            <ButtonText>{label}</ButtonText>
        </Button>
    )
}

interface PanelProps {
    accounts: Account[]
    isInline: boolean
}

function NewPanel({ parentId, accounts, isInline }: PanelProps & { parentId: string }) {
    const close = useAccountsUiStore(s => s.close)
    const scopeOwner = useCloseKey(close, isInline)
    const nameRef = useRef<TextInputInstance>(null)
    const parent = accounts.find(account => account.id === parentId)
    const defaults = parent
        ? { ...BLANK_ACCOUNT, parent: parent.id, type: parent.type }
        : BLANK_ACCOUNT
    const onNext = () => nameRef.current?.focus()
    const { form, save, saveAndNew, isSaving } = useNewAccount({ defaults, close, onNext })
    const footer = (
        <>
            <CancelButton label="Cancel" />
            <ShortcutButton
                label="Save and new"
                variant="outline"
                size="sm"
                shortcut={SAVE_AND_NEW}
                scopeOwner={scopeOwner}
                serverAction
                isDisabled={isSaving}
                onPress={saveAndNew}
            />
            <ShortcutButton
                label="Save"
                size="sm"
                shortcut={SAVE}
                scopeOwner={scopeOwner}
                serverAction
                isDisabled={isSaving}
                onPress={save}
            />
        </>
    )
    return (
        <PanelFrame
            title={parent ? 'New sub-account' : 'New account'}
            isInline={isInline}
            footer={footer}
        >
            <AccountFields
                form={form}
                accounts={accounts}
                editingId=""
                isReadOnly={false}
                lock={FREE}
                nameRef={nameRef}
            />
        </PanelFrame>
    )
}

function useTypeLock(accountId: string, accounts: Account[]): TypeLock {
    const usage = useAccountLines(accountId)
    const children = accounts.filter(account => account.parent === accountId).length
    if (!usage.isReady) return { isLocked: true, hint: CHECKING_USE }
    const message = typeLockMessage({ lines: usage.lines, children })
    return { isLocked: message !== null, hint: message ?? undefined }
}

function GoneNote({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text role="alert" className="pb-3 text-sm text-danger">
            {GONE}
        </Text>
    )
}

interface FooterProps {
    isReadOnly: boolean
    isDisabled: boolean
    onSave: () => void
    scopeOwner: ReturnType<typeof useShortcutScope>
}

function EditFooter({ isReadOnly, isDisabled, onSave, scopeOwner }: FooterProps) {
    if (isReadOnly) return <CancelButton label="Close" />
    return (
        <>
            <CancelButton label="Cancel" />
            <ShortcutButton
                label="Save"
                size="sm"
                shortcut={SAVE}
                scopeOwner={scopeOwner}
                serverAction
                isDisabled={isDisabled}
                onPress={onSave}
            />
        </>
    )
}

// For each level of access: a person who only reads has no menu on the row
function ViewRegisterButton({ accountId }: { accountId: string }) {
    const href = useBookHref()
    return (
        <Button
            testID="account-panel-view-register"
            variant="outline"
            size="sm"
            className="mb-3 self-start"
            onPress={() => openPage(href(`accounts/${accountId}`))}
        >
            <ButtonText>View register</ButtonText>
        </Button>
    )
}

interface EditPanelProps extends PanelProps {
    id: string
    isLoaded: boolean
}

function EditPanel({ id, accounts, isInline, isLoaded }: EditPanelProps) {
    const close = useAccountsUiStore(s => s.close)
    const scopeOwner = useCloseKey(close, isInline)
    const { canWrite } = useBookAccess()
    const account = accounts.find(each => each.id === id)
    const { form, save, isSaving } = useEditAccount({ id, account, close })
    const lock = useTypeLock(id, accounts)
    return (
        <PanelFrame
            title={canWrite ? 'Edit account' : 'Account'}
            isInline={isInline}
            footer={
                <EditFooter
                    isReadOnly={!canWrite}
                    isDisabled={isSaving || account === undefined}
                    onSave={save}
                    scopeOwner={scopeOwner}
                />
            }
        >
            <GoneNote isVisible={isAccountGone({ isLoaded, account })} />
            <ViewRegisterButton accountId={id} />
            <AccountFields
                form={form}
                accounts={accounts}
                editingId={id}
                isReadOnly={!canWrite}
                lock={lock}
            />
        </PanelFrame>
    )
}

export function AccountPanel({ accounts, isLoaded }: { accounts: Account[]; isLoaded: boolean }) {
    const target = useAccountsUiStore(s => s.target)
    const seq = useAccountsUiStore(s => s.seq)
    const close = useAccountsUiStore(s => s.close)
    const breakpoint = useBreakpoint()
    const isInline = breakpoint === 'desktop'
    const anchor = breakpoint === 'mobile' ? 'bottom' : 'right'
    const panelRef = useReturnFocus(isInline && target !== null)
    let content: ReactNode = null
    if (target?.mode === 'new') {
        content = (
            <NewPanel
                key={seq}
                parentId={target.parentId}
                accounts={accounts}
                isInline={isInline}
            />
        )
    }
    if (target?.mode === 'edit') {
        content = (
            <EditPanel
                key={seq}
                id={target.id}
                accounts={accounts}
                isInline={isInline}
                isLoaded={isLoaded}
            />
        )
    }
    return (
        <View ref={panelRef} className="flex-row">
            <Drawer
                isOpen={target !== null}
                onClose={close}
                anchor={anchor}
                size={anchor === 'bottom' ? 'lg' : 'md'}
                presentation={isInline ? 'inline' : 'overlay'}
            >
                <DrawerBackdrop hasOwnClose />
                {content}
            </Drawer>
        </View>
    )
}
