// The buttons of the entry form. A draft can be saved with no connection; a post needs one
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Menu } from '@tinycld/core/client/ui/menu'
import { View } from 'react-native'

interface EntryActionBarProps {
    isWide: boolean
    isPending: boolean
    /** False for a draft that another person deleted: only Cancel stays */
    canSave: boolean
    onCancel: () => void
    onSaveDraft: () => void
    onPost: () => void
    onPostAndNew: () => void
    /** Of a saved draft */
    onDelete?: () => void
}

function PostAndNewButton({ isVisible, ...props }: ButtonsProps & { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Button
            testID="entry-post-new"
            variant="outline"
            className="min-h-11"
            isDisabled={props.isPending}
            onPress={props.onPostAndNew}
        >
            <ButtonText>Post & new</ButtonText>
        </Button>
    )
}

type ButtonsProps = Pick<EntryActionBarProps, 'isPending' | 'onPostAndNew'>

function MoreMenu({ isWide, onPostAndNew, onDelete }: EntryActionBarProps) {
    if (isWide && !onDelete) return null
    const postAndNew = isWide ? null : (
        <Menu.Item testID="entry-post-new" label="Post & new" onSelect={onPostAndNew} />
    )
    const remove = onDelete ? (
        <Menu.Item
            testID="entry-delete-draft"
            label="Delete draft"
            isDestructive
            onSelect={onDelete}
        />
    ) : null
    return (
        <Menu
            title="More"
            placement="top-end"
            // Open also while a save is on its way: a draft can be deleted then
            trigger={
                <Button testID="entry-more" variant="outline" className="min-h-11">
                    <ButtonText>More</ButtonText>
                </Button>
            }
        >
            {postAndNew}
            {remove}
        </Menu>
    )
}

function SaveButtons(props: EntryActionBarProps) {
    const { isWide, isPending, canSave } = props
    if (!canSave) return null
    return (
        <>
            <Button
                testID="entry-save-draft"
                variant="outline"
                className="min-h-11"
                isDisabled={isPending}
                onPress={props.onSaveDraft}
            >
                <ButtonText>Save draft</ButtonText>
            </Button>
            <PostAndNewButton isVisible={isWide} {...props} />
            <Button
                testID="entry-post"
                className="min-h-11"
                isDisabled={isPending}
                onPress={props.onPost}
            >
                <ButtonText>Post</ButtonText>
            </Button>
            <MoreMenu {...props} />
        </>
    )
}

export function EntryActionBar(props: EntryActionBarProps) {
    const { isWide, isPending } = props
    const layout = isWide ? 'justify-end' : 'justify-between'
    return (
        <View
            testID="entry-actions"
            className={`flex-row flex-wrap items-center gap-2 border-t border-border bg-surface px-4 py-2 ${layout}`}
        >
            <Button
                testID="entry-cancel"
                variant="outline"
                className="min-h-11"
                isDisabled={isPending}
                onPress={props.onCancel}
            >
                <ButtonText>Cancel</ButtonText>
            </Button>
            <SaveButtons {...props} />
        </View>
    )
}
