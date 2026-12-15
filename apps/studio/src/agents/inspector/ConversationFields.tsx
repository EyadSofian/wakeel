import type { AgentSpecInput } from "@wakeel/contracts/browser";
import { Field, Select, Textarea } from "@wakeel/ui";
import { useT } from "../../i18n";
import { type Edit, Section, useIssue } from "./parts";

/** The agent's Conversation tab: what users see first and the language it answers in. */
export function ConversationFields({ candidate, edit }: { candidate: AgentSpecInput; edit: Edit }) {
  const t = useT();
  const set = (patch: Partial<AgentSpecInput>) => edit((c) => ({ ...c, ...patch }));
  return (
    <Section>
      <Field label={t("inspector.greeting.label")} help={t("inspector.greeting.help")} error={useIssue("greeting")}>
        {(c) => (
          <Textarea
            {...c}
            value={candidate.greeting ?? ""}
            onChange={(e) => set({ greeting: e.target.value })}
            rows={3}
            dir="auto"
          />
        )}
      </Field>
      <Field label={t("inspector.language.label")}>
        {(c) => (
          <Select
            {...c}
            value={candidate.language ?? "auto"}
            onChange={(e) => set({ language: e.target.value as "auto" })}
          >
            <option value="auto">{t("inspector.language.auto")}</option>
            <option value="ar">{t("inspector.language.ar")}</option>
            <option value="en">{t("inspector.language.en")}</option>
          </Select>
        )}
      </Field>
      <Field label={t("inspector.starters.label")} help={t("inspector.starters.help")} error={useIssue("starters")}>
        {(c) => (
          <Textarea
            {...c}
            value={(candidate.starters ?? []).join("\n")}
            onChange={(e) =>
              set({
                starters: e.target.value
                  .split("\n")
                  .map((s) => s.trimStart())
                  .filter((s, i, all) => s !== "" || i === all.length - 1)
                  .slice(0, 6),
              })
            }
            rows={5}
            dir="auto"
          />
        )}
      </Field>
    </Section>
  );
}
