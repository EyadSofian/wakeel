import {
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  HeaderSearch,
  Input,
  Monogram,
  SEGMENT_ITEM,
  SegmentedActions,
  Select,
  Skeleton,
  Table,
  Td,
  THead,
  Th,
  Tr,
  useDebounced,
} from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { Plus, Search } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useContacts, useCreateContact } from "../../api/inbox";
import { useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";

/** Contacts (ADR-113): one list for the whole workspace, shared by every channel and agent. */
export function ContactsScreen({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed).trim();
  const contacts = useContacts(workspaceId, search);
  const [creating, setCreating] = useState(false);
  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <Page>
        <PageHeader
          title={t("inbox.contacts.title")}
          description={t("inbox.contacts.description")}
          actions={
            <>
              <HeaderSearch
                label={t("inbox.contacts.search")}
                placeholder={t("inbox.contacts.searchPlaceholder")}
                value={typed}
                onChange={setTyped}
                icon={<Search />}
              />
              <SegmentedActions label={t("inbox.contacts.title")}>
                <button type="button" className={SEGMENT_ITEM} data-primary="" onClick={() => setCreating(true)}>
                  <Plus />
                  {t("inbox.contacts.new")}
                </button>
              </SegmentedActions>
            </>
          }
        />
        {contacts.isError ? (
          <ProblemBanner error={contacts.error} />
        ) : contacts.data && contacts.data.length === 0 ? (
          <Card label={t("inbox.contacts.title")}>
            <EmptyState
              title={t(search ? "inbox.contacts.empty.filteredTitle" : "inbox.contacts.empty.title")}
              detail={t(search ? "inbox.contacts.empty.filteredDetail" : "inbox.contacts.empty.detail")}
            />
          </Card>
        ) : (
          <Card flush label={t("inbox.contacts.title")}>
            <Table stack label={t("inbox.contacts.table")}>
              <THead>
                <tr>
                  <Th>{t("inbox.contacts.col.name")}</Th>
                  <Th>{t("inbox.contacts.col.phone")}</Th>
                  <Th>{t("inbox.contacts.col.email")}</Th>
                  <Th>{t("inbox.contacts.col.language")}</Th>
                </tr>
              </THead>
              <tbody>
                {contacts.isPending
                  ? [0, 1, 2].map((i) => (
                      <Tr key={i} aria-hidden="true">
                        {[0, 1, 2, 3].map((j) => (
                          <Td key={j}>
                            <Skeleton className="h-3 w-11" />
                          </Td>
                        ))}
                      </Tr>
                    ))
                  : (contacts.data ?? []).map((c) => (
                      <Tr key={c.id}>
                        <Td>
                          <span className="flex items-center gap-5">
                            <Monogram name={c.displayName} shape="round" />
                            <bdi dir="auto" className="font-medium text-primary">
                              {c.displayName}
                            </bdi>
                          </span>
                        </Td>
                        <Td>
                          <bdi dir="ltr" className="text-secondary">
                            {c.phoneE164 ?? ""}
                          </bdi>
                        </Td>
                        <Td>
                          <bdi dir="ltr" className="text-secondary">
                            {c.email ?? ""}
                          </bdi>
                        </Td>
                        <Td>{t(c.language === "ar" ? "inbox.contacts.language.ar" : "inbox.contacts.language.en")}</Td>
                      </Tr>
                    ))}
              </tbody>
            </Table>
          </Card>
        )}
      </Page>
      <CreateContactDialog workspaceId={workspaceId} open={creating} onClose={() => setCreating(false)} />
    </AppShell>
  );
}

function CreateContactDialog({
  workspaceId,
  open,
  onClose,
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const create = useCreateContact(workspaceId);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [language, setLanguage] = useState<"ar" | "en">("ar");
  const errors = fieldErrors(create.error);
  const close = () => {
    create.reset();
    setName("");
    setPhone("");
    setEmail("");
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      {
        displayName: name,
        language,
        customFields: {},
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
      },
      { onSuccess: close },
    );
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={t("inbox.contacts.create.title")}
      footer={
        <>
          <Button size="large" onClick={close}>
            {t("inbox.contacts.cancel")}
          </Button>
          <Button type="submit" form="contact-form" variant="primary" size="large" disabled={create.isPending}>
            {t("inbox.contacts.create.submit")}
          </Button>
        </>
      }
    >
      <form id="contact-form" className="flex flex-col gap-5" onSubmit={submit} noValidate>
        {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
        <Field label={t("inbox.contacts.field.name")} error={errors["displayName"]}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field
          label={t("inbox.contacts.field.phone")}
          help={t("inbox.contacts.field.phoneHelp")}
          error={errors["phone"]}
        >
          {(p) => <Input {...p} dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}
        </Field>
        <Field label={t("inbox.contacts.field.email")} error={errors["email"]}>
          {(p) => <Input {...p} dir="ltr" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label={t("inbox.contacts.field.language")}>
          {(p) => (
            <Select {...p} value={language} onChange={(e) => setLanguage(e.target.value as "ar" | "en")}>
              <option value="ar">{t("inbox.contacts.language.ar")}</option>
              <option value="en">{t("inbox.contacts.language.en")}</option>
            </Select>
          )}
        </Field>
      </form>
    </Dialog>
  );
}
