import { BRAND } from "@wakeel/config/brand";
import { SUPPORT_EMAIL } from "../../content/commercial";
import { useStrings } from "../../content/localized";
import { footerFor } from "../../content/nav";
import { useLocale } from "../../i18n";
import { Brand } from "./Header";
import "./footer.css";

/** Fixed at build so the server HTML and the hydrated page always agree. */
const COPYRIGHT_YEAR = 2026;

export function Footer() {
  const l = useLocale();
  const s = useStrings();
  return (
    <footer className="mk-footer">
      <div className="mk-container">
        <div className="mk-footer__top">
          <div className="mk-footer__about">
            <Brand />
            <p className="mk-small mk-muted">{s.footer.about}</p>
            <a className="mk-link mk-small" href={`mailto:${SUPPORT_EMAIL}`} dir="ltr">
              {SUPPORT_EMAIL}
            </a>
          </div>
          <nav className="mk-footer__nav" aria-label="Footer">
            {footerFor(l).map((col) => (
              <div key={col.heading} className="mk-footer__col">
                <p className="mk-footer__heading">{col.heading}</p>
                <ul>
                  {col.links.map((x) => (
                    <li key={x.href}>
                      <a href={x.href}>{x.label}</a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="mk-footer__bottom mk-small">
          <p>
            © {COPYRIGHT_YEAR} {BRAND.name}. {s.footer.note}
          </p>
        </div>
      </div>
    </footer>
  );
}
