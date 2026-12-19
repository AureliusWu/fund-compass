import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, nextTick } from 'vue'
import ComparePage from './ComparePage.vue'

const { detail, score, toast } = vi.hoisted(() => ({ detail: vi.fn(), score: vi.fn(), toast: vi.fn() }))
vi.mock('@/stores/watchlist', () => ({
  useWatchlistStore: () => ({ authorityState:'legacy', items: ['A', 'B', 'C', 'D'].map(code => ({ code })), load: async () => {} }),
}))
vi.mock('@/stores/funds', () => ({ useFundsStore: () => ({ detail, score }) }))
vi.mock('vant', () => ({ showToast: toast }))
vi.mock('@/components/Chart.vue', () => ({ default: { render: () => null } }))

interface Node { tag: string; text: string; children: Node[]; parent: Node | null; props: Record<string, unknown> }
const node = (tag = 'root', text = ''): Node => ({ tag, text, children: [], parent: null, props: {} })
const renderer = createRenderer<Node, Node>({
  createElement: tag => node(tag), createText: text => node('#text', text), createComment: text => node('#comment', text),
  setText: (item, text) => { item.text = text }, setElementText: (item, text) => { item.text = text; item.children = [] },
  patchProp: (item, key, _previous, value) => { item.props[key] = value },
  insert(item, parent, anchor = null) { if (item.parent) item.parent.children.splice(item.parent.children.indexOf(item), 1); item.parent = parent; const index = anchor ? parent.children.indexOf(anchor) : -1; if (index < 0) parent.children.push(item); else parent.children.splice(index, 0, item) },
  remove(item) { if (item.parent) item.parent.children.splice(item.parent.children.indexOf(item), 1); item.parent = null },
  parentNode: item => item.parent, nextSibling: item => item.parent?.children[item.parent.children.indexOf(item) + 1] ?? null,
})
const all = (item: Node): Node[] => [item, ...item.children.flatMap(all)]

let root: Node
let app: ReturnType<typeof renderer.createApp> | undefined
function unmount() { app?.unmount(); app = undefined }
function pick(code: string) {
  return all(root).find(item => item.tag === 'button' && item.text.trim() === code)!
}
function click(code: string) { return (pick(code).props.onClick as () => Promise<void>)() }
const headers = () => all(root).filter(n => n.tag === 'th' && n.text).map(n => n.text)
const result = (code: string) => ({ name: '基金' + code, nav_history: [] })

beforeEach(() => {
  detail.mockReset().mockImplementation(async code => result(code))
  score.mockReset().mockResolvedValue({ components: { risk: { detail: {} } } })
  toast.mockReset()
  root = node()
  app = renderer.createApp(ComparePage)
  for (const name of ['van-empty', 'van-nav-bar']) app.component(name, { render: () => null })
  app.mount(root)
})
afterEach(unmount)

describe('对比页的选择和待处理请求', () => {
  it('失败后归还名额，单击即可重试，满三只仍限制第四只', async () => {
    await click('A'); await click('B')
    score.mockRejectedValueOnce(new Error('offline'))
    await click('C'); await nextTick()
    expect(toast).toHaveBeenLastCalledWith('加载失败，可重新点选')
    expect(pick('C').props.class).not.toContain('on')
    await click('C'); await nextTick()
    expect(headers()).toEqual(['基金A', '基金B', '基金C'])
    await click('D')
    expect(toast).toHaveBeenLastCalledWith('最多对比 3 只')
    expect(detail).not.toHaveBeenCalledWith('D')
  })

  it('加载提示随选择变化，结果返回后消失', async () => {
    let finish!: (value: object) => void
    detail.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const status = () => all(root).find(n => n.props.role === 'status')?.text
    const pending = click('A')
    await nextTick()
    expect(status()).toBe('正在加载所选基金…')
    await click('A'); await nextTick()
    expect(status()).toBeUndefined()
    await click('A'); await click('B'); await nextTick()
    expect(status()).toBe('正在加载所选基金…')
    finish(result('A')); await pending; await nextTick()
    expect(status()).toBeUndefined()
  })

  it('取消后立即重选复用请求，按选择顺序显示而非响应顺序', async () => {
    let finish!: (value: object) => void
    detail.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const pending = click('A')
    await click('A'); await click('A'); await click('B')
    expect(detail).toHaveBeenCalledTimes(2)
    expect(score).toHaveBeenCalledTimes(2)
    finish(result('A')); await pending; await nextTick()
    expect(headers()).toEqual(['基金A', '基金B'])
  })

  it.each(['取消', '离页'])('%s后不弹出迟到的错误', async action => {
    let fail!: (error: Error) => void
    detail.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
    const pending = click('A')
    if (action === '取消') await click('A')
    else unmount()
    fail(new Error('timeout')); await pending
    expect(toast).not.toHaveBeenCalled()
  })
})
