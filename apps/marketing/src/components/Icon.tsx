import {
  BookOpen,
  Briefcase,
  Building,
  CircleCheck,
  Cpu,
  GraduationCap,
  Hand,
  Headset,
  MessagesSquare,
  Plug,
  Route,
  ShieldCheck,
  Sparkles,
  Store,
  Table2,
  TrendingUp,
  Workflow,
} from "lucide-react";
import type { IconName } from "../content/platform";

const ICONS = {
  workflow: Workflow,
  sparkles: Sparkles,
  book: BookOpen,
  table: Table2,
  plug: Plug,
  hand: Hand,
  route: Route,
  check: CircleCheck,
  cpu: Cpu,
  shield: ShieldCheck,
  message: MessagesSquare,
  store: Store,
  graduation: GraduationCap,
  building: Building,
  briefcase: Briefcase,
  headset: Headset,
  trending: TrendingUp,
} as const;

/** Lucide, stroke 1.75, never filled (design system §2.3). Decorative: the label is always next to it. */
export function Icon({ name, size = 20 }: { name: IconName; size?: 16 | 20 | 24 }) {
  const C = ICONS[name];
  return <C size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" />;
}
