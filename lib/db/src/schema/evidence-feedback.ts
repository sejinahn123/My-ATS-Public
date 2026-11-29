import {
  pgTable,
  uuid,
  integer,
  text,
  jsonb,
  timestamp,
  index,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { usersTable } from "./users";
import { resumesTable } from "./resumes";

export const evidenceFeedbackAnalysesTable = pgTable(
  "evidence_feedback_analyses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    resumeId: integer("resume_id").references(() => resumesTable.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    source: text("source").notNull(),
    documentText: text("document_text").notNull(),
    projectIds: jsonb("project_ids").notNull(),
    units: jsonb("units").notNull(),
    candidates: jsonb("candidates").notNull(),
    retrieval: jsonb("retrieval").notNull(),
    status: text("status").notNull().default("prepared"),
    feedback: jsonb("feedback"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    model: text("model"),
    promptVersion: text("prompt_version")
      .notNull()
      .default("evidence-feedback-v1"),
    attemptId: uuid("attempt_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    index("evidence_feedback_user_created_idx").on(t.userId, t.createdAt),
    check(
      "evidence_feedback_status_check",
      sql`${t.status} in ('prepared', 'processing', 'completed', 'blocked', 'failed')`,
    ),
    check(
      "evidence_feedback_source_check",
      sql`${t.source} in ('resume', 'cover_letter', 'combined', 'manual')`,
    ),
  ],
);
