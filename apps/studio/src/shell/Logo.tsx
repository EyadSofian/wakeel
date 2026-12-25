/** The folder the logo files are served from, whatever address the Studio is mounted on. */
export const logoSrc = (id: string) => `${import.meta.env.BASE_URL}product-logos/${id}.svg`;

/**
 * A company's own logo on the white logo tile (ADR-140, ADR-143). The files are in `public/product-logos`,
 * each fetched when it is about to be seen, so a long catalogue costs a page nothing up front.
 * Decorative: the name is always written next to it.
 */
export function Logo({ id, size = "md" }: { id: string; size?: "md" | "lg" }) {
  return (
    <span className={`wk-mark wk-mark--${size}`} aria-hidden="true">
      <img src={logoSrc(id)} alt="" width="24" height="24" loading="lazy" decoding="async" />
    </span>
  );
}
