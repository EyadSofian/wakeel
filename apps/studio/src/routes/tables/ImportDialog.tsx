// The dialog that imports rows from a CSV file.
import { useMutation } from "@tanstack/react-query";
import { Button, Dialog, Field, Input } from "@wakeel/ui";
import { ApiError, api, networkProblem } from "@wakeel/web/api";
import { useState } from "react";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useTablesT } from "./copy";

export function ImportDialog({ path, close, saved }: { path: string; close(): void; saved(): Promise<void> }) {
  const t = useTablesT();
  const [file, setFile] = useState<File | undefined>();
  const mutation = useMutation({
    mutationFn: async (input: File) => {
      if (input.size > 1_000_000)
        throw new ApiError({
          ...networkProblem(),
          title: t("tables.import.tooLarge.title"),
          fix: t("tables.import.tooLarge.fix"),
        });
      return api("POST", `${path}/import`, { csv: await input.text() });
    },
    onSuccess: async () => {
      await saved();
      close();
    },
  });
  return (
    <Dialog
      open
      title={t("tables.import.title")}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      footer={
        <>
          <Button onClick={close}>{t("tables.cancel")}</Button>
          <Button
            variant="primary"
            disabled={!file || mutation.isPending}
            onClick={() => file && mutation.mutate(file)}
          >
            {t("tables.import.confirm")}
          </Button>
        </>
      }
    >
      <Field label={t("tables.import.file")} help={t("tables.import.fileHelp")}>
        {(props) => (
          <Input {...props} type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0])} />
        )}
      </Field>
      {mutation.isError && <ProblemBanner error={mutation.error} />}
    </Dialog>
  );
}
