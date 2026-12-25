/** A label, its value, and the value's direction when it is not the page's own (an address, a name). */
export type Fact = readonly [label: string, value: string, dir?: "ltr" | "auto"];

/** What is known about one connection, a line each. Missing facts are left out, not dashed. */
export function Facts({ facts }: { facts: (Fact | undefined)[] }) {
  return (
    <dl className="wk-facts">
      {facts
        .filter((f): f is Fact => f !== undefined)
        .map(([label, value, dir]) => (
          <div key={label} className="contents">
            <dt>{label}</dt>
            <dd title={value}>{dir ? <bdi dir={dir}>{value}</bdi> : value}</dd>
          </div>
        ))}
    </dl>
  );
}
