import { Avatar } from '@tinycld/core/client/components/Avatar'
import { FormErrorSummary, SelectInput, useForm, useFormErrors } from '@tinycld/core/client/ui/form'
import { Text, View } from 'react-native'
import { useAccessMutations } from '../../hooks/use-access-mutations'
import type { AccessPerson } from '../../hooks/use-access-people'
import type { CurrentBook } from '../../hooks/use-book'
import {
    accessRowControl,
    type BooksLevel,
    levelLabel,
    levelOption,
    levelsFor,
    noRowSource,
    ROLE_CHOICES,
    roleOptions,
    sourceLabel,
} from '../../lib/access-levels'
import { rootErrorOnly } from '../../lib/root-errors'

interface AccessRowProps {
    book: CurrentBook
    person: AccessPerson
    viewerId: string
    viewerOrgRole: string
    viewerIsBooksAdmin: boolean
}

function Choice({
    isVisible,
    label,
    value,
    options,
    isDisabled,
    testID,
    className,
    onChoose,
}: {
    className: string
    isVisible: boolean
    label: string
    value: string
    options: { value: string; label: string }[]
    isDisabled: boolean
    testID: string
    onChoose: (value: string) => void
}) {
    // The live value feeds the form, so a refused write puts the old value back
    const { control } = useForm({ values: { choice: value } })
    if (!isVisible) return null
    return (
        <View className={className}>
            <SelectInput
                control={control}
                name="choice"
                label={label}
                hideLabel
                options={options}
                disabled={isDisabled}
                onValueChange={onChoose}
                testID={testID}
            />
        </View>
    )
}

function useAccessRow({
    book,
    person,
    viewerId,
    viewerOrgRole,
    viewerIsBooksAdmin,
}: AccessRowProps) {
    const isSelf = person.id === viewerId
    const isViewerManager = viewerOrgRole === 'owner' || viewerOrgRole === 'admin'
    // No field: this form only carries a refusal of the server to the row
    const refusal = useForm<Record<string, never>>({ defaultValues: {} })
    const errors = useFormErrors({ control: refusal.control })
    const { setLevel, setRole, isPending } = useAccessMutations(book.id, person, {
        canWriteCore: isViewerManager,
        form: refusal,
    })
    // The row of `book_access` says its source. A person with no row has no access
    const source =
        person.source ??
        noRowSource({
            orgRole: person.orgRole,
            coreAccess: person.core?.access,
            canReadCore: isSelf || isViewerManager,
            memberRole: person.member?.role,
            defaultLevel: book.defaultLevel,
        })
    const control = accessRowControl({
        viewerOrgRole,
        viewerIsBooksAdmin,
        viewerIsSelf: isSelf,
        targetOrgRole: person.orgRole,
        level: person.level,
    })
    // A disabled choice still names the present level, so it lists each level
    const levels = levelsFor(person.orgRole)
    const offered = control.disabledText ? levels.map(o => o.value) : control.options
    const isFixed = source === 'org_role' || source === 'books_admin'
    return {
        errors: rootErrorOnly(errors),
        note: control.lockedText ?? control.disabledText ?? levelOption(person.level)?.description,
        sourceText: source && sourceLabel(source),
        hint: book.isArchived ? null : control.hint,
        level: {
            isVisible: control.lockedText === null && !book.isArchived,
            value: person.level,
            options: levels.filter(o => offered.includes(o.value)),
            isDisabled: control.disabledText !== null || isPending,
            onChoose: (value: string) => {
                const chosen = levelOption(value)
                if (!chosen) return
                refusal.clearErrors()
                setLevel(chosen.value)
            },
        },
        role: {
            isVisible: !book.isArchived,
            value: person.member?.role ?? 'default',
            options: roleOptions({
                orgRole: person.orgRole,
                coreAccess: person.core?.access,
                canReadCore: isSelf || isViewerManager,
                source: person.source ?? null,
                memberRole: person.member?.role,
                defaultLevel: book.defaultLevel,
            }),
            isDisabled: isFixed || isSelf || isPending,
            onChoose: (value: string) => {
                const chosen = ROLE_CHOICES.find(choice => choice === value)
                if (!chosen) return
                refusal.clearErrors()
                setRole(chosen)
            },
        },
    }
}

// The choice says "None": the chip says what the person has
const chipLabel = (level: BooksLevel) => (level === 'none' ? 'No access' : levelLabel(level))

function SourceLine({
    isVisible,
    text,
    userId,
}: {
    isVisible: boolean
    text: string | null
    userId: string
}) {
    if (!isVisible || !text) return null
    return (
        <Text
            className="text-xs text-muted-foreground"
            testID={`books-settings-access-source-${userId}`}
        >
            {text}
        </Text>
    )
}

function LevelHint({ text, userId }: { text: string | null; userId: string }) {
    if (!text) return null
    return (
        <Text
            className="max-w-72 text-xs text-muted-foreground"
            testID={`books-settings-access-level-hint-${userId}`}
        >
            {text}
        </Text>
    )
}

export function AccessRow(props: AccessRowProps) {
    const { book, person } = props
    const { errors, note, sourceText, hint, level, role } = useAccessRow(props)
    return (
        <View
            className="flex-row flex-wrap items-center gap-x-3 gap-y-2 border-b border-border py-3"
            testID={`books-settings-access-row-${person.id}`}
        >
            <View className="min-w-[240px] flex-1 flex-row items-start gap-3">
                <Avatar user={person} size={36} />
                <View className="min-w-0 flex-1 gap-0.5">
                    <Text className="text-sm font-semibold text-foreground" numberOfLines={1}>
                        {person.name}
                    </Text>
                    <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                        {person.email}
                    </Text>
                    <Text
                        className="text-xs text-muted-foreground"
                        testID={`books-settings-access-note-${person.id}`}
                    >
                        {note}
                    </Text>
                    <SourceLine isVisible={!book.isArchived} text={sourceText} userId={person.id} />
                </View>
            </View>
            <View className="gap-2 pl-12 sm:pl-0">
                <View className="flex-row items-center gap-2">
                    <Choice
                        {...level}
                        className="w-44"
                        label={`Access level for ${person.name}`}
                        testID={`books-settings-access-level-${person.id}`}
                    />
                    <View
                        className="rounded-full border border-border bg-accent px-2 py-0.5"
                        testID={`books-settings-access-chip-${person.id}`}
                    >
                        <Text className="text-xs font-medium text-accent-foreground">
                            {chipLabel(person.level)}
                        </Text>
                    </View>
                </View>
                <LevelHint text={hint} userId={person.id} />
                <Choice
                    {...role}
                    className="w-56"
                    label={`Role in this book for ${person.name}`}
                    testID={`books-settings-access-book-role-${person.id}`}
                />
            </View>
            <View className="w-full">
                <FormErrorSummary
                    isEnabled
                    variant="destructive"
                    title={null}
                    testID={`books-settings-access-refusal-${person.id}`}
                    errors={errors}
                    showFieldNames={false}
                />
            </View>
        </View>
    )
}
