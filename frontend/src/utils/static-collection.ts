import { ApiError } from '@/api/request'

export const STATIC_CHUNK_CONCURRENCY = 6

/** Preserve manifest order while bounding each loader's active chunk work.
 * The caller owns the whole-loader deadline and aborts its active requests.
 */
export async function mapStaticCollection<T, R>(
  items: readonly T[],
  signal: AbortSignal,
  map: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (signal.aborted) throw new ApiError('请求已取消', 'cancelled')
  const results = new Array<R>(items.length)
  let next = 0
  let stopped = false
  let onAbort: (() => void) | undefined
  const cancelled = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      stopped = true
      reject(new ApiError('请求已取消', 'cancelled'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })

  async function worker() {
    while (!stopped && !signal.aborted && next < items.length) {
      const index = next++
      try {
        results[index] = await map(items[index], index)
      } catch (error) {
        // Set this before propagating failure so siblings cannot dequeue more.
        stopped = true
        throw error
      }
    }
  }

  try {
    await Promise.race([
      Promise.all(Array.from({ length: Math.min(STATIC_CHUNK_CONCURRENCY, items.length) }, worker)),
      cancelled,
    ])
    if (signal.aborted) throw new ApiError('请求已取消', 'cancelled')
    return results
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort)
  }
}

interface SharedLoad<T> {
  controller: AbortController
  users: number
  result: Promise<T>
}

/** One deadline for the manifest and all its parts. A fetch or a body reader
 * may ignore abort, so explicitly race the deadline and stop siblings on exit.
 */
async function loadWithDeadline<T>(load: (signal: AbortSignal) => Promise<T>, controller: AbortController) {
  const signal = controller.signal
  const timer = globalThis.setTimeout(() => controller.abort('timeout'), 12_000)
  let rejectOnAbort!: () => void
  try {
    const cancelled = new Promise<never>((_, reject) => {
      rejectOnAbort = () => reject(signal.reason === 'timeout'
        ? new ApiError('请求超时，请稍后重试', 'timeout')
        : new ApiError('请求已取消', 'cancelled'))
      signal.addEventListener('abort', rejectOnAbort, { once:true })
    })
    return await Promise.race([load(signal), cancelled])
  } finally {
    globalThis.clearTimeout(timer)
    signal.removeEventListener('abort', rejectOnAbort)
    controller.abort('finished')
  }
}

/** A separate instance per collection. Closing quick search, for example,
 * must not cancel the screener consuming the same version. Release the last
 * subscriber synchronously so a same-tick retry starts a new request.
 */
export function shareStaticLoad<T>(load: (signal: AbortSignal) => Promise<T>) {
  let pending: SharedLoad<T> | undefined
  return async (options?: { signal?: AbortSignal }): Promise<T> => {
    const signal = options?.signal
    if (signal?.aborted) throw new ApiError('请求已取消', 'cancelled')
    if (!pending) {
      const controller = new AbortController()
      const result = loadWithDeadline(load, controller).finally(() => {
        if (pending?.controller === controller) pending = undefined
      })
      pending = { controller, result, users:0 }
    }
    const job = pending
    job.users++
    let released = false
    function release() {
      if (released) return
      released = true
      if (--job.users === 0 && pending === job) {
        pending = undefined
        job.controller.abort('cancelled')
      }
    }
    let cancel: (() => void) | undefined
    try {
      if (!signal) return await job.result
      const aborted = new Promise<never>((_, reject) => {
        cancel = () => {
          reject(new ApiError('请求已取消', 'cancelled'))
          release()
        }
        if (signal.aborted) cancel()
        else signal.addEventListener('abort', cancel, { once:true })
      })
      return await Promise.race([job.result, aborted])
    } finally {
      if (cancel) signal?.removeEventListener('abort', cancel)
      release()
    }
  }
}
