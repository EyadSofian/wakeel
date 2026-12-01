/**
 * Real Studio screenshots (docs/marketing/asset-sources.md). Captured from the Studio's own screenshot
 * harness and mock API, with the workspace renamed to a synthetic one; never drawn or generated. A shot whose
 * file is missing renders nothing, never a stand-in.
 */
export type ProductShotId = "canvas" | "agent" | "trace" | "deliveries" | "evals" | "models" | "rtl" | "versions";

export interface ProductShot {
  id: ProductShotId;
  file: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
}

export const productShots: Record<ProductShotId, ProductShot> = {
  canvas: {
    id: "canvas",
    file: "/product/canvas.jpg",
    width: 1920,
    height: 1200,
    alt: "Wakeelk Studio canvas with a greeting node, an order assistant node and a shipping FAQ node, the node library on the left and the emulator on the right.",
    caption: "Studio canvas, node library and emulator. Sample data.",
  },
  agent: {
    id: "agent",
    file: "/product/agent.jpg",
    width: 1920,
    height: 1200,
    alt: "The inspector for an Autonomous node showing its instructions, tools and variables.",
    caption: "Autonomous node inspector: instructions, tools and exits. Sample data.",
  },
  trace: {
    id: "trace",
    file: "/product/trace.jpg",
    width: 1920,
    height: 1200,
    alt: "The emulator with a turn's trace: each step with its duration.",
    caption: "A turn's trace in the emulator. Sample data.",
  },
  deliveries: {
    id: "deliveries",
    file: "/product/deliveries.jpg",
    width: 1920,
    height: 1200,
    alt: "A Bridge connection's webhook delivery log with status and attempts for each delivery.",
    caption: "Webhook delivery log for a Bridge connection. Sample data.",
  },
  evals: {
    id: "evals",
    file: "/product/evals.jpg",
    width: 1920,
    height: 1200,
    alt: "Evaluation review screen listing test cases and their results.",
    caption: "Evaluation review. Sample data.",
  },
  models: {
    id: "models",
    file: "/product/models.jpg",
    width: 1920,
    height: 1444,
    alt: "Workspace model settings listing model providers and keys, with key values hidden.",
    caption: "Model settings. Sample data; keys are never shown.",
  },
  rtl: {
    id: "rtl",
    file: "/product/rtl.jpg",
    width: 1920,
    height: 1200,
    alt: "The emulator showing an Arabic conversation rendered right to left beside the canvas.",
    caption: "An Arabic test conversation in the emulator. Sample data.",
  },
  versions: {
    id: "versions",
    file: "/product/versions.jpg",
    width: 1920,
    height: 1200,
    alt: "The versions list: three published versions, the live one marked, with compare, restore and roll back actions.",
    caption: "Published versions with compare, restore and roll back. Sample data.",
  },
};

/**
 * Captured on 2026-12-01 with `MARKETING_SAMPLE_NAMES=1` and the Studio's shots project (see
 * docs/marketing/asset-sources.md). The evaluations screen's fixture is too sparse to show, so it is
 * left out rather than staged.
 */
export const capturedShots: readonly ProductShotId[] = [
  "canvas",
  "agent",
  "trace",
  "deliveries",
  "models",
  "rtl",
  "versions",
];

export function shot(id: ProductShotId | undefined): ProductShot | null {
  if (!id || !capturedShots.includes(id)) return null;
  return productShots[id];
}
