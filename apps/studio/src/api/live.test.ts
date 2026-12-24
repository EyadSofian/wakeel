import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { keepLive, type LiveSource } from "./live";

class FakeSource {
  readyState = 1;
  closed = false;
  readonly #on = new Map<string, () => void>();
  addEventListener(type: string, run: () => void) {
    this.#on.set(type, run);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  emit(type: string, readyState = 1) {
    this.readyState = readyState;
    this.#on.get(type)?.();
  }
}

describe("keepLive", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const start = () => {
    const sources: FakeSource[] = [];
    const onChange = vi.fn();
    const stop = keepLive(
      () => {
        const s = new FakeSource();
        sources.push(s);
        return s as unknown as LiveSource;
      },
      "inbox",
      onChange,
    );
    const last = () => sources.at(-1) as FakeSource;
    return { sources, onChange, stop, last };
  };

  test("an event refreshes; the first connection alone does not", () => {
    const { onChange, last } = start();
    last().emit("open");
    expect(onChange).not.toHaveBeenCalled();
    last().emit("inbox");
    expect(onChange).toHaveBeenCalledOnce();
  });

  test("a connection the browser repeats refreshes, since what was missed is not replayed", () => {
    const { sources, onChange, last } = start();
    last().emit("open");
    last().emit("error", 0);
    last().emit("open");
    expect(onChange).toHaveBeenCalledOnce();
    expect(sources).toHaveLength(1);
  });

  test("a connection the browser gave up on is opened again, later each time, then refreshes", () => {
    const { sources, onChange, last } = start();
    last().emit("open");
    last().emit("error", 2);
    vi.advanceTimersByTime(2_999);
    expect(sources).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sources).toHaveLength(2);
    last().emit("error", 2);
    vi.advanceTimersByTime(3_000);
    expect(sources).toHaveLength(2);
    vi.advanceTimersByTime(3_000);
    expect(sources).toHaveLength(3);
    last().emit("open");
    expect(onChange).toHaveBeenCalledOnce();
  });

  test("leaving the page closes the stream and stops the retries", () => {
    const { sources, stop, last } = start();
    last().emit("error", 2);
    stop();
    vi.advanceTimersByTime(120_000);
    expect(sources).toHaveLength(1);
    expect(last().closed).toBe(true);
  });
});
