import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Dropdown (ADR-066 VR-04): the Studio's single styled select.
 *
 * Built on Radix Select, which the repository already depends on for Dialog. It brings the parts
 * that are easy to get wrong and expensive to hand-roll: typeahead, roving focus, Escape and
 * outside-press to close, focus returned to the trigger, a portal that escapes `overflow: hidden`,
 * collision flipping, scroll buttons on long lists and correct ARIA listbox semantics.
 *
 * It does not replace `Select` in Field.tsx. That one is a native `<select>`, which is the better
 * control inside dense forms and on a phone, where the platform picker wins. Screens migrate to
 * this one when they want the styled list; both read the same tokens, so they agree visually.
 *
 * Direction is a prop rather than read from the document: Radix defaults to `ltr` unless told
 * otherwise, and a dropdown that opens on the wrong edge in Arabic is a real bug.
 */

export interface DropdownOption<T extends string> {
  value: T;
  label: string;
  /** Marks an option written in a different script, so it is announced and shaped correctly. */
  lang?: string;
  disabled?: boolean;
}

export interface DropdownProps<T extends string> {
  value: T;
  options: readonly DropdownOption<T>[];
  onChange: (value: T) => void;
  /** Accessible name. Required: an unlabelled dropdown is unusable with a screen reader. */
  label: string;
  dir?: "ltr" | "rtl";
  size?: "default" | "large";
  disabled?: boolean;
  /** Marks the control invalid; pair it with the describing error text in a `Field`. */
  invalid?: boolean;
  /** Drops the border and resting surface: for a toolbar control, not a form row. */
  quiet?: boolean;
  /** Fills the width of its row, as a form control should. */
  block?: boolean;
  /** Shown before the value, e.g. a globe for a language picker. Decorative. */
  icon?: ReactNode;
  id?: string;
  "aria-describedby"?: string;
}

export function Dropdown<T extends string>({
  value,
  options,
  onChange,
  label,
  dir = "ltr",
  size = "default",
  disabled = false,
  invalid = false,
  block = false,
  quiet = false,
  icon,
  id,
  "aria-describedby": describedBy,
}: DropdownProps<T>) {
  const selected = options.find((o) => o.value === value);
  return (
    <SelectPrimitive.Root value={value} onValueChange={(next) => onChange(next as T)} dir={dir} disabled={disabled}>
      <SelectPrimitive.Trigger
        id={id}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={`wk-dropdown-trigger wk-dropdown-trigger-${size}${block ? " wk-dropdown-trigger-block" : ""}${quiet ? " wk-dropdown-trigger-quiet" : ""}`}
      >
        <span className="wk-dropdown-value">
          {icon}
          {/*
            Not `asChild`: Radix renders the selected value through a Fragment, which cannot take
            the className or style a slot would hand it. The wrapper carries them instead.
          */}
          <span className="wk-dropdown-value-text" {...(selected?.lang === undefined ? {} : { lang: selected.lang })}>
            <SelectPrimitive.Value />
          </span>
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown className="wk-dropdown-chevron size-icon" strokeWidth={1.75} aria-hidden="true" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content position="popper" sideOffset={4} className="wk-dropdown-content">
          <SelectPrimitive.ScrollUpButton className="wk-dropdown-scroll">
            <ChevronDown className="size-icon rotate-180" strokeWidth={1.75} aria-hidden="true" />
          </SelectPrimitive.ScrollUpButton>
          <SelectPrimitive.Viewport className="wk-dropdown-viewport">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                disabled={option.disabled ?? false}
                className="wk-dropdown-item"
              >
                <SelectPrimitive.ItemText>
                  <span {...(option.lang === undefined ? {} : { lang: option.lang })}>{option.label}</span>
                </SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator>
                  <Check className="wk-dropdown-check size-icon-sm" strokeWidth={2} aria-hidden="true" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
          <SelectPrimitive.ScrollDownButton className="wk-dropdown-scroll">
            <ChevronDown className="size-icon" strokeWidth={1.75} aria-hidden="true" />
          </SelectPrimitive.ScrollDownButton>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
