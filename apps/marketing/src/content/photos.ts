/**
 * Illustrative photography, generated at build time with scripts/generate-images.ts (OpenAI GPT Image)
 * and reviewed by a person before it is listed here. People shown are not customers or employees;
 * sections that show them carry one short "photos are illustrative" note (owner asked for no badge on each photo).
 */
export interface Photo {
  id: string;
  file: string;
  width: number;
  height: number;
  alt: string;
}

const W = 1536;
const H = 1024;

export const photos: Record<string, Photo> = {
  "concept-build": {
    id: "concept-build",
    file: "/photos/concept-build.webp",
    width: W,
    height: H,
    alt: "Clay tiles arranged like a flowchart on a grid.",
  },
  "concept-knowledge": {
    id: "concept-knowledge",
    file: "/photos/concept-knowledge.webp",
    width: W,
    height: H,
    alt: "Documents connected by threads to a single speech bubble.",
  },
  "concept-connect": {
    id: "concept-connect",
    file: "/photos/concept-connect.webp",
    width: W,
    height: H,
    alt: "Several blocks plugged into one central hub.",
  },
  "concept-handoff": {
    id: "concept-handoff",
    file: "/photos/concept-handoff.webp",
    width: W,
    height: H,
    alt: "A speech bubble crossing a bridge between two platforms.",
  },
  "concept-languages": {
    id: "concept-languages",
    file: "/photos/concept-languages.webp",
    width: W,
    height: H,
    alt: "Two interlocking speech bubbles with abstract strokes.",
  },
  "concept-observe": {
    id: "concept-observe",
    file: "/photos/concept-observe.webp",
    width: W,
    height: H,
    alt: "A magnifying lens over a timeline of beads.",
  },
  "concept-security": {
    id: "concept-security",
    file: "/photos/concept-security.webp",
    width: W,
    height: H,
    alt: "Nested boxes protecting a small key.",
  },
  "customer-support": {
    id: "customer-support",
    file: "/photos/customer-support.webp",
    width: W,
    height: H,
    alt: "A support agent answering customers at a shared office desk.",
  },
  sales: {
    id: "sales",
    file: "/photos/sales.webp",
    width: W,
    height: H,
    alt: "A salesperson on a call while checking a laptop.",
  },
  ecommerce: {
    id: "ecommerce",
    file: "/photos/ecommerce.webp",
    width: W,
    height: H,
    alt: "An online-shop owner packing an order next to a laptop.",
  },
  education: {
    id: "education",
    file: "/photos/education.webp",
    width: W,
    height: H,
    alt: "A course advisor and a student looking at a laptop.",
  },
  enterprise: {
    id: "enterprise",
    file: "/photos/enterprise.webp",
    width: W,
    height: H,
    alt: "Colleagues discussing a process at a whiteboard.",
  },
  agencies: {
    id: "agencies",
    file: "/photos/agencies.webp",
    width: W,
    height: H,
    alt: "Two agency colleagues reviewing work on monitors.",
  },
};

/**
 * Second set, reviewed 2026-12-01 at full size and at the card crop: no readable text, no logos,
 * plausible anatomy. Concept still lifes (concept-*) and documentary-style people photos, generated
 * with gpt-image-2 from scripts/image-prompts.json after the owner asked for less AI-looking images.
 */
export const reviewedPhotos: readonly string[] = [
  "concept-build",
  "concept-knowledge",
  "concept-connect",
  "concept-handoff",
  "concept-languages",
  "concept-observe",
  "concept-security",
  "customer-support",
  "sales",
  "ecommerce",
  "education",
  "enterprise",
  "agencies",
];

export function photo(id: string): Photo | null {
  return reviewedPhotos.includes(id) ? (photos[id] ?? null) : null;
}

export const PHOTO_SIZE = { width: W, height: H } as const;
