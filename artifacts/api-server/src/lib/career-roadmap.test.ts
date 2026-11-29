import { describe, expect, it } from "vitest";
import {
  createRoadmapTasks,
  roadmapInput,
  validateRoadmapReview,
} from "./career-roadmap";
import type { matchNcs } from "./ncs-competencies";

const input = roadmapInput.parse({
  stage: "student",
  grade: 3,
  relatedMonths: 0,
  weeklyMinutes: 15,
  goal: "first_job",
  targetRole: "경영기획",
});

const unavailable: ReturnType<typeof matchNcs> = {
  status: "dataset_unavailable",
  selected: null,
  candidates: [],
  units: [],
  source: null,
  sourceUrl: null,
  suggestions: [],
  counts: { direct: 0, related: 0, needs_evidence: 0, undetermined: 0 },
};

describe("career roadmap", () => {
  it("uses the user's time ceiling and uses senior tasks for 20 years of related experience", () => {
    const student = createRoadmapTasks(input, unavailable);
    const senior = createRoadmapTasks(
      {
        ...input,
        stage: "experienced",
        grade: null,
        relatedMonths: 240,
        goal: "career_growth",
        weeklyMinutes: 75,
      },
      unavailable,
    );
    expect(student.map((task) => task.week)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(
      student.every(
        (task) =>
          task.plannedMinutes === 15 && task.source === null && !task.completed,
      ),
    ).toBe(true);
    expect(senior[0].objective).not.toBe(student[0].objective);
    expect(senior.at(-1)?.objective).not.toBe(student.at(-1)?.objective);
    expect(senior.map((task) => task.plannedMinutes)).toEqual([
      60, 60, 75, 75, 75, 75, 75, 60,
    ]);
    expect(
      roadmapInput.safeParse({ ...input, weeklyMinutes: 16 }).success,
    ).toBe(false);
  });

  it("rejects unknown, duplicate and fabricated AI choices", () => {
    expect(
      validateRoadmapReview(
        { unitIndexes: [2, 0], activityOrder: [1, 0, 2] },
        3,
      ),
    ).toEqual({ unitIndexes: [2, 0], activityOrder: [1, 0, 2] });
    for (const invalid of [
      { unitIndexes: [3], activityOrder: [0, 1, 2] },
      { unitIndexes: [0, 0], activityOrder: [0, 1, 2] },
      { unitIndexes: [], activityOrder: [1, 1, 2] },
      { unitIndexes: [], activityOrder: [0, 1, 2], code: "invented" },
    ])
      expect(() => validateRoadmapReview(invalid, 3)).toThrow();
  });
});
