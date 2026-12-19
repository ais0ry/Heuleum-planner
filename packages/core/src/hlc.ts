/**
 * Hybrid logical clock. Timestamps sort lexicographically:
 *   "<wall ms, 13 digits>-<counter, 5 digits>-<node id>"
 * Used for per-field last-writer-wins merges across devices.
 */
export class Hlc {
  private wall = 0;
  private counter = 0;

  constructor(
    readonly node: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** Timestamp for a local event. */
  tick(): string {
    const pt = this.now();
    if (pt > this.wall) {
      this.wall = pt;
      this.counter = 0;
    } else {
      this.counter++;
    }
    return Hlc.format(this.wall, this.counter, this.node);
  }

  /** Advance past a timestamp received from another device. */
  receive(remote: string): void {
    const r = Hlc.parse(remote);
    if (!r) return;
    const pt = this.now();
    const wall = Math.max(this.wall, r.wall, pt);
    if (wall === this.wall && wall === r.wall) this.counter = Math.max(this.counter, r.counter) + 1;
    else if (wall === this.wall) this.counter++;
    else if (wall === r.wall) this.counter = r.counter + 1;
    else this.counter = 0;
    this.wall = wall;
  }

  static format(wall: number, counter: number, node: string): string {
    return `${String(wall).padStart(13, '0')}-${String(counter).padStart(5, '0')}-${node}`;
  }

  static parse(ts: string): { wall: number; counter: number; node: string } | null {
    const m = /^(\d{13})-(\d{5})-(.+)$/.exec(ts);
    return m ? { wall: Number(m[1]), counter: Number(m[2]), node: m[3]! } : null;
  }

  static compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
  }
}
