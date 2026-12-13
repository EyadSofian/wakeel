import { Button } from "@wakeel/ui";
import { useT } from "../i18n";

/** Previous, the page number and Next, for a keyset-paged list. */
export function Pager({
  page,
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
}: {
  page: number;
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const t = useT();
  return (
    <div className="flex items-center gap-3">
      <Button type="button" variant="secondary" disabled={!hasPrevious} onClick={onPrevious}>
        {t("state.previous")}
      </Button>
      <span className="text-micro text-secondary">{t("state.page", { page })}</span>
      <Button type="button" variant="secondary" disabled={!hasNext} onClick={onNext}>
        {t("state.next")}
      </Button>
    </div>
  );
}
