/** A canvas 2D context that only records what is asked of it (jsdom has no canvas). */
export interface Call {
  name: string;
  args: unknown[];
}
export interface FakeContext {
  ctx: CanvasRenderingContext2D;
  calls: Call[];
  /** The value of a property when it was set, in order (`globalAlpha`, `lineWidth`…). */
  sets: { name: string; value: unknown }[];
  count: (name: string) => number;
}

export function fakeContext(): FakeContext {
  const calls: Call[] = [];
  const sets: { name: string; value: unknown }[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get:
      (_target, name: string) =>
      (...args: unknown[]) => {
        calls.push({ name, args });
      },
    set: (_target, name: string, value: unknown) => {
      sets.push({ name, value });
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, sets, count: (name) => calls.filter((call) => call.name === name).length };
}

/** Lets `canvas.getContext('2d')` answer with `fake` for the length of a test. */
export function stubCanvas(fake: FakeContext): () => void {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => fake.ctx) as unknown as typeof original;
  return () => {
    HTMLCanvasElement.prototype.getContext = original;
  };
}
