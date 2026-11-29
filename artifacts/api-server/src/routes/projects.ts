import { Router, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { and, eq, desc, count, ilike, sql } from "drizzle-orm";
import {
  db,
  projectsTable as projects,
  projectEvidenceFilesTable as files,
  projectEvidenceSegmentsTable as segments,
  usersTable,
} from "@workspace/db";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { access, rm } from "node:fs/promises";
import { requireAuth } from "../middlewares/auth";
import { searchOwnedEvidence } from '../lib/project-evidence-search';
import { EVIDENCE_LIMITS } from "../lib/evidence-extraction";
import {
  evidencePath,
  saveEvidence,
  stageRemoval,
  runEvidenceExtraction,
} from "../lib/evidence-storage";

class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
const router = Router();
router.use("/projects", requireAuth);
const idSchema = z.coerce.number().int().positive().max(2147483647);
const projectBody = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine((v) => !v.includes("\0")),
    description: z
      .string()
      .trim()
      .max(10000)
      .refine((v) => !v.includes("\0"))
      .default(""),
  })
  .strict();
const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
const projectId = (req: Request) => idSchema.parse(req.params.projectId);
const fileId = (req: Request) => z.string().uuid().parse(req.params.fileId);
const notFound = () =>
  new HttpError(404, "NOT_FOUND", "프로젝트 또는 파일을 찾을 수 없습니다.");
function route(fn: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (error instanceof HttpError) {
        res
          .status(error.status)
          .json({ error: error.message, code: error.code });
        return;
      }
      if (error instanceof z.ZodError) {
        res
          .status(400)
          .json({
            error: "입력값 또는 조회 범위를 확인해주세요.",
            code: "INVALID_INPUT",
          });
        return;
      }
      if (error instanceof multer.MulterError) {
        res
          .status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400)
          .json({
            error:
              error.code === "LIMIT_FILE_SIZE"
                ? "파일은 최대 10MB까지 등록할 수 있습니다."
                : "한 번에 파일 하나만 등록할 수 있습니다. file 필드를 확인해주세요.",
            code: error.code,
          });
        return;
      }
      req.log?.error({ err: error }, "Project evidence operation failed");
      res
        .status(500)
        .json({
          error: "자료 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",
          code: "INTERNAL_ERROR",
        });
    }
  };
}
async function ownedProject(req: Request) {
  const [project] = await db
    .select()
    .from(projects)
    .where(
      and(
        eq(projects.id, projectId(req)),
        eq(projects.userId, req.session.userId!),
      ),
    );
  if (!project) throw notFound();
  return project;
}
async function ownedFile(req: Request) {
  const project = await ownedProject(req);
  const [file] = await db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId(req)), eq(files.projectId, project.id)));
  if (!file) throw notFound();
  return { project, file };
}

router.get(
  "/projects",
  route(async (req, res) => {
    res.json({
      projects: await db
        .select()
        .from(projects)
        .where(eq(projects.userId, req.session.userId!))
        .orderBy(desc(projects.updatedAt)),
      limits: EVIDENCE_LIMITS,
    });
  }),
);
router.post(
  "/projects",
  route(async (req, res) => {
    const data = projectBody.parse(req.body);
    const project = await db.transaction(async (tx) => {
      await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.id, req.session.userId!))
        .for("update");
      const [total] = await tx
        .select({ count: count() })
        .from(projects)
        .where(eq(projects.userId, req.session.userId!));
      if (total.count >= EVIDENCE_LIMITS.maxProjectsPerUser)
        throw new HttpError(
          409,
          "PROJECT_LIMIT",
          "프로젝트는 최대 50개까지 등록할 수 있습니다.",
        );
      const [row] = await tx
        .insert(projects)
        .values({ ...data, userId: req.session.userId! })
        .returning();
      return row;
    });
    res.status(201).json(project);
  }),
);
router.get(
  "/projects/:projectId",
  route(async (req, res) => {
    const project = await ownedProject(req);
    // A process stopped during an upload cannot leave an endless loading state.
    await db
      .update(files)
      .set({
        status: "failed",
        errorCode: "EXTRACTION_INTERRUPTED",
        errorMessage:
          "추출 작업이 중단되었습니다. 파일을 삭제한 뒤 다시 등록해주세요.",
        processedAt: new Date(),
      })
      .where(
        and(
          eq(files.projectId, project.id),
          eq(files.status, "processing"),
          sql`${files.createdAt} < now() - interval '2 minutes'`,
        ),
      );
    res.json({
      project,
      files: await db
        .select()
        .from(files)
        .where(eq(files.projectId, project.id))
        .orderBy(desc(files.createdAt)),
      limits: EVIDENCE_LIMITS,
    });
  }),
);
router.patch(
  "/projects/:projectId",
  route(async (req, res) => {
    const data = projectBody.partial().parse(req.body);
    if (!Object.keys(data).length)
      throw new HttpError(400, "INVALID_INPUT", "수정할 내용을 입력해주세요.");
    const [project] = await db
      .update(projects)
      .set({ ...data, updatedAt: new Date() })
      .where(
        and(
          eq(projects.id, projectId(req)),
          eq(projects.userId, req.session.userId!),
        ),
      )
      .returning();
    if (!project) throw notFound();
    res.json(project);
  }),
);

