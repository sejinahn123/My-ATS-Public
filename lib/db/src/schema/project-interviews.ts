import {
  pgTable,
  uuid,
  integer,
  text,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { usersTable } from "./users";
import { resumesTable } from "./resumes";
import { companiesTable } from "./companies";
export const projectInterviewSessionsTable = pgTable(
  "project_interview_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    resumeId: integer("resume_id").references(() => resumesTable.id, {
      onDelete: "set null",
    }),
    companyId: integer("company_id").references(() => companiesTable.id, {
      onDelete: "set null",
    }),
    resumeSnapshot: jsonb("resume_snapshot").notNull(),
    companySnapshot: jsonb("company_snapshot"),
    projectIds: jsonb("project_ids").notNull(),
    initialCandidates: jsonb("initial_candidates").notNull(),
    initialRetrieval: jsonb("initial_retrieval").notNull(),
    maxQuestions: integer("max_questions").notNull(),
    maxFollowUpDepth: integer("max_follow_up_depth").notNull(),
    status: text("status").notNull().default("prepared"),
    revision: integer("revision").notNull().default(0),
    attemptId: uuid("attempt_id"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    promptVersion: text("prompt_version")
      .notNull()
      .default("project-interview-v1"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    index("project_interview_user_created_idx").on(t.userId, t.createdAt),
    check(
      "project_interview_status_check",
      sql`${t.status} in ('prepared','blocked','active','processing','completed','ended','failed')`,
    ),
    check(
      "project_interview_limits_check",
      sql`${t.maxQuestions} between 3 and 10 and ${t.maxFollowUpDepth} between 0 and 3 and ${t.revision} >= 0`,
    ),
  ],
);
export const projectInterviewTurnsTable = pgTable(
  "project_interview_turns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => projectInterviewSessionsTable.id, {
        onDelete: "cascade",
      }),
    ordinal: integer("ordinal").notNull(),
    depth: integer("depth").notNull(),
    topicRootId: uuid("topic_root_id").notNull(),
    parentTurnId: uuid("parent_turn_id"),
    question: jsonb("question").notNull(),
    decision: text("decision").notNull(),
    transitionReason: text("transition_reason").notNull(),
    questionCandidates: jsonb("question_candidates").notNull(),
    feedbackCandidates: jsonb("feedback_candidates"),
    answerText: text("answer_text"),
    answerRevision: integer("answer_revision").notNull().default(0),
    answerInputMode: text("answer_input_mode").notNull().default("text"),
    answerMetadata: jsonb("answer_metadata").notNull().default({}),
    feedback: jsonb("feedback"),
    invalidatedNextQuestions: jsonb("invalidated_next_questions")
      .notNull()
      .default([]),
    questionGenerationSource: text("question_generation_source").notNull(),
    feedbackGenerationSource: text("feedback_generation_source"),
    questionModel: text("question_model").notNull(),
    feedbackModel: text("feedback_model"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("project_interview_turn_order_idx").on(t.sessionId, t.ordinal),
    check(
      "project_interview_turn_limits_check",
      sql`${t.ordinal} between 1 and 10 and ${t.depth} between 0 and 3 and ${t.answerRevision} >= 0`,
    ),
    check(
      "project_interview_turn_source_check",
      sql`${t.questionGenerationSource} in ('provider','test_mock') and (${t.feedbackGenerationSource} is null or ${t.feedbackGenerationSource} in ('provider','test_mock'))`,
    ),
  ],
);
