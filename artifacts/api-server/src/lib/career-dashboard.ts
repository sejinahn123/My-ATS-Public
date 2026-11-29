import { createHash } from "node:crypto";
import {
  estimateSalary,
  getSalaryTable,
  referenceMonth,
  selection,
  type SalarySelection,
} from "./salary-statistics";
import { matchNcs } from "./ncs-competencies";
import type { CareerReport } from "./career-report";
import type { CareerRoadmap } from "./career-roadmap";

type Estimate = ReturnType<typeof estimateSalary>;
type ProfileVersion = {
  revision: number;
  createdAt: string;
  context: string;
  selected: SalarySelection;
  estimate: Estimate;
  ncsCode: string | null;
};
export type StoredHasaSuggestion = {
  inputHash: string;
  roleIndex: number | null;
  periodIndexes: number[];
};
export type CareerState = {
  versions: ProfileVersion[];
  roadmaps: CareerRoadmap[];
  suggestion?: StoredHasaSuggestion;
  report?: CareerReport;
};

export function storedScope(value: unknown, scope: string): CareerState {
  const stored = (value as Record<string, CareerState> | null)?.[scope];
  return stored ?? { versions: [], roadmaps: [] };
}
export function storedSelection(value: unknown, scope: string) {
  const parsed = selection.safeParse(
    (value as Record<string, unknown> | null)?.[scope],
  );
  return parsed.success ? parsed.data : null;
}
export function hashInput(value: unknown) {
  // PostgreSQL JSONB can reorder object keys. Canonicalize them so a reloaded
  // selection has the same fingerprint as the original API request.
  const content = JSON.stringify(value, (_key, input) =>
    input && typeof input === "object" && !Array.isArray(input)
      ? Object.fromEntries(
          Object.keys(input)
            .sort()
            .map((key) => [key, input[key]]),
        )
      : input,
  );
  return createHash("sha256").update(content).digest("hex");
}
export function dashboardResult(
  text: string,
  job: string,
  selected: SalarySelection | null,
  asOf = referenceMonth(),
) {
  const table = getSalaryTable();
  const ncs = matchNcs(text, selected?.targetRole || job, selected?.ncsCode);
  const context = hashInput([
    "career-dashboard-v1",
    text,
    job,
    selected,
    selected?.periods.some((period) => period.end === null) ? asOf : null,
    table?.sha256 ?? null,
    ncs.source?.sha256 ?? null,
  ]);
  return {
    table,
    ncs,
    asOf,
    context,
    estimate: estimateSalary(selected, table, asOf),
  };
}

export function addProfileVersion(
  state: CareerState,
  selected: SalarySelection,
  result: ReturnType<typeof dashboardResult>,
  now = new Date(),
) {
  const last = state.versions.at(-1);
  if (last?.context === result.context) return state;
  return {
    ...state,
    versions: [
      ...state.versions,
      {
        revision: (last?.revision ?? 0) + 1,
        createdAt: now.toISOString(),
        context: result.context,
        selected,
        estimate: result.estimate,
        ncsCode: result.ncs.selected?.code ?? null,
      },
    ],
  };
}
