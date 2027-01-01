import { describe, expect, it } from 'vitest'
import { cashSession, sessionsBetween, type CashMarket } from '../../contracts/cash-exchange-calendar'

describe('verified regular-session calendar by exchange-local civil date', () => {
  it.each([
    ['2026-12-31', '2027-01-04', 1], ['2027-02-04', '2027-02-12', 0],
    ['2027-02-04', '2027-02-15', 1], ['2027-09-30', '2027-10-08', 1],
  ] as const)('counts CN sessions (%s, %s]', (a,b,n) => expect(sessionsBetween('cn',a,b)).toBe(n))

  it('identifies divergent markets and regular close minutes without assuming a fixed UTC offset', () => {
    expect(cashSession('us', '2027-11-26')).toEqual({kind: 'early_close', closeMinute: 780})
    expect(cashSession('jp', '2027-11-26')).toEqual({kind: 'open', closeMinute: 930})
    expect(cashSession('cn', '2027-02-10').kind).toBe('closed')
    expect(cashSession('us', '2027-02-10').kind).toBe('open')
    expect(cashSession('us', '2027-12-24').kind).toBe('closed')
    expect(cashSession('us', '2027-12-31').kind).toBe('open')
    expect(cashSession('jp', '2027-12-31').kind).toBe('closed')
    expect(cashSession('cn', '2027-02-14').kind).toBe('closed')
  })

  it('checks coverage before weekdays/weekends and rejects ambiguous or invalid input', () => {
    expect(cashSession('cn', '2027-02-30').kind).toBe('unknown')
    expect(cashSession('cn', '2028-01-01').kind).toBe('unknown')
    expect(cashSession('hk' as CashMarket, '2027-01-10').kind).toBe('unknown')
    expect(sessionsBetween('us', '2027-12-31', '2028-01-03')).toBeNull()
    expect(sessionsBetween('jp', '2027-01-05', '2027-01-04')).toBeNull()
  })
})
