import { BRAND } from "@wakeel/config/brand";
import { Dropdown, type DropdownOption, WakeelkIcon } from "@wakeel/ui";
import { ChevronDown, Menu, X } from "lucide-react";
import { type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { useStrings } from "../../content/localized";
import { ctasFor, isGroup, type NavGroup, navFor } from "../../content/nav";
import { alternatePath, type Locale, localePath, useLocale } from "../../i18n";
import { menu } from "../../motion";
import { Button } from "../Button";
import { Icon } from "../Icon";
import "./header.css";

export function Brand() {
  const l = useLocale();
  const s = useStrings();
  return (
    <a className="mk-brand" href={localePath(l, "/")} aria-label={s.brandHome}>
      <img src="/brand/wakeelk-mark.png" alt="" width={1000} height={600} className="mk-brand__mark" />
      <span className="mk-brand__name">{l === "ar" ? BRAND.nameAr : BRAND.name}</span>
    </a>
  );
}

/**
 * Same control as the Studio's language picker (`LanguageSwitcher` in apps/studio): the shared
 * Dropdown with a globe, each language written in its own script. Choosing the other language is a
 * navigation, because every page exists in both locales as its own URL.
 */
const LANG_OPTIONS: readonly DropdownOption<Locale>[] = [
  { value: "en", label: "English", lang: "en" },
  { value: "ar", label: "العربية", lang: "ar" },
];

function LangSwitch({ current }: { current: string }) {
  const l = useLocale();
  const s = useStrings();
  return (
    <Dropdown
      value={l}
      options={LANG_OPTIONS}
      onChange={(next) => {
        if (next !== l) window.location.assign(alternatePath(current));
      }}
      label={s.langSwitch.menuLabel}
      dir={l === "ar" ? "rtl" : "ltr"}
      size="large"
      quiet
      icon={<WakeelkIcon name="globe" className="wk-dropdown-icon mk-dropdown-icon" />}
    />
  );
}

function MegaPanel({ group, id, onNavigate }: { group: NavGroup; id: string; onNavigate: () => void }) {
  const s = useStrings();
  return (
    <div className="mk-mega" id={id} data-columns={group.columns.length}>
      {group.columns.map((col) => (
        <div key={col.heading} className="mk-mega__col">
          <p className="mk-mega__heading">{col.heading}</p>
          <ul className="mk-mega__list">
            {col.links.map((x) => (
              <li key={x.href}>
                <a className="mk-mega__link" href={x.href} onClick={onNavigate}>
                  {x.icon ? (
                    <span className="mk-icon-tile mk-mega__tile">
                      <Icon name={x.icon} size={16} />
                    </span>
                  ) : null}
                  <span>
                    <span className="mk-mega__label">{x.label}</span>
                    {x.description ? <span className="mk-mega__desc">{x.description}</span> : null}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <a className="mk-mega__overview mk-link" href={group.href} onClick={onNavigate}>
        {s.nav.overview(group.label)}
      </a>
    </div>
  );
}

function DesktopNav({ current }: { current: string }) {
  const l = useLocale();
  const s = useStrings();
  const items = navFor(l);
  const [open, setOpen] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const baseId = useId();
  // Hover intent: open on mouse hover, close shortly after the pointer leaves the nav.
  const hoverTimer = useRef<number | undefined>(undefined);
  const hoverOpen = (label: string) => (e: { pointerType: string }) => {
    if (e.pointerType !== "mouse") return;
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setOpen(label), menu.hoverOpen * 1000);
  };
  const hoverClose = (e: { pointerType: string }) => {
    if (e.pointerType !== "mouse") return;
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setOpen(null), menu.hoverClose * 1000);
  };
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen((was) => {
      if (was && restoreFocus) triggers.current.get(was)?.focus();
      return null;
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!navRef.current?.contains(e.target as Node)) close(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>, label: string, panelId: string) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(label);
      requestAnimationFrame(() => document.getElementById(panelId)?.querySelector<HTMLElement>("a")?.focus());
    }
  };

  return (
    <nav
      ref={navRef}
      className="mk-nav"
      aria-label={s.nav.main}
      onPointerLeave={hoverClose}
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(null);
      }}
    >
      <ul className="mk-nav__list">
        {items.map((item, idx) => {
          const active = current.startsWith(item.href) && item.href !== localePath(l, "/");
          if (!isGroup(item)) {
            return (
              <li key={item.href} onPointerEnter={hoverClose}>
                <a className="mk-nav__item" href={item.href} aria-current={active ? "page" : undefined}>
                  {item.label}
                </a>
              </li>
            );
          }
          const panelId = `${baseId}-g${idx}`;
          const expanded = open === item.label;
          return (
            <li
              key={item.href}
              className="mk-nav__group"
              onPointerEnter={hoverOpen(item.label)}
              onPointerLeave={(e) => {
                if (e.pointerType === "mouse") window.clearTimeout(hoverTimer.current);
              }}
            >
              <button
                ref={(n) => {
                  if (n) triggers.current.set(item.label, n);
                }}
                type="button"
                className="mk-nav__item"
                aria-expanded={expanded}
                aria-controls={panelId}
                data-active={active || undefined}
                onClick={() => setOpen(expanded ? null : item.label)}
                onKeyDown={(e) => onTriggerKey(e, item.label, panelId)}
              >
                {item.label}
                <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="mk-nav__chevron" />
              </button>
              <div className="mk-nav__panel" hidden={!expanded}>
                <MegaPanel group={item} id={panelId} onNavigate={() => setOpen(null)} />
              </div>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function MobileNav({ current }: { current: string }) {
  const l = useLocale();
  const s = useStrings();
  const items = navFor(l);
  const ctas = ctasFor(l);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLDivElement>(null);
  const drawerId = useId();

  useEffect(() => {
    if (!open) return;
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    drawer.current?.querySelector<HTMLElement>("summary, a")?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
      if (e.key === "Tab" && drawer.current) {
        const all = [...drawer.current.querySelectorAll<HTMLElement>("a[href], summary, button:not([disabled])")];
        const focusable = all.filter((el) => el.offsetParent !== null);
        const first = focusable[0];
        const last = focusable.at(-1);
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          button.current?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          button.current?.focus();
        }
      }
    };
    const onWide = () => {
      if (window.matchMedia("(min-width: 1024px)").matches) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onWide);
    return () => {
      document.documentElement.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onWide);
    };
  }, [open]);

  return (
    <div className="mk-mobile">
      <LangSwitch current={current} />
      <button
        ref={button}
        type="button"
        className="mk-mobile__toggle"
        aria-expanded={open}
        aria-controls={drawerId}
        aria-label={open ? s.nav.closeMenu : s.nav.openMenu}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? (
          <X size={20} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Menu size={20} strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>
      <div ref={drawer} id={drawerId} className="mk-drawer" hidden={!open}>
        <nav aria-label={s.nav.main}>
          <ul className="mk-drawer__list">
            {items.map((item) =>
              isGroup(item) ? (
                <li key={item.href}>
                  <details className="mk-drawer__group">
                    <summary className="mk-drawer__item">
                      {item.label}
                      <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" className="mk-drawer__chevron" />
                    </summary>
                    <ul className="mk-drawer__sub">
                      <li>
                        <a href={item.href} onClick={() => setOpen(false)}>
                          {s.nav.overview(item.label)}
                        </a>
                      </li>
                      {item.columns
                        .flatMap((c) => c.links)
                        .map((x) => (
                          <li key={x.href}>
                            <a href={x.href} onClick={() => setOpen(false)}>
                              {x.label}
                            </a>
                          </li>
                        ))}
                    </ul>
                  </details>
                </li>
              ) : (
                <li key={item.href}>
                  <a className="mk-drawer__item" href={item.href} onClick={() => setOpen(false)}>
                    {item.label}
                  </a>
                </li>
              ),
            )}
          </ul>
        </nav>
        <div className="mk-drawer__ctas">
          <Button href={ctas.primary.href} size="large">
            {ctas.primary.label}
          </Button>
          <Button href={ctas.signIn.href} variant="secondary" size="large">
            {ctas.signIn.label}
          </Button>
        </div>
      </div>
    </div>
  );
}

/*
 * The header steps aside while the reader scrolls down and comes back on the way up (owner,
 * 2026-12-11: the sticky bar covered the price book). It stays put while anything in it has focus.
 */
function useHideOnScroll(ref: { current: HTMLElement | null }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const y = window.scrollY;
        const dy = y - last;
        if (Math.abs(dy) < 8) return;
        last = y;
        const busy = ref.current?.contains(document.activeElement) ?? false;
        setHidden(dy > 0 && y > 160 && !busy);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, [ref]);
  return [hidden, setHidden] as const;
}

export function Header({ current }: { current: string }) {
  const ctas = ctasFor(useLocale());
  const self = useRef<HTMLElement>(null);
  const [hidden, setHidden] = useHideOnScroll(self);
  return (
    <header ref={self} className="mk-header" data-hidden={hidden || undefined} onFocusCapture={() => setHidden(false)}>
      <div className="mk-container mk-header__inner">
        <Brand />
        <DesktopNav current={current} />
        <div className="mk-header__ctas">
          <LangSwitch current={current} />
          {/* Customers sign in to the Studio; "Explore the platform" stays in the hero, and the nav
              already opens Platform, so the header's quiet action is sign-in. */}
          <Button href={ctas.signIn.href} variant="secondary">
            {ctas.signIn.label}
          </Button>
          <Button href={ctas.primary.href}>{ctas.primary.label}</Button>
        </div>
        <MobileNav current={current} />
      </div>
    </header>
  );
}