async function deleteWithStorage(req: Request, onlyFile: boolean) {
  let removal: Awaited<ReturnType<typeof stageRemoval>> = null;
  try {
    await db.transaction(async (tx) => {
      const [project] = await tx
        .select()
        .from(projects)
        .where(
          and(
            eq(projects.id, projectId(req)),
            eq(projects.userId, req.session.userId!),
          ),
        )
        .for("update");
      if (!project) throw notFound();
      if (onlyFile) {
        const [file] = await tx
          .select()
          .from(files)
          .where(
            and(eq(files.id, fileId(req)), eq(files.projectId, project.id)),
          );
        if (!file) throw notFound();
        removal = await stageRemoval(
          evidencePath(project.userId, project.id, file.id),
        );
        await tx.delete(files).where(eq(files.id, file.id));
        await tx
          .update(projects)
          .set({ updatedAt: new Date() })
          .where(eq(projects.id, project.id));
      } else {
        removal = await stageRemoval(evidencePath(project.userId, project.id));
        await tx.delete(projects).where(eq(projects.id, project.id));
      }
    });
  } catch (error) {
    const staged = removal as Awaited<ReturnType<typeof stageRemoval>>;
    if (staged) await staged.restore();
    throw error;
  }
  const staged = removal as Awaited<ReturnType<typeof stageRemoval>>;
  if (staged) {
    try {
      await staged.finish();
    } catch (error) {
      req.log?.error(
        { err: error },
        "Staged evidence removal needs filesystem cleanup",
      );
    }
  }
}
router.delete(
  "/projects/:projectId",
  route(async (req, res) => {
    await deleteWithStorage(req, false);
    res.sendStatus(204);
  }),
);
router.delete(
  "/projects/:projectId/files/:fileId",
  route(async (req, res) => {
    await deleteWithStorage(req, true);
    res.sendStatus(204);
  }),
);

