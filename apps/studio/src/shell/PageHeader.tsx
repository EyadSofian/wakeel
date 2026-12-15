import { DashboardHeader, DashboardPage } from "@wakeel/ui";
import { createContext, type ReactNode, useContext } from "react";
import { useT } from "../i18n";

/**
 * A screen's content column and header on the shared dashboard system (ADR-092 §2): the wide page,
 * then the header with where you are, the title, one line of context and the view's primary action.
 * A page sets its breadcrumb once on `Page`; every `PageHeader` inside (a list, then one item's
 * detail) shows it, so the trail cannot differ between a screen's views.
 */
const Crumbs = createContext<ReactNode[] | undefined>(undefined);

export function Page({ children, crumbs }: { children: ReactNode; crumbs?: ReactNode[] }) {
  return (
    <DashboardPage>
      <Crumbs.Provider value={crumbs}>{children}</Crumbs.Provider>
    </DashboardPage>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  crumbs,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Overrides the page's trail, for example to add the list a detail view belongs to. */
  crumbs?: ReactNode[];
}) {
  const t = useT();
  const inherited = useContext(Crumbs);
  return (
    <DashboardHeader
      crumbs={crumbs ?? inherited}
      crumbsLabel={t("build.breadcrumb.label")}
      title={title}
      description={description}
      actions={actions}
    />
  );
}
