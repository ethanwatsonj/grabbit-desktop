/** Stand-in for electron-store: settings kept in memory. */
export default class Store {
  private data: Record<string, unknown>
  constructor(options: { defaults?: Record<string, unknown> } = {}) {
    this.data = { ...options.defaults }
  }
  get(key: string): unknown {
    return this.data[key]
  }
  set(key: string, value: unknown): void {
    this.data[key] = value
  }
}
