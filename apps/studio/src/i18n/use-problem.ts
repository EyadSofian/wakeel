import { useCallback } from "react";
import { localiseProblem, type ProblemText } from "./problems";
import { useLocale } from "./provider";

/** `localiseProblem` bound to the session's locale: `const say = useProblemText(); say(error.problem)`. */
export function useProblemText(): (problem: { code: string; title: string; fix: string }) => ProblemText {
  const { locale } = useLocale();
  return useCallback((problem) => localiseProblem(problem, locale), [locale]);
}
