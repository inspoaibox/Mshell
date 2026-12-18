/**
 * 按键（connectionId）限制并发：超过上限的任务按 FIFO 排队，排队中的任务可被 AbortSignal 取消。
 * 防止 Agent 并发调用耗尽同一 SSH 连接的通道。
 */
export class KeyedConcurrencyLimiter {
  private active = new Map<string, number>()
  private queues = new Map<string, Array<{ resolve: () => void; detach: () => void }>>()

  constructor(private readonly limit: number) {}

  activeCount(key: string): number {
    return this.active.get(key) || 0
  }

  queuedCount(key: string): number {
    return this.queues.get(key)?.length || 0
  }

  async run<T>(key: string, signal: AbortSignal | undefined, task: () => Promise<T>): Promise<T> {
    await this.acquire(key, signal)
    try {
      return await task()
    } finally {
      this.release(key)
    }
  }

  acquire(key: string, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(new Error('请求已取消'))
    const current = this.active.get(key) || 0
    if (current < this.limit) {
      this.active.set(key, current + 1)
      return Promise.resolve()
    }

    return new Promise<void>((resolve, reject) => {
      const queue = this.queues.get(key) || []
      this.queues.set(key, queue)
      const onAbort = () => {
        const index = queue.indexOf(waiter)
        if (index >= 0) queue.splice(index, 1)
        if (!queue.length) this.queues.delete(key)
        reject(new Error('请求已取消'))
      }
      const waiter = {
        resolve,
        detach: () => signal?.removeEventListener('abort', onAbort)
      }
      queue.push(waiter)
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }

  release(key: string): void {
    const queue = this.queues.get(key)
    const next = queue?.shift()
    if (queue && !queue.length) this.queues.delete(key)
    if (next) {
      // 名额直接移交给下一个等待者，active 计数不变
      next.detach()
      next.resolve()
      return
    }
    const current = (this.active.get(key) || 1) - 1
    if (current > 0) this.active.set(key, current)
    else this.active.delete(key)
  }
}
