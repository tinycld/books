// An accounting day is text, `YYYY-MM-DD`: a calendar day with no time zone

// An earlier year is almost always a mistyped year, and `Date.UTC` reads the years 0 to 99 as 1900 to 1999
const FIRST_YEAR = 1900

/** A real day, in the year 1900 or later. */
export function isDay(text: string): boolean {
    return dayProblem(text) === null
}

/** Why the text is not a day that Books takes, or null. */
export function dayProblem(text: string): string | null {
    const noDay = `"${text}" is not a date in YYYY-MM-DD form`
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
    if (!match) return noDay
    const [year = 0, month = 0, day = 0] = match.slice(1).map(Number)
    if (month < 1 || month > 12 || day < 1) return noDay
    // Day 0 of the next month is the last day of this month. A leap year repeats each 400 years, and `Date.UTC` reads
    // the years 0 to 99 as 1900 to 1999
    if (day > new Date(Date.UTC(year + 2000, month, 0)).getUTCDate()) return noDay
    if (year < FIRST_YEAR) return `"${text}" is before ${FIRST_YEAR}, the first year Books accepts`
    return null
}

/** The month of a day, `YYYY-MM`. */
export function monthOf(day: string): string {
    return day.slice(0, 7)
}

/** The year in which the fiscal year of the day ends, as in the reports of core. `startMonth` is from 1 to 12. */
export function fiscalYearOf(day: string, startMonth: number): number {
    const year = Number(day.slice(0, 4))
    const month = Number(day.slice(5, 7))
    // With a start in January, no month is in the next fiscal year
    return startMonth > 1 && month >= startMonth ? year + 1 : year
}
