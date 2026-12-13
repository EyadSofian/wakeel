import { useState } from "react";

/**
 * Keyset paging for a list that also has filters or a search term.
 *
 * The cursors belong to the `scope` they were collected under (the search term and filters, joined).
 * When the scope changes, the old cursors are ignored, so a new search starts on its first page: a
 * cursor from the old results would page into rows that no longer match. It is derived, not reset
 * in an effect, so no render ever shows the new search with the old cursor.
 */
export function useCursorPaging(scope: string) {
  const [state, setState] = useState<{ scope: string; cursors: string[] }>({ scope, cursors: [] });
  const cursors = state.scope === scope ? state.cursors : [];
  return {
    /** The cursor to send as `after`, or undefined on the first page. */
    after: cursors.at(-1),
    /** 1-based, for the "Page n" label. */
    page: cursors.length + 1,
    hasPrevious: cursors.length > 0,
    /** Moves to the page after the one whose last row has this cursor. */
    next: (lastId: string) => setState({ scope, cursors: [...cursors, lastId] }),
    previous: () => setState({ scope, cursors: cursors.slice(0, -1) }),
  };
}
