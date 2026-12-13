import { Link } from "@tanstack/react-router";
import { Badge, Button, HeaderSearch, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { Search } from "lucide-react";
import { useState } from "react";
import { useUsers } from "../api/queries";
import { useLocale, useT } from "../i18n";
import { Empty, ErrorState, Loading, ScreenHeader } from "../shell/States";

/**
 * Users: every account, searchable and paged.
 *
 * The rows carry what an administrator needs to answer a support question — is the address
 * confirmed, is two-factor on, how many workspaces — and nothing else. No password material, no
 * session, no two-factor secret: the query selects named columns, and an api test asserts the
 * response matches nothing credential-shaped.
 *
 * Paging is a keyset, not an offset: `after` is the last id on the page. An offset would show a
 * row twice, or skip one, whenever an account is created between two pages.
 */
export function Users() {
  const t = useT();
  const { formatDate } = useLocale();
  const [search, setSearch] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);

  const after = cursors.at(-1);
  const users = useUsers(search, after);
  const rows = users.data?.users ?? [];

  const onSearch = (next: string) => {
    setSearch(next);
    // A new search starts a new sequence of pages; keeping the old cursor would page into results
    // that no longer match.
    setCursors([]);
  };

  return (
    <>
      <ScreenHeader
        title={t("users.title")}
        subtitle={t("users.subtitle")}
        action={
          <HeaderSearch
            label={t("state.search")}
            value={search}
            onChange={onSearch}
            placeholder={t("state.searchPlaceholder")}
            icon={<Search />}
          />
        }
      />

      {users.isPending ? <Loading /> : null}
      {users.isError ? <ErrorState error={users.error} onRetry={() => void users.refetch()} /> : null}

      {users.isSuccess && rows.length === 0 ? (
        <Empty>{search === "" ? t("state.empty") : t("state.noResults", { term: search })}</Empty>
      ) : null}

      {users.isSuccess && rows.length > 0 ? (
        <>
          <Table label={t("users.title")}>
            <THead>
              <Tr>
                <Th>{t("users.email")}</Th>
                <Th>{t("users.name")}</Th>
                <Th>{t("users.verified")}</Th>
                <Th>{t("users.twoFactor")}</Th>
                <Th>{t("users.workspaces")}</Th>
                <Th>{t("users.lastSignIn")}</Th>
                <Th>{t("users.status")}</Th>
                <Th>
                  <span className="sr-only">{t("workspaces.open")}</span>
                </Th>
              </Tr>
            </THead>
            <tbody>
              {rows.map((u) => (
                <Tr key={u.id}>
                  {/* An address is data, not interface: dir="auto" so an Arabic display name or a
                      right-to-left domain is not reflowed into nonsense. */}
                  <Td dir="auto">{u.email}</Td>
                  <Td dir="auto">{u.name}</Td>
                  <Td>{u.emailVerified ? t("users.yes") : t("users.no")}</Td>
                  <Td>{u.twoFactorEnabled ? t("users.yes") : t("users.no")}</Td>
                  <Td className="tabular-nums">{u.workspaceCount}</Td>
                  <Td className="tabular-nums">
                    {u.lastSignInAt === null ? "—" : formatDate(new Date(u.lastSignInAt), { dateStyle: "medium" })}
                  </Td>
                  <Td>{u.suspended ? <Badge tone="error">{t("users.suspended")}</Badge> : t("users.active")}</Td>
                  <Td>
                    <Link to="/users/$userId" params={{ userId: u.id }} className="text-accent-text">
                      {t("workspaces.open")}
                    </Link>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>

          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              disabled={cursors.length === 0}
              onClick={() => setCursors((c) => c.slice(0, -1))}
            >
              {t("state.previous")}
            </Button>
            <span className="text-micro text-secondary">{t("state.page", { page: cursors.length + 1 })}</span>
            <Button
              type="button"
              variant="secondary"
              disabled={users.data.hasMore !== true}
              onClick={() => {
                const last = rows.at(-1);
                if (last !== undefined) setCursors((c) => [...c, last.id]);
              }}
            >
              {t("state.next")}
            </Button>
          </div>
        </>
      ) : null}
    </>
  );
}
