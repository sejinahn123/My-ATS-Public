import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { FeedbackInputSchema } from "@workspace/api-zod";
import { requireAuth } from "../middlewares/auth";
import { FeedbackError } from "../lib/evidence-feedback-core";
import {
  feedbackConfig,
  prepareEvidenceFeedback,
  getEvidenceFeedback,
  listEvidenceFeedback,
  generateEvidenceFeedback,
  evidenceFeedbackSource,
  deleteEvidenceFeedback,
} from "../lib/evidence-feedback";

const router = Router();
router.use("/evidence-feedback", requireAuth, (_req, res, next) => {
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
            error: "입력값과 선택 항목을 확인해주세요.",
            fields: error.issues.map((issue) => ({
              path: issue.path,
              message: issue.message,
            })),
          });
        return;
      }
      // Do not log document text, source text, provider payloads or credentials.
      req.log?.error(
        { code: "FEEDBACK_INTERNAL_ERROR" },
        "Evidence feedback request failed",
      );
      res
        .status(500)
        .json({
          code: "INTERNAL_ERROR",
          error: "상세 피드백 처리에 실패했습니다. 잠시 후 다시 시도해주세요.",
        });
    }
  };
}
const id = (req: Request) => z.string().uuid().parse(req.params.id);
router.get(
  "/evidence-feedback/config",
  route(async (_req, res) => {
    res.json(await feedbackConfig());
  }),
);
router.get(
  "/evidence-feedback",
  route(async (req, res) => {
    const { limit, offset } = z
      .object({
        limit: z.coerce.number().int().min(1).max(50).default(20),
        offset: z.coerce.number().int().min(0).max(1000).default(0),
      })
      .parse(req.query);
    res.json(await listEvidenceFeedback(req.session.userId!, limit, offset));
  }),
);
router.post(
  "/evidence-feedback",
  route(async (req, res) => {
    res
      .status(201)
      .json(
        await prepareEvidenceFeedback(
          req.session.userId!,
          FeedbackInputSchema.parse(req.body),
        ),
      );
  }),
);
router.get(
  "/evidence-feedback/:id",
  route(async (req, res) => {
    res.json(await getEvidenceFeedback(req.session.userId!, id(req)));
  }),
);
router.post(
  "/evidence-feedback/:id/generate",
  route(async (req, res) => {
    z.object({ confirmExternalProcessing: z.literal(true) })
      .strict()
      .parse(req.body);
    res.json(await generateEvidenceFeedback(req.session.userId!, id(req)));
  }),
);
router.get(
  "/evidence-feedback/:id/sources/:segmentId",
  route(async (req, res) => {
    res.json(
      await evidenceFeedbackSource(
        req.session.userId!,
        id(req),
        z.string().uuid().parse(req.params.segmentId),
      ),
    );
  }),
);
router.delete(
  "/evidence-feedback/:id",
  route(async (req, res) => {
    await deleteEvidenceFeedback(req.session.userId!, id(req));
    res.sendStatus(204);
  }),
);
export default router;
