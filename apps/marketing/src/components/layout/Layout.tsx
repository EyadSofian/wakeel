import type { ReactNode } from "react";
import { useStrings } from "../../content/localized";
import { Footer } from "./Footer";
import { Header } from "./Header";

export function Layout({ path, children }: { path: string; children: ReactNode }) {
  const s = useStrings();
  return (
    <>
      <a className="mk-skip" href="#main">
        {s.skip}
      </a>
      <Header current={path} />
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <Footer />
    </>
  );
}
