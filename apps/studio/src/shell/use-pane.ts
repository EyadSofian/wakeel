import { type PaneSpec, paneKey, usePaneSize } from "@wakeel/ui";
import { useSession } from "../api/queries";

/**
 * One resizable pane's size for the signed-in person (ADR-101): kept in this browser under their
 * own key, so two people sharing a computer each keep their layout.
 */
export function usePane(name: string, spec: PaneSpec) {
  const session = useSession();
  const pane = usePaneSize(paneKey(name, session.data?.user?.id), spec);
  return { ...pane, spec };
}
