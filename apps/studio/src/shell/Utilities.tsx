import { useNavigate, useParams } from "@tanstack/react-router";
import { AppUtilities } from "@wakeel/web/app-utilities";
import { Moon, Receipt, ShieldCheck, LogOut as SignOutIcon, Sun, UserCog } from "lucide-react";
import { useAdminAccess, useSession, useSignOut, useWorkspaces } from "../api/queries";
import { useLocale, useT } from "../i18n";
import { billingWorkspaceFor } from "./account-billing";
import { markSignOut } from "./sign-out-intent";

/** Where the Back Office is served (its own app, under /admin). */
const BACK_OFFICE = "/admin/";

/**
 * The Studio's controls at the top end of every page (ADR-101; Eyad, 2026-12-13: the box at the
 * foot of the column was in the wrong place and looked weak). The theme is one icon button, the
 * language a two-way switch, and the person's avatar opens their menu: account security, the
 * subscription and its invoices, the Back Office for administrators, and sign out.
 *
 * "Subscription and invoices" (Eyad, 2026-12-14: a customer must reach what they pay for from their
 * own menu) opens the Billing page of the workspace on screen, or of their first workspace outside
 * one; someone with no workspace has nothing to pay for, so the entry is left out.
 *
 * The Back Office sits in the person's menu rather than in the bar: it is a place a few people go
 * now and then, not a setting everyone flips, and the bar stays three controls wide.
 */
export function StudioUtilities() {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const session = useSession();
  const admin = useAdminAccess();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const user = session.data?.user;
  const params = useParams({ strict: false }) as { workspaceId?: string };
  // Inside a workspace its id is in the address; only outside one is the list asked for.
  const workspaces = useWorkspaces(user !== undefined && params.workspaceId === undefined);
  const billingWorkspace = billingWorkspaceFor(params.workspaceId, workspaces.data);
  return (
    <AppUtilities
      labels={{
        controls: t("account.controls"),
        toLight: t("account.toLight"),
        toDark: t("account.toDark"),
        language: t("account.language"),
        menu: t("account.menu"),
      }}
      icons={{ sun: <Sun />, moon: <Moon /> }}
      locale={locale}
      onLocaleChange={setLocale}
      {...(user
        ? {
            account: {
              name: user.name ?? "",
              email: user.email ?? "",
              entries: [
                {
                  key: "security",
                  label: t("account.security"),
                  icon: <ShieldCheck />,
                  onSelect: () => void navigate({ to: "/account/security" }),
                },
                ...(billingWorkspace === undefined
                  ? []
                  : [
                      {
                        key: "billing",
                        label: t("account.billing"),
                        icon: <Receipt />,
                        onSelect: () =>
                          void navigate({
                            to: "/w/$workspaceId/settings/billing",
                            params: { workspaceId: billingWorkspace },
                            search: {},
                          }),
                      },
                    ]),
                ...(admin.data === true
                  ? [{ key: "admin", label: t("account.backOffice"), icon: <UserCog />, href: BACK_OFFICE }]
                  : []),
              ],
              signOut: {
                label: t("account.signOut"),
                icon: <SignOutIcon className="wk-flip-rtl" />,
                onSelect: () => {
                  markSignOut();
                  signOut.mutate(undefined, {
                    onSettled: () => void navigate({ to: "/sign-in", replace: true }),
                  });
                },
              },
            },
          }
        : {})}
    />
  );
}
