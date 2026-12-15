import { describe, expect, it, vi } from 'vitest'
import { readRegistryDetail, reportReadFailure } from '../tinycld/books/lib/books-registry-detail'
import { silenceLog } from './silence-log'

const logged = silenceLog()
const now = Date.parse('2026-12-15T17:36:40Z')

describe('readRegistryDetail', () => {
    it('gives the status and the seconds since the Books row changed', async () => {
        const read = async () => ({ status: 'installed', updated: '2026-12-15 17:36:30.000Z' })
        expect(await readRegistryDetail(read, now)).toEqual({
            registryStatus: 'installed',
            registryAgeSeconds: 10,
        })
    })

    it('names a missing Books row', async () => {
        const read = async () => undefined
        expect(await readRegistryDetail(read, now)).toEqual({ registryStatus: 'none' })
    })

    it('says the row was not read when the read failed for another reason', async () => {
        const read = () => Promise.reject(new Error('offline'))
        expect(await readRegistryDetail(read, now)).toEqual({ registryStatus: 'unread' })
    })

    it('gives the status alone when the row has no time', async () => {
        const read = async () => ({ status: 'bundled', updated: '' })
        expect(await readRegistryDetail(read, now)).toEqual({ registryStatus: 'bundled' })
    })
})

describe('reportReadFailure', () => {
    it('logs the failure with the Books row of the registry', async () => {
        vi.useFakeTimers({ now })
        try {
            await reportReadFailure(async () => ({
                status: 'installed',
                updated: '2026-12-15 17:30:40.000Z',
            }))
        } finally {
            vi.useRealTimers()
        }
        expect(logged.error).toHaveBeenCalledWith(
            'books.books',
            'the readable books did not load',
            {
                registryStatus: 'installed',
                registryAgeSeconds: 360,
            }
        )
    })
})
