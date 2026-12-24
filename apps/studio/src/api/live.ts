/** The part of `EventSource` this uses, so a test can stand in for it. */
export type LiveSource = Pick<EventSource, "addEventListener" | "close" | "readyState">;

const CLOSED = 2;
const FIRST_RETRY_MS = 3_000;
const LAST_RETRY_MS = 60_000;

/**
 * Keeps a stream of "something changed" events open. The server does not replay what was missed, so
 * every connection after the first calls `onChange` as if an event had arrived. The browser repeats
 * a dropped connection by itself but gives up when the server answers with an error, as it does
 * while an api restarts; then this opens a new one, waiting longer each time.
 */
export function keepLive(open: () => LiveSource, event: string, onChange: () => void): () => void {
  let source: LiveSource;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wait = FIRST_RETRY_MS;
  let missed = false;
  const connect = () => {
    const current = open();
    source = current;
    current.addEventListener("open", () => {
      wait = FIRST_RETRY_MS;
      if (missed) onChange();
      missed = false;
    });
    current.addEventListener("error", () => {
      missed = true;
      if (current.readyState !== CLOSED) return;
      current.close();
      clearTimeout(timer);
      timer = setTimeout(connect, wait);
      wait = Math.min(wait * 2, LAST_RETRY_MS);
    });
    current.addEventListener(event, onChange);
  };
  connect();
  return () => {
    clearTimeout(timer);
    source.close();
  };
}
