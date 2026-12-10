import type { SVGProps } from "react";

/** Wakeelk's navigation family: open corners, squared loops and paired connection points. */
const paths = {
  home: "M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1Z M9 8h6",
  workflows: "M4 4h6v6H4z M14 14h6v6h-6z M7 10v7h7 M10 7h7v7",
  knowledge:
    "M4 5h6c1 0 2 .6 2 1.5C12 5.6 13 5 14 5h6v14h-6c-1 0-2 .6-2 1.5 0-.9-1-1.5-2-1.5H4Z M12 7v10 M7 9h2 M15 9h2 M7 12h2 M15 12h2",
  tables: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z M4 9h16 M9 9v11 M9 14h11",
  variables: "M8 4H6v6l-2 2 2 2v6h2 M16 4h2v6l2 2-2 2v6h-2 M11 9l2 6 M13 9l-2 6",
  versions: "M6 4v10a4 4 0 0 0 4 4h7 M6 8h8a3 3 0 0 1 3 3v3 M4 4h4 M15 18l2-2 2 2-2 2Z",
  evals: "M8 4h8 M10 4v6l-5 8a1.3 1.3 0 0 0 1 2h12a1.3 1.3 0 0 0 1-2l-5-8V4 M8 15h8 M10 17l1.5 1.5L15 15",
  conversations: "M4 5h12v10H9l-5 4Z M16 8h4v12l-5-3h-3 M7 9h6 M7 12h3",
  connections: "M3 8h6v8H3z M15 8h6v8h-6z M9 10h6 M9 14h6 M6 5v3 M18 16v3",
  settings: "M5 7h14 M5 17h14 M8 4v6 M16 14v6 M8 14v6 M16 4v6",
  agent: "M5 7h14a1 1 0 0 1 1 1v11H4V8a1 1 0 0 1 1-1Z M12 4v3 M8 11v2 M16 11v2 M8 16h8 M2 11h2 M20 11h2",
  plus: "M12 5v14 M5 12h14",
  play: "M8 5.5v13a.5.5 0 0 0 .76.43l10.4-6.5a.5.5 0 0 0 0-.86L8.76 5.07A.5.5 0 0 0 8 5.5Z",
  pulse: "M3 12h4l2.5-6 5 12L17 12h4",
  spark: "M12 3v4 M12 17v4 M3 12h4 M17 12h4 M8 12a4 4 0 0 0 4-4 4 4 0 0 0 4 4 4 4 0 0 0-4 4 4 4 0 0 0-4-4Z",
  upload: "M12 15V4 M8 8l4-4 4 4 M4 14v6h16v-6",
  arrow: "M5 12h14 M14 7l5 5-5 5",
  globe:
    "M12 3.25a8.75 8.75 0 1 0 0 17.5 8.75 8.75 0 0 0 0-17.5Z M3.5 12h17 M12 3.25c2.2 2.4 3.3 5.3 3.3 8.75S14.2 18.35 12 20.75 M12 3.25C9.8 5.65 8.7 8.55 8.7 12s1.1 6.35 3.3 8.75",
  sun: "M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.6 5.6l1.4 1.4 M17 17l1.4 1.4 M5.6 18.4l1.4-1.4 M17 7l1.4-1.4 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  moon: "M19 15.5A8 8 0 0 1 8.5 5 8 8 0 1 0 19 15.5Z",
} as const;

export type WakeelkIconName = keyof typeof paths;

/** Decorative by default; the surrounding button or link owns the accessible action name. */
export function WakeelkIcon({ name, ...props }: SVGProps<SVGSVGElement> & { name: WakeelkIconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d={paths[name]} />
    </svg>
  );
}
