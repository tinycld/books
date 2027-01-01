import { Avatar } from '@tinycld/core/client/components/Avatar'
import { SelectInput, useForm } from '@tinycld/core/client/ui/form'
import { Text, View } from 'react-native'
import { useAccessMutations } from '../../hooks/use-access-mutations'
import type { AccessPerson } from '../../hooks/use-access-people'
import type { CurrentBook } from '../../hooks/use-book'
import {
    ACCESS_LEVELS,
    accessRowControl,
    knownSource,
    levelLabel,
    levelOption,
    ROLE_CHOICES,
    sourceLabel,
} from '../../lib/access-levels'

interface AccessRowProps {
    book: CurrentBook
    person: AccessPerson
    viewerId: string
    viewerOrgRole: string
}

function Choice({
    isVisible,
    label,
    value,
    options,
    isDisabled,
    testID,
    onChoose,
}: {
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
        <View className="w-56">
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

function useAccessRow({ book, person, viewerId, viewerOrgRole }: AccessRowProps) {
    const { setLevel, setRole, isPending } = useAccessMutations(book.id, person)
    const isSelf = person.id === viewerId
    const source = knownSource({
        orgRole: person.orgRole,
        coreAccess: person.core?.access,
        canReadCore: isSelf || viewerOrgRole === 'owner' || viewerOrgRole === 'admin',
        isBooksAdmin: person.admin !== undefined,
        memberRole: person.member?.role,
        defaultLevel: book.defaultLevel,
        level: person.level,
    })
    const control = accessRowControl({
        viewerOrgRole,
        viewerIsSelf: isSelf,
        targetOrgRole: person.orgRole,
        level: person.level,
    })
    // A disabled choice still names the present level, so it lists each level
    const offered = control.disabledText ? ACCESS_LEVELS.map(o => o.value) : control.options
    const isFixed = source === 'org-role' || source === 'books-admin'
    return {
        note: control.lockedText ?? control.disabledText ?? levelOption(person.level)?.description,
        sourceText: source && sourceLabel(source),
        level: {
            isVisible: control.lockedText === null && !book.isArchived,
            value: person.level,
            options: ACCESS_LEVELS.filter(o => offered.includes(o.value)),
            isDisabled: control.disabledText !== null || isPending,
            onChoose: (value: string) => {
                const chosen = levelOption(value)
                if (chosen) setLevel(chosen.value)
            },
        },
        role: {
            isVisible: !book.isArchived,
            value: person.member?.role ?? 'default',
            options: ROLE_CHOICES.map(choice => ({
                value: choice,
                label:
                    choice === 'default'
                        ? `Book default (${levelLabel(book.defaultLevel)})`
                        : levelLabel(choice),
            })),
            isDisabled: isFixed || isSelf || isPending,
            onChoose: (value: string) => {
                const chosen = ROLE_CHOICES.find(choice => choice === value)
                if (chosen) setRole(chosen)
            },
        },
    }
}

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

export function AccessRow(props: AccessRowProps) {
    const { book, person } = props
    const { note, sourceText, level, role } = useAccessRow(props)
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
                        label={`Access level for ${person.name}`}
                        testID={`books-settings-access-level-${person.id}`}
                    />
                    <View
                        className="rounded-full border border-border bg-accent px-2 py-0.5"
                        testID={`books-settings-access-chip-${person.id}`}
                    >
                        <Text className="text-xs font-medium text-accent-foreground">
                            {levelLabel(person.level)}
                        </Text>
                    </View>
                </View>
                <Choice
                    {...role}
                    label={`Role in this book for ${person.name}`}
                    testID={`books-settings-access-book-role-${person.id}`}
                />
            </View>
        </View>
    )
}
