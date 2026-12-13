import { useId } from "react";

/**
 * Switch (design system §4): a two-state control, announced as a switch. With `hint` it sits in a
 * row beside its label and one line of help; with `labelHidden` the label is only its accessible
 * name, for a row that already says what it turns on. The one switch in Studio and Back Office.
 */
export function Switch({
  label,
  hint,
  checked,
  disabled = false,
  labelHidden = false,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  labelHidden?: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  const control = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={labelHidden ? label : undefined}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="wk-switch"
    >
      <span className="wk-switch-thumb" aria-hidden="true" />
    </button>
  );
  if (labelHidden) return control;
  return (
    <div className="flex items-start justify-between gap-5">
      <label htmlFor={id} className="flex min-w-0 flex-col gap-1">
        <span className="wk-text text-body text-primary">{label}</span>
        {hint ? <span className="wk-text text-small text-tertiary">{hint}</span> : null}
      </label>
      {control}
    </div>
  );
}

/** SegmentedControl (design system §4): two to five mutually exclusive choices in one row. */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-sm bg-muted p-1">
      {options.map((o) => (
        // biome-ignore lint/a11y/useSemanticElements: an ARIA radio group of buttons (APG segmented control), not form radios.
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={[
            "h-control-sm rounded-xs px-5 text-small font-medium transition-colors",
            o.value === value ? "bg-surface text-primary shadow-node" : "text-secondary hover:text-primary",
          ].join(" ")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
