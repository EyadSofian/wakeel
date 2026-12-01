import { type Integration, logoFor } from "../../content/integrations";

/** The brand's own mark, decorative next to its name; a monogram when no logo is recorded. */
export function BrandLogo({ integration, size = "md" }: { integration: Integration; size?: "md" | "lg" }) {
  const src = logoFor(integration);
  return (
    <span className={`mk-logo mk-logo--${size}`} aria-hidden="true">
      {src ? (
        <img src={src} alt="" width={24} height={24} loading="lazy" decoding="async" />
      ) : (
        integration.name.slice(0, 2)
      )}
    </span>
  );
}
