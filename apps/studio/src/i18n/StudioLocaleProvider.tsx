import { type Locale, LocaleProvider, useLocaleOf } from "@wakeel/web/i18n";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { type Catalogue, catalogueFor, loadCatalogue } from "./catalogues";
import type { MessageKey } from "./messages/en";
import { formatPlurals } from "./plural";

type Catalogues = Readonly<Record<Locale, Catalogue>>;

const current = (): Catalogues => ({ en: catalogueFor("en"), ar: catalogueFor("ar") });

/**
 * The shared `LocaleProvider` with the Studio's catalogues and plural blocks (`format`). Arabic is a
 * chunk of its own (`catalogues.ts`): at boot `main.tsx` loads it before the first render, and
 * when a person switches to Arabic the screen stays in English until the whole Arabic catalogue
 * is in, then changes at once, never half one language and half the other.
 */
export function StudioLocaleProvider({ initial, children }: { initial: Locale; children: ReactNode }) {
  const [catalogues, setCatalogues] = useState<Catalogues>(current);
  const refresh = useCallback(() => setCatalogues(current()), []);
  return (
    <LocaleProvider<MessageKey> catalogues={catalogues} format={formatPlurals} initial={initial}>
      <LoadOnSwitch onLoaded={refresh} />
      {children}
    </LocaleProvider>
  );
}

/** Fetches the catalogue of a language the person switched to, then hands it to the provider. */
function LoadOnSwitch({ onLoaded }: { onLoaded: () => void }) {
  const { locale } = useLocaleOf<MessageKey>();
  useEffect(() => {
    let live = true;
    void loadCatalogue(locale).then(() => {
      if (live) onLoaded();
    });
    return () => {
      live = false;
    };
  }, [locale, onLoaded]);
  return null;
}
