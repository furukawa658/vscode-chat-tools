export interface KeyedDebouncer<K, T> {
  schedule(key: K, value: T): void;
  cancel(key: K): void;
  dispose(): void;
}

export function createKeyedDebouncer<K, T>(callback: (value: T) => void | Promise<void>, delayMs: number, concurrency = 1): KeyedDebouncer<K, T> {
  const timers = new Map<K, ReturnType<typeof setTimeout>>();
  const pending = new Map<K, T>();
  const running = new Set<K>();
  const queued = new Set<K>();
  const queue: K[] = [];
  const limit = Math.max(1, Math.floor(concurrency));
  let disposed = false;
  let active = 0;

  const enqueue = (key: K) => {
    if (disposed || queued.has(key) || running.has(key) || !pending.has(key)) return;
    queued.add(key);
    queue.push(key);
    drain();
  };

  const drain = () => {
    if (disposed) return;
    while (active < limit) {
      const key = queue.shift();
      if (key === undefined) break;
      queued.delete(key);
      if (running.has(key) || timers.has(key) || !pending.has(key)) continue;
      const value = pending.get(key)!;
      pending.delete(key);
      running.add(key);
      active += 1;
      void Promise.resolve(callback(value)).finally(() => {
        running.delete(key);
        if (disposed) return;
        active -= 1;
        if (!timers.has(key)) enqueue(key);
        drain();
      });
    }
  };

  const cancel = (key: K) => {
    const timer = timers.get(key);
    if (timer) clearTimeout(timer);
    timers.delete(key);
    pending.delete(key);
  };

  return {
    schedule(key, value) {
      if (disposed) return;
      const timer = timers.get(key);
      if (timer) clearTimeout(timer);
      pending.set(key, value);
      timers.set(key, setTimeout(() => {
        timers.delete(key);
        enqueue(key);
      }, Math.max(0, delayMs)));
    },
    cancel,
    dispose() {
      disposed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      pending.clear();
      queued.clear();
      queue.length = 0;
      running.clear();
      active = 0;
    },
  };
}
