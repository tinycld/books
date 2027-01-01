import { describe, expect, it } from 'vitest'
import { dayProblem, fiscalYearOf, isDay, monthOf } from './days'

describe('dayProblem', () => {
    it('is null for a day, and else says what is wrong with the text', () => {
        expect(dayProblem('2026-02-28')).toBeNull()
        expect(dayProblem('2026-02-30')).toBe('"2026-02-30" is not a date in YYYY-MM-DD form')
        expect(dayProblem('soon')).toBe('"soon" is not a date in YYYY-MM-DD form')
        expect(dayProblem('1899-12-31')).toBe(
            '"1899-12-31" is before 1900, the first year Books accepts'
        )
    })
})

describe('isDay', () => {
    it.each([
        '1900-01-01',
        '2026-02-28',
        '2024-02-29',
        '2000-02-29',
        '2026-12-31',
    ])('accepts %s', day => expect(isDay(day)).toBe(true))

    // A year before 1900 is almost always a mistyped year
    it.each([
        '1899-12-31',
        '0026-01-01',
        '2026-02-29',
        '2026-02-30',
        '2100-02-29',
        '2026-13-01',
        '2026-00-10',
        '2026-01-00',
        '2026-1-1',
        ' 2026-01-01',
        '2026-01-01T00:00:00',
        '',
    ])('refuses %j', day => expect(isDay(day)).toBe(false))
})

describe('monthOf', () => {
    it('gives the month of a day', () => {
        expect(monthOf('2026-03-14')).toBe('2026-03')
    })
})

describe('fiscalYearOf', () => {
    it('is the calendar year when the fiscal year starts in January', () => {
        expect(fiscalYearOf('2026-01-01', 1)).toBe(2026)
        expect(fiscalYearOf('2026-12-31', 1)).toBe(2026)
    })

    // The same rule as the report engine of core: the year in which the fiscal year ends
    it('is the year in which the fiscal year ends', () => {
        expect(fiscalYearOf('2026-06-30', 7)).toBe(2026)
        expect(fiscalYearOf('2026-07-01', 7)).toBe(2027)
        expect(fiscalYearOf('2026-02-01', 2)).toBe(2027)
        expect(fiscalYearOf('2026-11-30', 12)).toBe(2026)
        expect(fiscalYearOf('2026-12-01', 12)).toBe(2027)
    })
})
