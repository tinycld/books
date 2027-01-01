// The keys of a name. Both sides use them: the server stores them, and a screen finds a name in what it has

import { fold } from '@ferrobase/client/text'

/** NFD, fold, NFC: composed and decomposed letters give one name (Unicode D145). */
export const nameKey = (name: string) =>
    (fold(name.trim().normalize('NFD')) ?? '').normalize('NFC')

/** As `nameKey`, with no accents and no control characters: the order of a list. */
export const sortName = (name: string) =>
    nameKey(name)
        .normalize('NFD')
        .replace(/[\p{Mn}\p{Cc}]/gu, '')
        .normalize('NFC')
