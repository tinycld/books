import type { PickedFile } from '@tinycld/core/file-viewer/picked-file'
import { uploadFormDataWithProgress } from '@tinycld/core/file-viewer/upload-file'
import { useReadyFileToken } from '@tinycld/core/file-viewer/use-authed-file-url'
import { usePickFiles } from '@tinycld/core/file-viewer/use-pick-files'
import { log } from '@tinycld/core/lib/logger'
import { useMutation } from '@tinycld/core/lib/mutations'
import { pb, useStore } from '@tinycld/core/lib/pocketbase'
import { acceptServerRow } from '@tinycld/core/lib/server-rows'
import { useToastStore } from '@tinycld/core/lib/stores/toast-store'
import { PICK_FAILED_TEXT, uploadErrorText } from '../lib/upload-errors'
import type { BooksSettings } from '../types'

// The types the logo field takes (2100000060), so the picker offers only those.
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp']

// A record answer of the books_settings PATCH: the server sends the whole row, so the few
// fields this checks are enough to tell it from an answer that is no record.
function isSettingsRow(value: unknown): value is BooksSettings {
    return (
        typeof value === 'object' &&
        value !== null &&
        'id' in value &&
        typeof value.id === 'string' &&
        'book' in value &&
        typeof value.book === 'string' &&
        'logo' in value &&
        typeof value.logo === 'string'
    )
}

function showFailure(error: unknown, text: string) {
    log.error('books.settings.logo', error)
    useToastStore.getState().addToast({
        title: 'Could not change the logo',
        body: text,
        variant: 'error',
        duration: 5000,
    })
}

// The logo is a protected file: the URL waits for the file token, or the image is refused.
// No thumb: the field declares no thumb sizes, so PocketBase serves the original anyway.
function useLogoUrl(settings: BooksSettings) {
    const { token, isWaiting } = useReadyFileToken()
    if (!settings.logo || isWaiting) return null
    return pb.files.getURL(
        { collectionId: 'books_settings', id: settings.id },
        settings.logo,
        token ? { token } : undefined
    )
}

/**
 * The book's own logo (books_settings.logo), which its PDFs and emails print in place of
 * the organization logo. The file bytes go by a PATCH upload, the sanctioned bypass for
 * file bytes; the row the server returns goes into pbtsdb so the image shows at once.
 * The row is the settings panel's, which it keeps while a reload of its read runs, so the
 * card opens no second read of the same row.
 */
export function useBookLogo(settings: BooksSettings) {
    const [settingsCollection] = useStore('books_settings')
    const { pickFiles } = usePickFiles()

    const uploadMutation = useMutation({
        mutationFn: async ({ id, picked }: { id: string; picked: PickedFile }) => {
            const formData = new FormData()
            formData.append('logo', picked.file, picked.name)
            const row = await uploadFormDataWithProgress({
                url: pb.buildURL(`/api/collections/books_settings/records/${id}`),
                method: 'PATCH',
                formData,
                authToken: pb.authStore.token ?? '',
            })
            // The server has the logo whatever happens here; the realtime echo files it.
            if (!isSettingsRow(row)) {
                log.warn('books.settings.logo', 'upload answered with no row', { id })
                return
            }
            await acceptServerRow(settingsCollection, row, 'books.settings.logo')
        },
        onError: error => showFailure(error, uploadErrorText(error).text),
    })

    const removeMutation = useMutation({
        mutationFn: function* (id: string) {
            yield settingsCollection.update(id, draft => {
                draft.logo = ''
            })
        },
        onError: error => showFailure(error, 'The logo was not removed. Try again.'),
    })

    // The picker opens inside the press that asked for it: a browser opens a file input
    // only from a user gesture.
    const upload = async () => {
        const { id } = settings
        const files = await pickFiles({
            sources: ['photoLibrary', 'documents'],
            multiple: false,
            mimeTypes: LOGO_TYPES,
        }).catch((error: unknown) => {
            showFailure(error, PICK_FAILED_TEXT)
            return []
        })
        const [picked] = files
        if (!picked) return
        uploadMutation.mutate({ id, picked })
    }

    const remove = () => removeMutation.mutate(settings.id)

    const logoUrl = useLogoUrl(settings)

    return {
        hasLogo: !!settings.logo,
        logoUrl,
        upload,
        remove,
        isBusy: uploadMutation.isPending || removeMutation.isPending,
    }
}
