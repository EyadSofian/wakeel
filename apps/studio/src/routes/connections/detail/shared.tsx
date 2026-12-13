// What every tab of a connection shares: its ids and the titled section each part sits in.
import type { ReactNode } from "react";

export interface Ids {
  workspaceId: string;
  botId: string;
  connectionId: string;
}

export function Section({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-5" aria-label={title}>
      <div className="flex items-end justify-between gap-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-title text-primary">{title}</h2>
          {description ? <p className="text-body text-secondary">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}
