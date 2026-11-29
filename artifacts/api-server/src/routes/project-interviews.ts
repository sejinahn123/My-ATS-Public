import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  ProjectInterviewInputSchema,
  ProjectInterviewAnswerSchema,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/auth";
import { FeedbackError } from "../lib/evidence-feedback-core";
import {
  projectInterviewConfig,
  prepareProjectInterview,
  getProjectInterview,
  listProjectInterviews,
  advanceProjectInterview,
  saveProjectInterviewAnswer,
  endProjectInterview,
  deleteProjectInterview,
  projectInterviewSource,
} from "../lib/project-interviews";
const router = Router();
router.use("/project-interviews", requireAuth, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
function route(fn: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof FeedbackError) {
        res
          .status(error.status)
          .json({ code: error.code, error: error.message });
        return;
      }
      if (error instanceof z.ZodError) {
        res
          .status(400)
          .json({
            code: "INVALID_INPUT",
            error: "입력값과 면접 버전을 확인해주세요.",
          });
        return;
      }
      req.log?.error(
        { code: "PROJECT_INTERVIEW_INTERNAL" },
        "Project interview operation failed",
      );
      res
        .status(500)
        .json({
          code: "INTERNAL_ERROR",
          error:
            "프로젝트 면접 처리에 실패했습니다. 잠시 후 다시 시도해주세요.",
        });
    }
  };
}
const id = (req: Request) => z.string().uuid().parse(req.params.id);
const revision = z
  .object({ expectedRevision: z.number().int().nonnegative() })
  .strict();
router.get(
  "/project-interviews/config",
  route(async (_req, res) => {
    res.json(await projectInterviewConfig());
  }),
);
router.get(
  "/project-interviews",
  route(async (req, res) => {
    const p = z
      .object({
        limit: z.coerce.number().int().min(1).max(50).default(20),
        offset: z.coerce.number().int().min(0).max(1000).default(0),
      })
      .parse(req.query);
    res.json(
      await listProjectInterviews(req.session.userId!, p.limit, p.offset),
    );
  }),
);
router.post(
  "/project-interviews",
  route(async (req, res) => {
    res
      .status(201)
      .json(
        await prepareProjectInterview(
          req.session.userId!,
          ProjectInterviewInputSchema.parse(req.body),
        ),
      );
  }),
);
router.get(
  "/project-interviews/:id",
  route(async (req, res) => {
    res.json(await getProjectInterview(req.session.userId!, id(req)));
  }),
);
router.post(
  "/project-interviews/:id/advance",
  route(async (req, res) => {
    const input = revision
      .extend({ confirmExternalProcessing: z.literal(true) })
      .parse(req.body);
    res.json(
      await advanceProjectInterview(
        req.session.userId!,
        id(req),
        input.expectedRevision,
      ),
    );
  }),
);
router.put(
  "/project-interviews/:id/turns/:turnId/answer",
  route(async (req, res) => {
    res.json(
      await saveProjectInterviewAnswer(
        req.session.userId!,
        id(req),
        z.string().uuid().parse(req.params.turnId),
        ProjectInterviewAnswerSchema.parse(req.body),
      ),
    );
  }),
);
router.post(
  "/project-interviews/:id/end",
  route(async (req, res) => {
    res.json(
      await endProjectInterview(
        req.session.userId!,
        id(req),
        revision.parse(req.body).expectedRevision,
      ),
    );
  }),
);
router.delete(
  "/project-interviews/:id",
  route(async (req, res) => {
    await deleteProjectInterview(
      req.session.userId!,
      id(req),
      revision.parse(req.body).expectedRevision,
    );
    res.sendStatus(204);
  }),
);
router.get(
  "/project-interviews/:id/sources/:segmentId",
  route(async (req, res) => {
    const query = z
      .object({
        purpose: z
          .enum(["prepared", "question", "feedback"])
          .default("prepared"),
        turnId: z.string().uuid().optional(),
      })
      .parse(req.query);
    res.json(
      await projectInterviewSource(
        req.session.userId!,
        id(req),
        z.string().uuid().parse(req.params.segmentId),
        query.purpose,
        query.turnId,
      ),
    );
  }),
);
export default router;
