import { and, eq, inArray, ilike, sql, desc, count } from "drizzle-orm";
import {
  db,
  projectsTable as projects,
  projectEvidenceFilesTable as files,
  projectEvidenceSegmentsTable as segments,
} from "@workspace/db";

const fields = {
  id: segments.id,
  fileId: files.id,
  projectId: projects.id,
  projectName: projects.name,
  originalName: files.originalName,
  ordinal: segments.ordinal,
  text: segments.text,
  location: segments.location,
  sha256: files.sha256,
  extractorVersion: files.extractorVersion,
};
const pattern = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;
const ownership = (userId: number, ids: number[], readableOnly = false) =>
  and(
    eq(projects.userId, userId),
    inArray(projects.id, ids),
    readableOnly
      ? inArray(files.status, ["ready", "needs_processing"])
      : undefined,
  );
export async function searchOwnedEvidence(
  userId: number,
  projectIds: number[],
  options: { q?: string; fileId?: string; limit: number; offset: number },
) {
  const where = and(
    ownership(userId, projectIds),
    options.fileId ? eq(files.id, options.fileId) : undefined,
    options.q ? ilike(segments.text, pattern(options.q)) : undefined,
  );
  const [{ total }] = await db
    .select({ total: count() })
    .from(segments)
    .innerJoin(files, eq(files.id, segments.fileId))
    .innerJoin(projects, eq(projects.id, files.projectId))
    .where(where);
  const rows = await db
    .select(fields)
    .from(segments)
    .innerJoin(files, eq(files.id, segments.fileId))
    .innerJoin(projects, eq(projects.id, files.projectId))
    .where(where)
    .orderBy(files.createdAt, files.id, segments.ordinal)
    .limit(options.limit)
    .offset(options.offset);
  return {
    segments: rows,
    total,
    limit: options.limit,
    offset: options.offset,
  };
}
export async function feedbackEvidencePool(
  userId: number,
  ids: number[],
  keywords: string[],
) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL statement_timeout = '10000ms'`);
    const rank = keywords.length
      ? sql<number>`(${sql.join(
          keywords.map(
            (word) =>
              sql`CASE WHEN ${segments.text} ILIKE ${pattern(word)} THEN 1 ELSE 0 END`,
          ),
          sql` + `,
        )})`
      : sql<number>`0`;
    const matched = keywords.length
      ? await tx
          .select({ ...fields, rank })
          .from(segments)
          .innerJoin(files, eq(files.id, segments.fileId))
          .innerJoin(projects, eq(projects.id, files.projectId))
          .where(and(ownership(userId, ids, true), sql`${rank} > 0`))
          .orderBy(desc(rank), segments.id)
          .limit(64)
      : [];
    // Include a small independent sample for omissions that do not share words
    // with the original document. This is explicitly partial search coverage.
    const contextual = await Promise.all(
      ids.map((id) =>
        tx
          .select({ ...fields, rank: sql<number>`0` })
          .from(segments)
          .innerJoin(files, eq(files.id, segments.fileId))
          .innerJoin(projects, eq(projects.id, files.projectId))
          .where(ownership(userId, [id], true))
          .orderBy(
            desc(
              sql`CASE WHEN ${segments.text} ~* '(accuracy|recall|precision|latency|성능|정확도|실험|결과|구현|평가)' THEN 1 ELSE 0 END`,
            ),
            files.id,
            segments.ordinal,
          )
          .limit(3),
      ),
    );
    const [{ totalSegments }] = await tx
      .select({ totalSegments: count() })
      .from(segments)
      .innerJoin(files, eq(files.id, segments.fileId))
      .innerJoin(projects, eq(projects.id, files.projectId))
      .where(ownership(userId, ids, true));
    const [{ readableFiles }] = await tx
      .select({ readableFiles: count() })
      .from(files)
      .innerJoin(projects, eq(projects.id, files.projectId))
      .where(and(ownership(userId, ids, true), sql`${files.segmentCount} > 0`));
    return {
      matched,
      contextual: contextual.flat(),
      totalSegments,
      readableFiles,
    };
  });
}
export async function currentOwnedSegments(
  userId: number,
  projectIds: number[],
  segmentIds: string[],
  connection: Pick<typeof db, "select"> = db,
) {
  if (!segmentIds.length) return [];
  return connection
    .select(fields)
    .from(segments)
    .innerJoin(files, eq(files.id, segments.fileId))
    .innerJoin(projects, eq(projects.id, files.projectId))
    .where(
      and(
        ownership(userId, projectIds, true),
        inArray(segments.id, segmentIds),
      ),
    );
}
