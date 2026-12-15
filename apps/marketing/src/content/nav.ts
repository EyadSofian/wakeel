import { type Locale, localePath } from "../i18n";
import { SUPPORT_EMAIL } from "./commercial";
import { featuresFor, solutionsFor } from "./localized";
import type { IconName } from "./platform";
import { strings } from "./strings";

export interface NavLink {
  label: string;
  href: string;
  description?: string;
  icon?: IconName;
}

export interface NavGroup {
  label: string;
  /** Overview page for the group. */
  href: string;
  columns: readonly { heading: string; links: readonly NavLink[] }[];
}

export type NavItem = NavGroup | NavLink;

export const isGroup = (item: NavItem): item is NavGroup => "columns" in item;

const GROUPS = ["Build", "Know", "Connect", "Observe"] as const;

/** Header navigation in a locale; every href is already localised. */
export function navFor(l: Locale): readonly NavItem[] {
  const s = strings[l];
  const p = (path: string) => localePath(l, path);
  const features = featuresFor(l);
  return [
    {
      label: s.nav.platform,
      href: p("/platform/"),
      columns: GROUPS.map((g) => ({
        heading: s.nav.groups[g],
        links: features
          .filter((f) => f.group === g)
          .map((f) => ({ label: f.name, href: p(`/platform/${f.slug}/`), description: f.blurb, icon: f.icon })),
      })),
    },
    {
      label: s.nav.solutions,
      href: p("/solutions/"),
      columns: [
        {
          heading: s.nav.useCases,
          links: solutionsFor(l).map((x) => ({
            label: x.name,
            href: p(`/solutions/${x.slug}/`),
            description: x.blurb,
            icon: x.icon,
          })),
        },
      ],
    },
    { label: s.nav.integrations, href: p("/integrations/") },
    { label: s.nav.pricing, href: p("/pricing/") },
    {
      label: s.nav.company,
      href: p("/about/"),
      columns: [
        {
          heading: s.nav.company,
          links: [
            { label: s.nav.about[0] ?? "", href: p("/about/"), description: s.nav.about[1], icon: "message" },
            { label: s.nav.security[0] ?? "", href: p("/security/"), description: s.nav.security[1], icon: "shield" },
            { label: s.nav.contact[0] ?? "", href: p("/contact/"), description: s.nav.contact[1], icon: "message" },
            { label: s.nav.legal[0] ?? "", href: p("/legal/"), description: s.nav.legal[1], icon: "book" },
          ],
        },
      ],
    },
  ];
}

/**
 * Studio sign-in for existing customers. The Studio serves wakeelk.org today; when the public site
 * takes the apex domain this moves with it.
 */
export const STUDIO_SIGN_IN = "https://wakeelk.org/sign-in";

/**
 * Take a demo: where a new visitor goes (ADR-078 §9).
 *
 * An absolute URL, like the sign-in link above, because this is a Studio route and not a page
 * of this site. `localePath` leaves it alone, which matters: it would otherwise become
 * `/ar/sign-up`, which Caddy forwards back to this site and which does not exist here.
 *
 * The screen it opens explains the 48-hour trial and signs people in with Google. It is not a
 * checkout: no price is charged and no card is asked for, so this does not depend on C1 or on
 * ADR-077, both of which still keep the *paid* CTAs on /contact.
 */
export const STUDIO_TAKE_A_DEMO = "https://wakeelk.org/sign-up";

export function ctasFor(l: Locale) {
  const s = strings[l];
  return {
    primary: { label: s.ctas.primary, href: STUDIO_TAKE_A_DEMO },
    secondary: { label: s.ctas.secondary, href: localePath(l, "/platform/") },
    signIn: { label: s.ctas.signIn, href: STUDIO_SIGN_IN },
  } as const;
}

export function footerFor(l: Locale): readonly { heading: string; links: readonly NavLink[] }[] {
  const c = strings[l].footer.cols;
  const p = (path: string) => localePath(l, path);
  return [
    {
      heading: c.platform,
      links: [
        { label: c.overview, href: p("/platform/") },
        ...featuresFor(l).map((f) => ({ label: f.name, href: p(`/platform/${f.slug}/`) })),
      ],
    },
    {
      heading: c.solutions,
      links: [
        { label: c.overview, href: p("/solutions/") },
        ...solutionsFor(l).map((x) => ({ label: x.name, href: p(`/solutions/${x.slug}/`) })),
      ],
    },
    {
      heading: c.integrations,
      links: [
        { label: c.all, href: p("/integrations/") },
        { label: c.channels, href: p("/integrations/channels/") },
        { label: c.models, href: p("/integrations/llm-providers/") },
        { label: "Chatwoot", href: p("/integrations/chatwoot/") },
        { label: c.restApi, href: p("/integrations/rest-api/") },
      ],
    },
    {
      heading: c.company,
      links: [
        { label: c.about, href: p("/about/") },
        { label: c.pricing, href: p("/pricing/") },
        { label: c.security, href: p("/security/") },
        { label: c.contact, href: p("/contact/") },
        { label: SUPPORT_EMAIL, href: `mailto:${SUPPORT_EMAIL}` },
      ],
    },
    {
      heading: c.legal,
      links: [
        { label: c.legalOverview, href: p("/legal/") },
        { label: c.terms, href: p("/legal/terms/") },
        { label: c.privacy, href: p("/legal/privacy/") },
        { label: c.refunds, href: p("/legal/refunds/") },
        { label: c.aup, href: p("/legal/acceptable-use/") },
        { label: c.cookies, href: p("/legal/cookies/") },
      ],
    },
  ];
}
