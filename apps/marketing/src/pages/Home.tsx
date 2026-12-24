import { Agency } from "../components/home/agency/Agency";
import { Capabilities } from "../components/home/capabilities/Capabilities";
import { Closing } from "../components/home/closing/Closing";
import { SolutionTabs } from "../components/home/closing/SolutionTabs";
import { Engine } from "../components/home/engine/Engine";
import { Everything } from "../components/home/everything/Everything";
import { LiveHero } from "../components/home/hero/LiveHero";
import { Steps } from "../components/home/steps/Steps";
import { Suite } from "../components/home/suite/Suite";
import { Tangle } from "../components/home/tangle/Tangle";
import { PricingPlans } from "../components/pricing/PricingPlans";
import { FaqList, SectionHead } from "../components/Sections";
import { faqsFor, useStrings } from "../content/localized";
import { useLocale } from "../i18n";

export function HomePage() {
  const s = useStrings();
  const l = useLocale();
  const faqs = faqsFor(l);
  return (
    <>
      <LiveHero />
      <Tangle />
      <Everything />
      <Suite />
      <Capabilities />
      <Steps />
      <Engine />
      <SolutionTabs />
      <Agency />
      <section className="mk-section mk-section--soft" aria-labelledby="pricing-title">
        <div className="mk-container">
          <SectionHead
            id="pricing-title"
            kicker={s.pricing.kicker}
            title={s.pricing.title}
            lead={s.pricing.lead}
            center
          />
          <PricingPlans />
        </div>
      </section>
      <section className="mk-section mk-section--surface">
        <div className="mk-container">
          <FaqList
            faqs={[...faqs.general, ...faqs.pricing.slice(0, 2), ...faqs.pricing.slice(4, 5)]}
            title={s.faq.title}
            lead={s.faq.lead}
          />
        </div>
      </section>
      <Closing />
    </>
  );
}
