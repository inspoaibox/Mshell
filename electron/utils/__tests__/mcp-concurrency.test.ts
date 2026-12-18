import { describe, expect, it } from 'vitest'
import { KeyedConcurrencyLimiter } from '../mcp-concurrency'

const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

describe('KeyedConcurrencyLimiter', () => {
  it('limits concurrency per key and runs queued tasks in FIFO order', async () => {
    const limiter = new KeyedConcurrencyLimiter(3)
    const gates = Array.from({ length: 5 }, deferred)
    const started: number[] = []
    const runs = gates.map((gate, index) =>
      limiter.run('conn', undefined, async () => {
        started.push(index)
        await gate.promise
      })
    )
    const other = limiter.run('other', undefined, async () => 'free')
    await expect(other).resolves.toBe('free')
    await Promise.resolve()
    expect(started).toEqual([0, 1, 2])
    expect(limiter.queuedCount('conn')).toBe(2)
    gates[1].resolve()
    await runs[1]
    await new Promise((r) => setTimeout(r, 0))
    expect(started).toEqual([0, 1, 2, 3])
    gates.forEach((gate) => gate.resolve())
    await Promise.all(runs)
    expect(started).toEqual([0, 1, 2, 3, 4])
    expect(limiter.activeCount('conn')).toBe(0)
  })

  it('removes aborted waiters from the queue', async () => {
    const limiter = new KeyedConcurrencyLimiter(1)
    const gate = deferred()
    const first = limiter.run('conn', undefined, () => gate.promise)
    const controller = new AbortController()
    let ran = false
    const queued = limiter.run('conn', controller.signal, async () => {
      ran = true
    })
    controller.abort()
    await expect(queued).rejects.toThrow('请求已取消')
    gate.resolve()
    await first
    expect(ran).toBe(false)
    expect(limiter.activeCount('conn')).toBe(0)
  })
})
