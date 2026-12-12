import { type ReactNode, useEffect } from "react";
import { useStrings } from "../../content/localized";
import { startReveal } from "../../reveal";
import { Footer } from "./Footer";
import { Header } from "./Header";

export function Layout({ path, children }: { path: string; children: ReactNode }) {
  const s = useStrings();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page has new sections to reveal.
  useEffect(() => startReveal(), [path]);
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
