import {
  Airplane,
  Bank,
  Briefcase,
  Buildings,
  Car,
  ChatCircle,
  GraduationCap,
  Headset,
  Heart,
  HouseLine,
  type Icon,
  Lightning,
  Robot,
  ShoppingBag,
  Stethoscope,
  Storefront,
  Wrench,
} from "@phosphor-icons/react";
import { AGENT_COLORS, AGENT_ICONS, type AgentAppearance } from "@wakeel/contracts/browser";

/**
 * An agent's face (ADR-083): the icon and colour its owner chose, the same everywhere it appears
 * (home, sidebar, graph, test chat). Without a choice, the robot in a colour picked from the id, as
 * before, so existing agents keep their look.
 */

export const ICONS: Record<(typeof AGENT_ICONS)[number], { icon: Icon; label: string }> = {
  robot: { icon: Robot, label: "Robot" },
  headset: { icon: Headset, label: "Support" },
  storefront: { icon: Storefront, label: "Shop" },
  "graduation-cap": { icon: GraduationCap, label: "Education" },
  briefcase: { icon: Briefcase, label: "Business" },
  stethoscope: { icon: Stethoscope, label: "Health" },
  "house-line": { icon: HouseLine, label: "Real estate" },
  car: { icon: Car, label: "Cars" },
  airplane: { icon: Airplane, label: "Travel" },
  "shopping-bag": { icon: ShoppingBag, label: "Retail" },
  "chat-circle": { icon: ChatCircle, label: "Chat" },
  lightning: { icon: Lightning, label: "Fast" },
  buildings: { icon: Buildings, label: "Company" },
  bank: { icon: Bank, label: "Finance" },
  wrench: { icon: Wrench, label: "Service" },
  heart: { icon: Heart, label: "Care" },
};

type Color = (typeof AGENT_COLORS)[number];
export const TONES: Record<Color, { tile: string; swatch: string; label: string }> = {
  ai: { tile: "bg-cat-ai-subtle text-cat-ai", swatch: "bg-cat-ai", label: "Turquoise" },
  logic: { tile: "bg-cat-logic-subtle text-cat-logic", swatch: "bg-cat-logic", label: "Blue" },
  tool: { tile: "bg-cat-tool-subtle text-cat-tool", swatch: "bg-cat-tool", label: "Orange" },
  trigger: { tile: "bg-cat-trigger-subtle text-cat-trigger", swatch: "bg-cat-trigger", label: "Green" },
  human: { tile: "bg-cat-human-subtle text-cat-human", swatch: "bg-cat-human", label: "Rose" },
  flow: { tile: "bg-cat-flow-subtle text-cat-flow", swatch: "bg-cat-flow", label: "Slate" },
};

const FALLBACK: Color[] = ["ai", "logic", "tool", "trigger", "human"];

/** The icon and tile classes an agent shows. */
export function agentLook(appearance: AgentAppearance | null | undefined, botId: string): { icon: Icon; tile: string } {
  if (appearance) return { icon: ICONS[appearance.icon].icon, tile: TONES[appearance.color].tile };
  const color = FALLBACK[[...botId].reduce((a, c) => a + c.charCodeAt(0), 0) % FALLBACK.length] as Color;
  return { icon: Robot, tile: TONES[color].tile };
}

export function AgentAvatar({
  appearance,
  botId,
  className = "wk-agent-card-avatar",
  iconClassName = "size-icon-lg",
}: {
  appearance: AgentAppearance | null | undefined;
  botId: string;
  className?: string;
  iconClassName?: string;
}) {
  const look = agentLook(appearance, botId);
  const Glyph = look.icon;
  return (
    <span className={`${className} ${look.tile}`} aria-hidden="true">
      <Glyph className={iconClassName} weight="duotone" />
    </span>
  );
}

/** Choose the icon and colour: two radio groups, keyboard first (arrow keys move within a group). */
export function AppearancePicker({
  value,
  botId,
  onChange,
}: {
  value: AgentAppearance | undefined;
  botId: string;
  onChange(next: AgentAppearance): void;
}) {
  const current: AgentAppearance = value ?? { icon: "robot", color: "ai" };
  const tone = TONES[current.color];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-5">
        <AgentAvatar appearance={value ?? null} botId={botId} className="wk-appearance-preview" />
        <p className="text-small text-secondary">Shown on the home page, in the sidebar, on the graph and in chats.</p>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-small font-medium text-primary">Icon</legend>
        <div className="wk-icon-grid">
          {AGENT_ICONS.map((name) => {
            const { icon: Glyph, label } = ICONS[name];
            const on = current.icon === name;
            return (
              <label
                key={name}
                className={`wk-icon-choice ${on ? `wk-icon-choice-on ${tone.tile}` : ""}`}
                title={label}
              >
                <input
                  type="radio"
                  name="agent-icon"
                  value={name}
                  checked={on}
                  onChange={() => onChange({ ...current, icon: name })}
                  className="sr-only"
                />
                <Glyph className="size-icon-lg" weight={on ? "duotone" : "regular"} aria-hidden="true" />
                <span className="sr-only">{label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-small font-medium text-primary">Colour</legend>
        <div className="flex flex-wrap gap-3">
          {AGENT_COLORS.map((color) => {
            const on = current.color === color;
            return (
              <label key={color} className={`wk-swatch ${on ? "wk-swatch-on" : ""}`} title={TONES[color].label}>
                <input
                  type="radio"
                  name="agent-color"
                  value={color}
                  checked={on}
                  onChange={() => onChange({ ...current, color })}
                  className="sr-only"
                />
                <span className={`wk-swatch-dot ${TONES[color].swatch}`} aria-hidden="true" />
                <span className="sr-only">{TONES[color].label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
