import { getAI } from "./openai";
import type { InterviewGenerationSource } from "@workspace/api-zod";

// There is no runtime mock switch. Tests replace this adapter in their isolated
// test app and explicitly label persisted fixture output as test_mock.
export async function getProjectInterviewAI() {
  const ai = await getAI();
  return { ...ai, origin: "provider" as InterviewGenerationSource };
}
