import { describe, expect, it } from 'vitest'

import { classifyFundType, computeAssetClass } from './assetclass'

describe('assetclass manual assets', () => {
  it('classifies manual cash stock and gold assets', () => {
    expect(classifyFundType('现金').cls).toBe('现金')
    expect(classifyFundType('股票').cls).toBe('权益')
    expect(classifyFundType('黄金').cls).toBe('商品')
  })

  it('preserves explicit asset classes and prioritizes overseas exposure for QDII ETFs', () => {
    for (const cls of ['现金','权益','固收','商品','混合','海外']) expect(classifyFundType(cls).cls).toBe(cls)
    expect(classifyFundType('QDII-指数型ETF').cls).toBe('海外')
    expect(classifyFundType('指数型ETF').cls).toBe('权益')
  })

  it('counts distinct funds across accounts and does not count manual assets as funds', () => {
    const result = computeAssetClass([
      { code:'000001', type:'股票型', value:25 },
      { code:'000001', type:'股票型', value:35 },
      { type:'权益', value:40 },
    ])
    expect(result.classes).toEqual([{ cls:'权益', value:100, pct:100, funds:1 }])
  })

  it('includes commodity in allocation', () => {
    const r = computeAssetClass([
      { value: 100, type: '股票' },
      { value: 50, type: '黄金' },
      { value: 50, type: '现金' },
    ])
    expect(r.totalValue).toBe(200)
    expect(r.classes.map((c) => c.cls)).toEqual(['权益', '现金', '商品'])
    expect(r.classes.find((c) => c.cls === '商品')?.pct).toBeCloseTo(25)
  })
})
