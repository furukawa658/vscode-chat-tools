export interface KeyedDebouncer<K, T> {
  schedule(key: K, value: T): void;
  cancel(key: K): void;
  dispose(): void;
}

export function createKeyedDebouncer<K, T>(callback: (value: T) => void | Promise<void>, delayMs: number): KeyedDebouncer<K, T> {
  const timers = new Map<K, ReturnType<typeof setTimeout>>();

  const cancel = (key: K) => {
    const timer = timers.get(key);
    if (timer) clearTimeout(timer);
    timers.delete(key);
  };

  return {
    schedule(key, value) {
      cancel(key);
      timers.set(key, setTimeout(() => {
        timers.delete(key);
        void callback(value);
      }, Math.max(0, delayMs)));
    },
    cancel,
    dispose() {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
}
