import { ChevronDown, Eye, EyeOff } from "lucide-react";
import {
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useId,
  useState,
} from "react";

/**
 * Field, Input and Select (design system §4). A field is a label, the control, and one line below
 * it: the error when there is one (what happened and how to fix it, §3.3), otherwise the help text.
 * The control is described by that line so screen readers read it too.
 */
export interface FieldProps {
  label: string;
  help?: ReactNode;
  error?: string;
  children: (control: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode;
}

export function Field({ label, help, error, children }: FieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? help;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-body font-medium text-primary">
        {label}
      </label>
      {children({
        id,
        ...(note === undefined ? {} : { "aria-describedby": noteId }),
        ...(error === undefined ? {} : { "aria-invalid": true }),
      })}
      {note === undefined ? null : (
        <p id={noteId} className={error === undefined ? "text-small text-secondary" : "text-small text-error"}>
          {note}
        </p>
      )}
    </div>
  );
}

const control =
  "h-control w-full rounded-sm border border-hairline bg-surface px-5 text-body text-primary placeholder:text-tertiary transition-colors hover:border-strong focus-visible:border-accent aria-invalid:border-error disabled:cursor-not-allowed disabled:opacity-50";

export function Input({
  className,
  size = "default",
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "size"> & { size?: "default" | "large" }) {
  return (
    <input
      className={[control, size === "large" ? "h-control-lg" : "", className].filter(Boolean).join(" ")}
      {...rest}
    />
  );
}

/**
 * A password box with a reveal control (ADR-066). Used by sign in, sign up and password reset, so
 * the toggle lives here rather than being rebuilt per screen.
 *
 * The labels are props: this package holds no catalogue, so the caller passes already-translated
 * text. The control stays a real `<button>` inside the field, after the input in the tab order.
 */
export function PasswordInput({
  showLabel,
  hideLabel,
  className,
  size = "default",
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "type"> & {
  size?: "default" | "large";
  showLabel: string;
  hideLabel: string;
}) {
  const [revealed, setRevealed] = useState(false);
  const label = revealed ? hideLabel : showLabel;
  return (
    <span className={["relative flex items-center", className].filter(Boolean).join(" ")}>
      <input
        type={revealed ? "text" : "password"}
        className={[control, size === "large" ? "h-control-lg" : "", "pe-12"].filter(Boolean).join(" ")}
        {...rest}
      />
      <button
        type="button"
        aria-label={label}
        aria-pressed={revealed}
        title={label}
        className="absolute end-3 flex size-control items-center justify-center rounded-xs text-tertiary transition-colors hover:text-primary"
        onClick={() => setRevealed((on) => !on)}
      >
        {revealed ? (
          <EyeOff className="size-icon" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Eye className="size-icon" strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>
    </span>
  );
}

/** A native select (keyboard and screen readers for free) drawn with the Studio's own chevron. */
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={["relative inline-flex", className].filter(Boolean).join(" ")}>
      <select className={[control, "appearance-none pe-9"].join(" ")} {...rest}>
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute end-4 top-1/2 size-icon -translate-y-1/2 text-tertiary"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </span>
  );
}

/** Textarea (design system §4): grows with its content from `rows` lines. */
export function Textarea({ className, rows = 3, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      rows={rows}
      className={[
        "w-full rounded-sm border border-hairline bg-surface px-5 py-3 text-body text-primary placeholder:text-tertiary transition-colors field-sizing-content hover:border-strong focus-visible:border-accent aria-invalid:border-error",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    />
  );
}

/**
 * A labelled checkbox with an optional line of help under the label. The native control keeps
 * keyboard and screen-reader behaviour; the accent colours its tick.
 */
export function Checkbox({
  label,
  help,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  help?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-4 has-disabled:cursor-not-allowed has-disabled:opacity-50">
      <input
        type="checkbox"
        className="mt-1 size-icon shrink-0 accent-accent"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="flex flex-col">
        <span className="text-body text-primary">{label}</span>
        {help === undefined ? null : <span className="text-small text-secondary">{help}</span>}
      </span>
    </label>
  );
}
