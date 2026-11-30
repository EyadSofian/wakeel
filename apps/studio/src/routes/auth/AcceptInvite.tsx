import { useNavigate } from "@tanstack/react-router";
import { Button } from "@wakeel/ui";
import { useAcceptInvitation } from "../../api/queries";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AuthLayout } from "./AuthLayout";

/** `/invite/<token>`: a signed-in user joins the workspace that invited their email. */
export function AcceptInvite({ token }: { token: string }) {
  const t = useT();
  const accept = useAcceptInvitation();
  const navigate = useNavigate();
  return (
    <AuthLayout heading={t("auth.invite.heading")} subtitle={t("auth.invite.subtitle")}>
      <p className="text-body text-secondary">{t("auth.invite.body")}</p>
      {accept.isError ? <ProblemBanner error={accept.error} /> : null}
      <Button
        variant="primary"
        size="large"
        className="wk-auth-cta"
        disabled={accept.isPending}
        onClick={() =>
          accept.mutate(token, {
            onSuccess: (w) => void navigate({ to: "/w/$workspaceId", params: { workspaceId: w.id } }),
          })
        }
      >
        {accept.isPending ? t("auth.invite.pending") : t("auth.invite.submit")}
      </Button>
    </AuthLayout>
  );
}