const mimeTypes: Record<string, string[]> = {
  ".pdf": ["application/pdf"],
  ".pptx": [
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/zip",
  ],
  ".md": ["text/plain", "text/markdown", "text/x-markdown"],
  ".txt": ["text/plain"],
  ".py": ["text/plain", "text/x-python", "application/x-python-code"],
  ".ipynb": ["application/json", "application/x-ipynb+json", "text/plain"],
};
function safeName(raw: string) {
  const utf8 = Buffer.from(raw, "latin1").toString("utf8").normalize("NFC");
  return path.posix
    .basename(path.win32.basename(utf8))
    .replace(/[\x00-\x1f\x7f]/g, "")
    .trim()
    .slice(0, 240);
}
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: EVIDENCE_LIMITS.maxFileBytes,
    files: 1,
    fields: 0,
    parts: 2,
    headerPairs: 50,
  },
  fileFilter: (_req, file, done) => {
    const extension = path.extname(safeName(file.originalname)).toLowerCase();
    if (
      !EVIDENCE_LIMITS.extensions.includes(extension) ||
      !(
        mimeTypes[extension]?.includes(file.mimetype) ||
        file.mimetype === "application/octet-stream"
      )
    ) {
      done(
        new HttpError(
          415,
          "UNSUPPORTED_TYPE",
          "PDF, PPTX, MD, TXT, PY, IPYNB 파일만 지원하며 확장자와 파일 형식이 일치해야 합니다.",
        ),
      );
      return;
    }
    done(null, true);
  },
}).single("file");
let activeUploads = 0;
router.post(
  "/projects/:projectId/files",
  route(async (req, res) => {
    const project = await ownedProject(req);
    if (activeUploads >= 2)
      throw new HttpError(
        429,
        "UPLOAD_BUSY",
        "현재 자료를 처리 중입니다. 잠시 후 다시 등록해주세요.",
      );
    activeUploads++;
    let stored: string | undefined,
      committed = false;
    try {
      await new Promise<void>((resolve, reject) =>
        upload(req, res, (error) => (error ? reject(error) : resolve())),
      );
      if (!req.file?.size)
        throw new HttpError(
          400,
          "EMPTY_FILE",
          "비어 있지 않은 파일을 선택해주세요.",
        );
      const name = safeName(req.file.originalname),
        extension = path.extname(name).toLowerCase();
      if (
        (extension === ".pdf" &&
          !req.file.buffer.subarray(0, 1024).includes(Buffer.from("%PDF-"))) ||
        (extension === ".pptx" &&
          !req.file.buffer.subarray(0, 2).equals(Buffer.from("PK")))
      ) {
        throw new HttpError(
          415,
          "CONTENT_MISMATCH",
          "파일 내용이 확장자와 일치하지 않습니다. 원본 형식으로 다시 저장해주세요.",
        );
      }
      const id = randomUUID();
      await db.transaction(async (tx) => {
        const [owner] = await tx
          .select()
          .from(projects)
          .where(
            and(
              eq(projects.id, project.id),
              eq(projects.userId, project.userId),
            ),
          )
          .for("update");
        if (!owner) throw notFound();
        const [total] = await tx
          .select({ count: count() })
          .from(files)
          .where(eq(files.projectId, project.id));
        if (total.count >= EVIDENCE_LIMITS.maxFilesPerProject)
          throw new HttpError(
            409,
            "FILE_LIMIT",
            "프로젝트당 파일은 최대 20개입니다. 기존 파일을 삭제한 뒤 등록해주세요.",
          );
        stored = await saveEvidence(
          project.userId,
          project.id,
          id,
          req.file!.buffer,
        );
        await tx
          .insert(files)
          .values({
            id,
            projectId: project.id,
            originalName: name,
            extension,
            mimeType: req.file!.mimetype,
            byteSize: req.file!.size,
            sha256: createHash("sha256").update(req.file!.buffer).digest("hex"),
          });
        await tx
          .update(projects)
          .set({ updatedAt: new Date() })
          .where(eq(projects.id, project.id));
      });
      committed = true;
      const result = await runEvidenceExtraction(stored!, extension);
      const file = await db.transaction(async (tx) => {
        const [owner] = await tx
          .select()
          .from(projects)
          .where(
            and(
              eq(projects.id, project.id),
              eq(projects.userId, project.userId),
            ),
          )
          .for("update");
        if (!owner) throw notFound();
        const [row] = await tx
          .update(files)
          .set({
            status: result.status,
            errorCode: result.errorCode,
            errorMessage: result.errorMessage,
            extractedChars: result.segments.reduce(
              (n, s) => n + s.text.length,
              0,
            ),
            segmentCount: result.segments.length,
            processedAt: new Date(),
          })
          .where(and(eq(files.id, id), eq(files.projectId, project.id)))
          .returning();
        if (!row) throw notFound();
        // Keep individual SQL statements under PostgreSQL's parameter limit.
        for (let i = 0; i < result.segments.length; i += 100) {
          await tx
            .insert(segments)
            .values(
              result.segments
                .slice(i, i + 100)
                .map((s, j) => ({ fileId: id, ordinal: i + j + 1, ...s })),
            );
        }
        return row;
      });
      res.status(201).json(file);
    } finally {
      activeUploads--;
      if (stored && !committed) await rm(stored, { force: true });
    }
  }),
);

router.get(
  "/projects/:projectId/files/:fileId",
  route(async (req, res) => {
    const { file } = await ownedFile(req);
    const { limit, offset } = pagination.parse(req.query);
    res.json({
      file,
      segments: await db
        .select()
        .from(segments)
        .where(eq(segments.fileId, file.id))
        .orderBy(segments.ordinal)
        .limit(limit)
        .offset(offset),
      total: file.segmentCount,
      limit,
      offset,
    });
  }),
);
router.get(
  "/projects/:projectId/files/:fileId/download",
  route(async (req, res) => {
    const { project, file } = await ownedFile(req);
    const filename = evidencePath(project.userId, project.id, file.id);
    try {
      await access(filename);
    } catch {
      throw new HttpError(
        404,
        "FILE_MISSING",
        "원본 파일이 없습니다. 파일을 다시 등록해주세요.",
      );
    }
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    });
    res.download(
      filename,
      file.originalName,
      { dotfiles: "allow" },
      (error) => {
        if (error && !res.headersSent)
          res
            .status(404)
            .json({
              error: "원본 파일을 읽지 못했습니다.",
              code: "FILE_MISSING",
            });
      },
    );
  }),
);
router.get(
  "/projects/:projectId/segments",
  route(async (req, res) => {
    const project = await ownedProject(req);
    const { limit, offset } = pagination.parse(req.query);
    const query = z
      .object({
        q: z.string().trim().min(1).max(200).optional(),
        fileId: z.string().uuid().optional(),
      })
      .parse(req.query);
    const result = await searchOwnedEvidence(req.session.userId!, [project.id], { ...query, limit, offset });
    res.json({ projectId: project.id, ...result });
  }),
);
export default router;
