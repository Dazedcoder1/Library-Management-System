import { describe, expect, it } from 'vitest'
import { activeFilterCount, datesProblem, readFilters, toQuery, writeFilters } from './transactionFilters'

const read = (s: string) => readFilters(new URLSearchParams(s))

describe('transaction history filters', () => {
  it('reads every filter from the page address and ignores values the page does not offer', () => {
    const f = read('tab=ALL&q=dune&sort=title-asc&dates=returned&from=2026-03-01&to=2026-03-31&librarian=4&condition=DAMAGED&member=21&book=7&page=3&size=50')
    expect(f).toEqual({
      tab: 'ALL', q: 'dune', sort: 'title-asc', dates: 'returned', from: '2026-03-01', to: '2026-03-31',
      librarianId: 4, condition: 'DAMAGED', memberId: 21, bookId: 7, page: 2, size: 50,
    })
    expect(activeFilterCount(f)).toBe(5)
    const odd = read('tab=EVERYTHING&sort=random&dates=lent&from=March&librarian=x&condition=soggy&page=-2&size=7')
    expect(odd).toMatchObject({ tab: 'ACTIVE', sort: '', dates: 'checkedOut', from: '', librarianId: null, condition: null, page: 0, size: 20 })
    expect(activeFilterCount(odd)).toBe(0)
  })

  it('writes the filters back, leaving out defaults and keeping the rest of the address', () => {
    const f = read('tab=RETURNED&librarian=4&page=2')
    const out = writeFilters(new URLSearchParams('focus=return&tab=RETURNED'), { ...f, condition: 'LOST' })
    expect(out.toString()).toBe('focus=return&tab=RETURNED&librarian=4&condition=LOST&page=2')
    expect(readFilters(out)).toEqual({ ...f, condition: 'LOST' })
  })

  it('turns days into exact instants, counting the whole of the last day', () => {
    const q = toQuery(read('tab=ALL&dates=due&from=2026-03-01&to=2026-03-31&size=10'))
    expect(q).toMatchObject({ status: 'ALL', dates: 'due', size: 10, page: 0 })
    expect(q.from).toBe(new Date(2026, 2, 1).toISOString())
    expect(q.to).toBe(new Date(2026, 3, 1).toISOString())
  })

  it('holds back a range that ends before it starts', () => {
    const f = read('tab=ALL&from=2026-03-10&to=2026-03-01')
    expect(datesProblem(f)).toBe('The start date must be on or before the end date.')
    expect(toQuery(f)).toMatchObject({ from: undefined, to: undefined, dates: undefined })
  })
})
