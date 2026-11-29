import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  uuid,
  jsonb,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { usersTable } from "./users";

export type EvidenceLocation = {
  kind: "pdf" | "slide" | "code" | "text" | "notebook";
  page?: number;
  slide?: number;
  cell?: number;
  cellType?: string;
  lineStart: number;
  lineEnd: number;
};

export const projectsTable = pgTable(
  "projects",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("projects_user_idx").on(t.userId)],
);

export const projectEvidenceFilesTable = pgTable(
  "project_evidence_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projectsTable.id, { onDelete: "cascade" }),
    originalName: text("original_name").notNull(),
    extension: text("extension").notNull(),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    sha256: text("sha256").notNull(),
    status: text("status")
      .$type<"processing" | "ready" | "needs_processing" | "failed">()
      .notNull()
      .default("processing"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    extractorVersion: text("extractor_version").notNull().default("1"),
    extractedChars: integer("extracted_chars").notNull().default(0),
    segmentCount: integer("segment_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    index("project_evidence_files_project_idx").on(t.projectId),
    check(
      "project_evidence_files_status_check",
      sql`${t.status} in ('processing', 'ready', 'needs_processing', 'failed')`,
    ),
  ],
);

export const projectEvidenceSegmentsTable = pgTable(
  "project_evidence_segments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fileId: uuid("file_id")
      .notNull()
      .references(() => projectEvidenceFilesTable.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    text: text("text").notNull(),
    location: jsonb("location").$type<EvidenceLocation>().notNull(),
  },
  (t) => [
    uniqueIndex("project_evidence_segments_file_ordinal_idx").on(
      t.fileId,
      t.ordinal,
    ),
  ],
);
