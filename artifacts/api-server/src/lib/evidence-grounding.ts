import type { EvidenceCandidate, VerifiedCitation } from "@workspace/api-zod";

export type CurrentEvidence = {
  id: string;
  projectId: number;
  fileId: string;
  originalName: string;
  sha256: string;
  extractorVersion: string;
  text: string;
  location: EvidenceCandidate["location"];
};
export function evidenceCandidateMatches(
  candidate: EvidenceCandidate,
  current?: CurrentEvidence,
): boolean {
  return (
    !!current &&
    current.projectId === candidate.projectId &&
    current.fileId === candidate.fileId &&
    current.sha256 === candidate.sha256 &&
    current.extractorVersion === candidate.extractorVersion &&
    current.originalName === candidate.originalName &&
    current.text.slice(
      candidate.segmentStart,
      candidate.segmentStart + candidate.text.length,
    ) === candidate.text &&
    Object.entries(candidate.location).every(
      ([key, value]) =>
        current.location[key as keyof typeof current.location] === value,
    )
  );
}
export function bindEvidenceCitations(
  raw: { segmentId: string; quote: string }[],
  candidates: EvidenceCandidate[],
  invalid: (message: string) => never,
): VerifiedCitation[] {
  return raw.map((citation) => {
    const source = candidates.find((c) => c.segmentId === citation.segmentId);
    if (!source || !source.text.includes(citation.quote))
      return invalid(
        "AI 출처 또는 인용이 실제 제공한 증빙과 일치하지 않습니다.",
      );
    const {
      text: _text,
      segmentStart: _start,
      selection: _selection,
      ...metadata
    } = source;
    return { ...metadata, quote: citation.quote, availability: "available" };
  });
}
export function validateGroundedCoachingText(
  text: string,
  allowedText: string,
  invalid: (message: string) => never,
) {
  const known = new Set(
    allowedText.normalize("NFKC").match(/\p{Nd}+(?:[.,]\p{Nd}+)*/gu) || [],
  );
  if (
    (text.normalize("NFKC").match(/\p{Nd}+(?:[.,]\p{Nd}+)*/gu) || []).some(
      (n) => !known.has(n),
    )
  )
    return invalid("AI가 원문 또는 인용에 없는 수치를 제시했습니다.");
  if (/(허위|거짓|날조|조작).{0,12}(경력|이력|주장|입니다|이다)/u.test(text))
    return invalid("AI 응답에 근거로 확정할 수 없는 단정이 포함되어 있습니다.");
  if (
    /(?:api[ _-]?(?:key|키)|비밀번호|password|시크릿|인증.?토큰).{0,30}(?:보내|전송|공유|제출|알려|입력)/iu.test(
      text,
    )
  )
    return invalid(
      "AI 응답에 문서 피드백과 무관한 민감정보 요청이 포함되어 있습니다.",
    );
}
