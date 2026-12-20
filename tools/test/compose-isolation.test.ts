import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

/**
 * Security audit F-05, architecture §5 and threat T10: in production the services that handle
 * untrusted input are cut off from the database, Redis, the object store and the internet, and run
 * locked down. This reads the compose file itself, so a later edit cannot quietly undo it.
 */

interface Service {
  networks?: string[] | Record<string, unknown>;
  read_only?: boolean;
  cap_drop?: string[];
  security_opt?: string[];
  pids_limit?: number;
  tmpfs?: string[];
}

const compose = parse(readFileSync(new URL("../../infra/hostinger/compose.yml", import.meta.url), "utf8"), {
  merge: true,
}) as { services: Record<string, Service>; networks: Record<string, { internal?: boolean } | null> };

const networksOf = (name: string): string[] => {
  const n = compose.services[name]?.networks;
  if (n === undefined) return ["default"];
  return (Array.isArray(n) ? n : Object.keys(n)).sort();
};

const onNetwork = (network: string) =>
  Object.keys(compose.services)
    .filter((name) => networksOf(name).includes(network))
    .sort();

describe("production compose isolation", () => {
  test("the sandbox reaches only egress and is reached only by the worker", () => {
    expect(networksOf("sandbox")).toEqual(["sandbox", "sandbox-egress"]);
    expect(onNetwork("sandbox")).toEqual(["sandbox", "worker"]);
    expect(onNetwork("sandbox-egress")).toEqual(["egress", "sandbox"]);
  });

  test("the parser reaches nothing and is reached only by the worker", () => {
    expect(networksOf("parser")).toEqual(["parser"]);
    expect(onNetwork("parser")).toEqual(["parser", "worker"]);
  });

  test("their networks have no route out", () => {
    for (const net of ["sandbox", "sandbox-egress", "parser"]) expect(compose.networks[net]?.internal).toBe(true);
  });

  test("nothing with data is on an untrusted network", () => {
    for (const net of ["sandbox", "sandbox-egress", "parser"]) {
      for (const data of ["postgres", "redis", "objects", "api", "channels"])
        expect(onNetwork(net)).not.toContain(data);
    }
  });

  test.each(["sandbox", "parser", "egress"])("%s runs read-only, without capabilities or privilege gain", (name) => {
    const s = compose.services[name];
    expect(s?.read_only).toBe(true);
    expect(s?.cap_drop).toEqual(["ALL"]);
    expect(s?.security_opt).toContain("no-new-privileges:true");
    expect(s?.pids_limit).toBeGreaterThan(0);
    expect(s?.tmpfs?.some((t) => t.startsWith("/tmp:") && t.includes("noexec"))).toBe(true);
  });
});
