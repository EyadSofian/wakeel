import { Search } from "lucide-react";
import { useId, useState } from "react";
import {
  CATEGORIES,
  type IntegrationCategory,
  type IntegrationStatus,
  integrationHref,
  integrations,
  matches,
} from "../../content/integrations";
import { categoryLabel, integrationFor, statusLabel, useStrings } from "../../content/localized";
import { localePath, useLocale } from "../../i18n";
import { StatusBadge } from "../Sections";
import { BrandLogo } from "./BrandLogo";
import "./directory.css";

const STATUSES: readonly IntegrationStatus[] = ["ready", "api", "on-request"];

/**
 * Searchable, filterable integrations directory in the visitor's language. Every entry is in the
 * static HTML; search and filters only hide entries, so the full list works without JavaScript.
 * Search matches brand names and aliases in any script, and the Arabic labels on the Arabic site.
 */
export function Directory({ category: initialCategory }: { category?: IntegrationCategory }) {
  const l = useLocale();
  const s = useStrings();
  const d = s.directory;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<IntegrationCategory | "all">(initialCategory ?? "all");
  const [status, setStatus] = useState<IntegrationStatus | "all">("all");
  const searchId = useId();
  const statusId = useId();

  const localMatch = (q: string, i: (typeof integrations)[number]) => {
    if (matches(i, q)) return true;
    if (l === "en") return false;
    const hay = `${integrationFor(l, i).summary} ${categoryLabel(l, i.category)} ${statusLabel(l, i.status)}`;
    return q
      .trim()
      .split(/\s+/)
      .every((w) => hay.includes(w));
  };

  const shown = integrations.filter(
    (i) =>
      (category === "all" || i.category === category) &&
      (status === "all" || i.status === status) &&
      localMatch(query, i),
  );

  return (
    <div className="mk-dir">
      <div className="mk-dir__controls">
        <div className="mk-dir__search">
          <label htmlFor={searchId} className="mk-sr-only">
            {d.search}
          </label>
          <Search size={18} strokeWidth={1.75} aria-hidden="true" />
          <input
            id={searchId}
            type="search"
            placeholder={d.placeholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            dir="auto"
          />
        </div>
        <div className="mk-dir__status">
          <label htmlFor={statusId}>{d.status}</label>
          <select id={statusId} value={status} onChange={(e) => setStatus(e.target.value as IntegrationStatus | "all")}>
            <option value="all">{d.any}</option>
            {STATUSES.map((x) => (
              <option key={x} value={x}>
                {statusLabel(l, x)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <fieldset className="mk-dir__chips">
        <legend className="mk-sr-only">{d.category}</legend>
        {(["all", ...CATEGORIES] as const).map((c) => (
          <button
            key={c}
            type="button"
            className="mk-chip"
            aria-pressed={category === c}
            onClick={() => setCategory(c)}
          >
            {c === "all" ? d.all : categoryLabel(l, c)}
          </button>
        ))}
      </fieldset>
      <p className="mk-dir__count mk-small mk-muted" aria-live="polite">
        {shown.length === 0 ? d.none : d.count(shown.length, shown.length)}
      </p>
      <ul className="mk-dir__grid">
        {shown.map((i) => (
          <li key={i.id}>
            <a className="mk-int" href={localePath(l, integrationHref(i))}>
              <span className="mk-int__head">
                <BrandLogo integration={i} />
                <span>
                  <span className="mk-int__name">{i.name}</span>
                  <span className="mk-int__cat">{categoryLabel(l, i.category)}</span>
                </span>
              </span>
              <StatusBadge status={i.status} />
              <span className="mk-int__summary">{integrationFor(l, i).summary}</span>
              <span className="mk-int__more">{i.detail ? s.common.detail : s.common.pattern}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
