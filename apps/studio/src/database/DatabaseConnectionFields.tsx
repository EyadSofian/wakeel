import {
  DATABASE_ENGINES,
  DATABASE_PORTS,
  DatabaseEngine,
  isIpAddress,
  parseDatabaseUrl,
} from "@wakeel/contracts/browser";
import { Checkbox, Field, Input, Select, Textarea } from "@wakeel/ui";
import { type ReactNode, useState } from "react";
import { useDatabaseT } from "./copy";
import "../styles/settings.css";

export type FormValues = Record<string, string>;

/** What a database connection asks for (ADR-137 §1). A pasted connection string fills the rest. */
export function DatabaseConnectionFields({
  form,
  errors,
  secretNote,
  set,
}: {
  form: FormValues;
  errors: Record<string, string | undefined>;
  secretNote: string;
  set: (patch: FormValues) => void;
}) {
  const t = useDatabaseT();
  const [url, setUrl] = useState("");
  const engine = DatabaseEngine.catch("postgres").parse(form["engine"]);
  const srv = engine === "mongodb" && form["srv"] === "yes";

  const needsCertificate = isIpAddress((form["host"] ?? "").trim());

  const paste = (value: string) => {
    const read = parseDatabaseUrl(value);
    if (!read) return setUrl(value);
    // The string holds the password, so the box empties as soon as it is read.
    setUrl("");
    const { port, srv: byName, ...text } = read;
    set({ ...text, port: String(port), srv: byName ? "yes" : "" });
  };

  const input = (
    key: string,
    label: string,
    opts: { type?: string; placeholder?: string; help?: string; disabled?: boolean } = {},
  ): ReactNode => (
    <Field label={label} {...(opts.help ? { help: opts.help } : {})} error={errors[key]}>
      {(p) => (
        <Input
          {...p}
          dir="ltr"
          type={opts.type ?? "text"}
          autoComplete="off"
          spellCheck={false}
          placeholder={opts.placeholder}
          disabled={opts.disabled}
          value={form[key] ?? ""}
          onChange={(e) => set({ [key]: e.target.value })}
          required
        />
      )}
    </Field>
  );

  return (
    <>
      <Field
        label={t("database.url")}
        {...(url.trim() ? { error: t("database.url.unknown") } : { help: t("database.url.help") })}
      >
        {(p) => (
          <Input
            {...p}
            dir="ltr"
            // Hidden like a password: the string usually contains one.
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={t("database.url.example")}
            value={url}
            onChange={(e) => paste(e.target.value)}
          />
        )}
      </Field>
      <div className="wk-int-form__row">
        <Field label={t("database.engine")} error={errors["engine"]}>
          {(p) => (
            <Select
              {...p}
              value={engine}
              onChange={(e) => {
                const next = DatabaseEngine.parse(e.target.value);
                set({ engine: next, port: String(DATABASE_PORTS[next]), srv: "" });
              }}
            >
              {DATABASE_ENGINES.map((id) => (
                <option key={id} value={id}>
                  {t(`database.engine.${id}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {input("database", t("database.database"))}
      </div>
      <div className="wk-int-form__row">
        {input("host", t("database.host"), { placeholder: "db.example.com" })}
        {input("port", t("database.port"), { type: "number", disabled: srv })}
      </div>
      {engine === "mongodb" ? (
        <Checkbox
          label={t("database.srv")}
          help={t("database.srv.help")}
          checked={srv}
          onChange={(on) => set({ srv: on ? "yes" : "" })}
        />
      ) : null}
      <div className="wk-int-form__row">
        {input("username", t("database.username"))}
        {input("password", t("database.password"), { type: "password", help: secretNote })}
      </div>
      <Field
        label={t("database.certificate")}
        help={t(needsCertificate ? "database.certificate.needed" : "database.certificate.help")}
        error={errors["certificate"]}
      >
        {(p) => (
          <Textarea
            {...p}
            dir="ltr"
            rows={2}
            spellCheck={false}
            autoComplete="off"
            required={needsCertificate}
            className="max-h-picker-height font-mono text-code-small"
            placeholder={t("database.certificate.example")}
            value={form["certificate"] ?? ""}
            onChange={(e) => set({ certificate: e.target.value })}
          />
        )}
      </Field>
    </>
  );
}
