import { interpolate, useLocale } from "../../i18n";
import { cardItemsAr } from "../../i18n/messages/ar/card-items";
import { type CardItemKey, cardItemsEn } from "../../i18n/messages/card-items";

/** The library cards' titles and lines, kept out of the first-load catalogue (ADR-102 §2). */
export function useCardItemMessages() {
  const { locale } = useLocale();
  const catalogue = locale === "ar" ? cardItemsAr : cardItemsEn;
  return (key: CardItemKey) => interpolate(catalogue[key]);
}
