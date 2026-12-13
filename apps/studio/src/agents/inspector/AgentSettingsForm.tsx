import { AgentAppearance, type AgentSpecInput } from "@wakeel/contracts/browser";
import { Field, Input } from "@wakeel/ui";
import { useT } from "../../i18n";
import { AppearancePicker } from "../appearance";
import { useAgent } from "../store";
import { useIssue } from "./parts";

/**
 * The canvas's Settings tab (ADR-089): how the agent looks in the Studio and its per-turn limits.
 * Everything else about the agent is in the inspector.
 */
export function AgentSettingsForm({ botId }: { botId: string }) {
  const t = useT();
  const candidate = useAgent((s) => s.candidate);
  const edit = useAgent((s) => s.edit);
  const set = (patch: Partial<AgentSpecInput>) => edit((c) => ({ ...c, ...patch }));
  const limits = { modelCalls: 12, toolCalls: 24, turnSeconds: 120, ...candidate.limits };
  const callsIssue = useIssue("limits.modelCalls");
  const toolsIssue = useIssue("limits.toolCalls");
  const secondsIssue = useIssue("limits.turnSeconds");
  return (
    <div className="mx-auto flex w-full max-w-chat-column flex-col gap-6 px-7 py-8">
      <section className="wk-settings-card">
        <h2 className="text-title font-semibold text-primary">{t("inspector.settings.appearance")}</h2>
        <p className="text-small text-secondary">{t("inspector.settings.appearanceHelp")}</p>
        <AppearancePicker
          value={candidate.appearance ? AgentAppearance.parse(candidate.appearance) : undefined}
          botId={botId}
          onChange={(appearance) => set({ appearance })}
        />
      </section>
      <section className="wk-settings-card">
        <h2 className="text-title font-semibold text-primary">{t("inspector.settings.limits")}</h2>
        <p className="text-small text-secondary">{t("inspector.settings.limitsHelp")}</p>
        <div className="grid grid-cols-3 gap-4">
          <Field label={t("inspector.settings.modelCalls")} error={callsIssue}>
            {(c) => (
              <Input
                {...c}
                type="number"
                min={1}
                max={30}
                value={limits.modelCalls}
                onChange={(e) => set({ limits: { ...limits, modelCalls: Number(e.target.value) } })}
              />
            )}
          </Field>
          <Field label={t("inspector.settings.toolCalls")} error={toolsIssue}>
            {(c) => (
              <Input
                {...c}
                type="number"
                min={1}
                max={60}
                value={limits.toolCalls}
                onChange={(e) => set({ limits: { ...limits, toolCalls: Number(e.target.value) } })}
              />
            )}
          </Field>
          <Field label={t("inspector.settings.seconds")} error={secondsIssue}>
            {(c) => (
              <Input
                {...c}
                type="number"
                min={10}
                max={600}
                value={limits.turnSeconds}
                onChange={(e) => set({ limits: { ...limits, turnSeconds: Number(e.target.value) } })}
              />
            )}
          </Field>
        </div>
      </section>
    </div>
  );
}
