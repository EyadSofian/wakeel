import type { Locale } from "../i18n";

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
  /** The Arabic edition's own capture; without one, both editions show the same file. */
  ar?: { file: string; alt: string };
}

/**
 * Studio v2 screens, cropped to the screen's content (the sidebar with the workspace and the signed-in
 * person is cut away) from the Studio's own screenshot baselines. The fixtures are a fictional online
 * store; see docs/marketing/asset-sources.md for the exact baseline behind each file.
 */
export const productShots: Record<ProductShotId, ProductShot> = {
  "vibe-create": {
    id: "vibe-create",
    file: "/product/create-en.webp",
    width: 1660,
    height: 1162,
    alt: "The new-agent screen: a website address, a drop zone for documents and one sentence about the job.",
    ar: {
      file: "/product/create-ar.webp",
      alt: "شاشة الوكيل الجديد: عنوان الموقع، ومكان إفلات المستندات، وجملة واحدة عن المهمة.",
    },
    caption: "Creating an agent from a website and documents. Sample data.",
  },
  "knowledge-stages": {
    id: "knowledge-stages",
    file: "/product/learn-en.webp",
    width: 1660,
    height: 976,
    alt: "An agent being built: 42 pages found on the website, 17 read so far, and a live count for each stage.",
    ar: {
      file: "/product/learn-ar.webp",
      alt: "وكيل قيد البناء: عُثر على ٤٢ صفحة في الموقع وقُرئ منها ١٧، مع عدد مباشر لكل مرحلة.",
    },
    caption: "Knowledge being read, stage by stage. Sample data.",
  },
  "test-run": {
    id: "test-run",
    file: "/product/test-en.webp",
    width: 1660,
    height: 975,
    ar: {
      file: "/product/test-ar.webp",
      alt: "محادثة الاختبار تجيب عن سؤال حول طلب، وبجانبها مخطط الوكيل وخطوات التشغيل مع مدة كل خطوة.",
    },
    alt: "The test chat answering a question about an order, beside the agent's graph and the run's steps: a knowledge search, two model calls and an orders table lookup, each with its duration.",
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

/** The home page's suite panels, one capture per edition (`Suite.tsx`). */
export const SUITE_SHOTS = ["inbox", "deals", "webchat"].flatMap((n) => [
  `/product/${n}-en.webp`,
  `/product/${n}-ar.webp`,
]);

export function shot(id: ProductShotId | undefined, l: Locale): ProductShot | null {
  if (!id || !capturedShots.includes(id)) return null;
  const s = productShots[id];
  return l === "ar" && s.ar ? { ...s, ...s.ar } : s;
}
