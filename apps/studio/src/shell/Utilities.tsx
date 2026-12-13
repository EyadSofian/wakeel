import { Moon, ShieldCheck, SignOut as SignOutIcon, Sun, UserGear } from "@phosphor-icons/react";
import { useNavigate } from "@tanstack/react-router";
import { FrameAccountMenu, FrameUtilities, LanguageSwitch, ThemeSwitch, useTheme } from "@wakeel/ui";
import { useAdminAccess, useSession, useSignOut } from "../api/queries";
import { ENDONYM, LOCALES, type Locale, SHORT_NAME, useLocale, useT } from "../i18n";
import { markSignOut } from "./sign-out-intent";

/** Where the Back Office is served (its own app, under /admin). */
const BACK_OFFICE = "/admin/";

/**
 * The Studio's controls at the top end of every page (ADR-098; Eyad, 2026-12-13: the box at the
 * foot of the column was in the wrong place and looked weak). The theme is one icon button, the
 * language a two-way switch, and the person's avatar opens their menu: account security, the Back
 * Office for administrators, and sign out.
 *
 * The Back Office sits in the person's menu rather than in the bar: it is a place a few people go
 * now and then, not a setting everyone flips, and the bar stays three controls wide.
 */
export function StudioUtilities() {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const [theme, toggleTheme] = useTheme();
  const session = useSession();
  const admin = useAdminAccess();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const user = session.data?.user;
  return (
    <FrameUtilities label={t("account.controls")}>
      <ThemeSwitch
        theme={theme}
        onToggle={toggleTheme}
        labels={{ toLight: t("account.toLight"), toDark: t("account.toDark") }}
        sun={<Sun weight="regular" />}
        moon={<Moon weight="regular" />}
      />
      <LanguageSwitch
        label={t("account.language")}
        value={locale}
        options={LOCALES.map((l) => ({ value: l, short: SHORT_NAME[l], name: ENDONYM[l], lang: l }))}
        onChange={(next) => setLocale(next as Locale)}
      />
      {user ? (
        <FrameAccountMenu
          placement="bar"
          label={t("account.menu")}
          name={user.name ?? ""}
          email={user.email ?? ""}
          entries={[
            {
              key: "security",
              label: t("account.security"),
              icon: <ShieldCheck />,
              onSelect: () => void navigate({ to: "/account/security" }),
            },
            ...(admin.data === true
              ? [{ key: "admin", label: t("account.backOffice"), icon: <UserGear />, href: BACK_OFFICE }]
              : []),
          ]}
          signOut={{
            label: t("account.signOut"),
            icon: <SignOutIcon className="wk-flip-rtl" />,
            onSelect: () => {
              markSignOut();
              signOut.mutate(undefined, {
                onSettled: () => void navigate({ to: "/sign-in", replace: true }),
              });
            },
          }}
        />
      ) : null}
    </FrameUtilities>
  );
}
