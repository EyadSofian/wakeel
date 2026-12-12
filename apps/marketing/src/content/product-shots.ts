/**
 * Real Studio screenshots (docs/marketing/asset-sources.md). Captured from the Studio's own screenshot
 * harness and mock API, with the workspace renamed to a synthetic one; never drawn or generated. A shot whose
 * file is missing renders nothing, never a stand-in.
 */
export type ProductShotId =
  | "vibe-create"
  | "knowledge-stages"
  | "test-run"
  | "build-graph"
  | "tool-approval"
  | "deliveries";

export interface ProductShot {
  id: ProductShotId;
  file: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
}

/**
 * Studio v2 screens, cropped to the screen's content (the sidebar with the workspace and the signed-in
 * person is cut away) from the Studio's own screenshot baselines. The fixtures are a fictional online
 * store; see docs/marketing/asset-sources.md for the exact baseline behind each file.
 */
export const productShots: Record<ProductShotId, ProductShot> = {
  "vibe-create": {
    id: "vibe-create",
    file: "/product/vibe-create.jpg",
    width: 1192,
    height: 836,
    alt: "The new-agent screen: a website field, a drop zone for documents and an optional description.",
    caption: "Creating an agent from a website and documents. Sample data.",
  },
  "knowledge-stages": {
    id: "knowledge-stages",
    file: "/product/knowledge-stages.jpg",
    width: 1376,
    height: 836,
    alt: "The knowledge screen: a website being read with its stages, a source with some pages that could not be read and why, and the upload queue.",
    caption: "Knowledge being read, stage by stage. Sample data.",
  },
  "test-run": {
    id: "test-run",
    file: "/product/test-run.jpg",
    width: 1192,
    height: 900,
    alt: "The test chat answering an Arabic question about an order, beside the agent's graph and the run's steps: a knowledge search, two model calls and an orders table lookup, each with its duration.",
    caption: "Testing the draft and seeing every step. Sample data.",
  },
  "build-graph": {
    id: "build-graph",
    file: "/product/build-graph.jpg",
    width: 1192,
    height: 900,
    alt: "The Build screen: the Wakeelk Architect with example requests on one side, and the agent drawn as a graph: the main agent, a returns specialist, an orders table, a help-centre knowledge base, an HTTP tool that needs approval and a handoff tool.",
    caption: "The Architect and the agent's graph. Sample data.",
  },
  "tool-approval": {
    id: "tool-approval",
    file: "/product/tool-approval.jpg",
    width: 1192,
    height: 900,
    alt: "An HTTP tool open in the settings drawer: its name, when the model should use it, the request address and headers, and “Ask a person before it runs” turned on.",
    caption: "A tool that waits for a person's approval. Sample data.",
  },
  deliveries: {
    id: "deliveries",
    file: "/product/deliveries.jpg",
    width: 1192,
    height: 660,
    alt: "A Chatwoot connection's Deliveries tab: each webhook event with its status, attempts, your server's response and, for failed ones, the problem and Send again.",
    caption: "Webhook deliveries for a connection. Sample data.",
  },
};

/** Every shot above has a file; a shot left out of this list renders nothing, never a stand-in. */
export const capturedShots: readonly ProductShotId[] = [
  "vibe-create",
  "knowledge-stages",
  "test-run",
  "build-graph",
  "tool-approval",
  "deliveries",
];

export function shot(id: ProductShotId | undefined): ProductShot | null {
  if (!id || !capturedShots.includes(id)) return null;
  return productShots[id];
}
