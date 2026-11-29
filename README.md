# My ATS

**이력서의 경험을 프로젝트 증빙·공식 통계·직무 기준과 연결해, 다음 커리어 준비 행동을 제안하는 취업 지원 시스템**

이력서에 무엇을 썼는지에서 출발해 어떤 근거를 보완하고, 면접에서 무엇을 설명하며, 앞으로 무엇을 준비할지 살펴볼 수 있습니다. 분석 결과와 참고 자료를 함께 확인하는 통합 커리어 리포트를 제공합니다.

[프로젝트 소개](#프로젝트-배경-및-목적) · [주요 기능](#주요-기능) · [시스템 화면](#실제-시스템-화면) · [실행 안내](#설치-및-실행-방법) · [데이터와 한계](#데이터-출처와-시스템-한계)

## 프로젝트 배경 및 목적

취업 준비 과정에서는 이력서, 프로젝트 결과물, 지원 회사 정보와 면접 준비 자료가 서로 다른 곳에 흩어지기 쉽습니다. 이력서에 적은 경험을 어떤 자료로 설명할지, 지원 직무와 어떻게 연결할지 판단하는 데에도 어려움이 있습니다.

My ATS는 이러한 자료를 한곳에서 관리하고, 실제 문서에 기재된 내용과 확인 가능한 근거를 바탕으로 커리어를 검토하도록 돕습니다.

- **경험을 구체화** — 이력서 원문에서 역할과 수행 과정, 결과 설명을 살펴보고 보완 방향을 제안합니다.
- **근거를 확인** — 프로젝트 자료의 페이지·슬라이드·코드 줄 등 출처 위치를 연결합니다.
- **준비를 실행** — 직무 역량 검토와 면접 질문을 개인별 준비 계획으로 이어갑니다.

사용자는 분석을 그대로 받아들이는 대신 원문과 출처를 열어 확인하고, 목표 직무와 인정할 경력을 직접 수정할 수 있습니다.

## 주요 기능

| 기능 | 제공 내용 |
|---|---|
| **이력서 심층 분석과 개선 피드백** | 직무·경력 표현과 기간을 읽어 핵심 경험을 정리합니다. 역할·업무 결과·표현의 구체성 등을 검토하고, 실제 인용문과 확인 사항·개선 방법을 연결합니다. 선택한 프로젝트 자료와 문서 내용을 비교하는 상세 피드백도 제공합니다. |
| **프로젝트 증빙 자료 관리** | 프로젝트별 PDF·PPTX·Markdown·텍스트·Python·Jupyter Notebook 자료를 관리하고 텍스트를 추출합니다. 페이지·슬라이드·줄·셀 위치와 처리 상태를 확인할 수 있으며, 사용자별 접근을 제어합니다. |
| **공식 통계 기반 연봉 분석** | 직무 후보와 경력 구간에 맞는 공식 통계 참고값을 비교합니다. 직업 대분류를 선택하면 해당 CSV 행으로 계산하고, 조사연도·출처·계산식을 확인할 수 있습니다. **개인의 확정 연봉을 의미하지 않습니다.** |
| **NCS 기반 직무 역량 분석** | 실제 NCS 능력단위와 이력서의 업무 표현을 연결합니다. 수행을 설명한 내용과 관련 경험만 기재된 경우를 구별하고, 추가로 정리하면 좋은 사례와 자료를 안내합니다. |
| **맞춤형 면접 질문** | 이력서의 확인 사항에서 질문과 답변 준비 방향을 제안합니다. 프로젝트 검증 면접에서는 이전 답변과 증빙 자료를 반영한 꼬리 질문을 제공하며 질문 수와 깊이를 제한합니다. |
| **개인별 8주 커리어 준비 로드맵** | 목표 직무·사용자 상태·관련 경력·주당 가능 시간·목표 유형에 맞춰 과제와 결과물, 완료 기준을 제안합니다. 진단 항목과 과제를 연결하고 완료 상태·시간 수정·이전 계획 조회를 지원합니다. |

### 커리어 리포트 사용 흐름

이력서 등록 → 전체 리포트 보기 → 직무·경력 확인 → 근거 검토 → 면접 및 8주 계획

독립 리포트는 **종합 분석 · 연봉 분석 · 직무 역량 · 면접 준비 · 8주 계획** 탭으로 구성됩니다. 연봉 직업 대분류를 확정하기 전에도 로드맵의 필수 입력을 확인해 계획을 생성할 수 있습니다.

## 실제 시스템 화면

현재 공개용 폴더에는 개인정보 검토를 마친 실제 시스템 화면 이미지가 포함되어 있지 않습니다. 아래 위치는 향후 **가상 이력서와 합성 프로젝트 자료로 촬영한 화면**을 추가하기 위한 안내입니다.

| 화면 | 확인할 내용 | 이미지 추가 예정 경로 |
|---|---|---|
| 종합 분석 | 커리어 요약·강점·개선 항목과 원문 근거 | docs/images/career-report.png |
| 연봉 분석 | 직업군 후보·경력별 비교·산정 기준 | docs/images/salary-analysis.png |
| 프로젝트 자료 | 파일 목록·추출 상태·출처 위치 | docs/images/project-evidence.png |
| 직무 역량 | 관련 경험·확인 사항·역량별 근거 | docs/images/job-competencies.png |
| 면접 준비 | 질문·답변·꼬리 질문·자료 확인 | docs/images/interview.png |
| 8주 계획 | 개인화 입력·주차별 과제·완료 기록 | docs/images/career-roadmap.png |

이미지를 추가할 때는 이름·연락처·회사 내부 자료·인증정보가 없는지 확인합니다. 실제 사용자 이력서와 분석 화면은 포함하지 않습니다.

## 기술 스택

| 영역 | 사용 기술 | 역할 |
|---|---|---|
| 웹 화면 | React, TypeScript, Vite | 이력서·자료 관리와 커리어 리포트 화면 |
| 화면 구성 | Tailwind CSS, Radix UI | 공통 스타일·탭·다이얼로그 등 인터페이스 |
| 라우팅·서버 상태 | Wouter, TanStack Query | 화면 이동과 API 조회·저장 상태 관리 |
| API 서버 | Node.js, Express, TypeScript | 인증·파일 처리·분석 요청·사용자별 접근 제어 |
| 데이터베이스 | PostgreSQL 16, Drizzle ORM | 사용자·이력서·분석·프로젝트 근거·계획 저장 |
| AI 연결·검증 | OpenAI SDK, Hasa, Zod | 모델 요청, 구조화된 응답과 출처 검증 |
| 파일 처리 | pdf-parse, pdf2json, Mammoth, yauzl, Cheerio | PDF·문서·압축 문서의 텍스트 처리 |
| 실행·검증 | pnpm, Docker Compose, Vitest, Testing Library | 워크스페이스·로컬 DB·자동 테스트 |
| 통계 자료 준비 | Python 3 | 공식 CSV 정제와 원본 참조 검사 |

기본 Hasa 모델은 kanana-2-30b-a3b입니다. AI를 사용하는 분석과 문서·통계에 기반한 계산을 함께 구성하며, 연봉 금액은 공식 CSV에서 계산합니다.

## 시스템 아키텍처

~~~mermaid
flowchart TD
    U["사용자"] --> W["웹 화면<br/>React · Vite"]
    W --> P["개발 서버 API 프록시"]
    P --> A["API 서버<br/>Express · 인증 · 접근 제어"]
    A <--> D[("PostgreSQL<br/>이력서 · 분석 · 계획 · 근거")]
    A <--> F["로컬 파일 저장소<br/>프로젝트 증빙 원본"]
    A --> X["파일별 텍스트 추출<br/>페이지 · 슬라이드 · 줄 · 셀"]
    X --> D
    C["공식 임금 · NCS CSV"] --> N["Python 정제"]
    N --> J["정제 JSON<br/>코드 · 행 · 해시"]
    J --> A
    A --> V["후보 검색 · 요청 구성"]
    V --> H["Hasa API"]
    H --> G["응답 형식 · 원문 · 출처 검증"]
    G --> D
    D --> A
    A --> W
~~~

이력서·프로젝트 자료는 인증된 API를 통해 조회합니다. 추출 텍스트와 위치 정보를 저장하고, 분석에서는 관련 근거를 검색해 사용합니다. 외부 AI가 반환한 출처와 인용은 실제 자료에 대조한 뒤 결과에 연결합니다.

프로젝트 증빙 원본은 로컬 파일 저장소에 보관하고, PostgreSQL에는 파일 정보·텍스트 구간·분석 결과를 저장합니다. 공식 CSV 정제본은 코드와 원본 행, 해시를 유지해 계산 근거를 확인할 수 있게 합니다.

### 프로젝트 구조

~~~text
artifacts/
  api-server/       API 서버와 분석·자료 처리
  job-doc-check/    웹 화면과 커리어 리포트
lib/
  db/               DB 스키마와 마이그레이션
  api-zod/          API 검증 스키마
  api-client-react/ 웹 API 클라이언트
scripts/            로컬 실행·자료 정제·검증
~~~

## 설치 및 실행 방법

### 1. 실행 환경 준비

Windows PowerShell을 기준으로 안내합니다.

| 도구 | 기준 |
|---|---|
| Node.js | 26 계열 |
| pnpm | 10.26.1 |
| Docker Desktop | PostgreSQL 로컬 실행용 |
| Python | 공식 통계 자료 정제용 Python 3 |

공개용 프로젝트 루트에서 의존성을 설치하고 환경변수 예시를 복사합니다.

~~~powershell
pnpm.cmd install --frozen-lockfile
Copy-Item .env.example .env.local
~~~

기존 .env.local이 있으면 복사 단계를 생략합니다.

### 2. 환경변수 설정

[환경변수 예시](.env.example)를 참고해 .env.local을 작성합니다. 실제 비밀번호와 키는 각 개발자의 로컬 파일에만 보관합니다.

| 변수 | 설정 내용 |
|---|---|
| POSTGRES_DB / POSTGRES_USER | 로컬 DB 이름과 사용자 |
| POSTGRES_PASSWORD | 개발자별 DB 비밀번호 |
| DATABASE_URL | 동일한 DB 계정과 비밀번호를 사용한 연결 주소 |
| DB_PORT | 이 프로젝트의 기본 호스트 DB 포트 55432 |
| SESSION_SECRET | 개발자별 무작위 세션 비밀값 |
| API_PORT / WEB_PORT | 기본 API 8080, 웹 5173 |
| API_PROXY_TARGET | 기본 http://localhost:8080 |
| AI_INTEGRATIONS_OPENAI_API_KEY | 선택 사항인 서버 전용 AI 키 |
| AI_INTEGRATIONS_OPENAI_BASE_URL | Hasa 주소 https://open.hasa.re.kr/v1 |
| SALARY_HASA_ENABLED | 커리어 AI 검토 활성화 여부, 기본 0 |

POSTGRES_PASSWORD와 SESSION_SECRET의 예시 문구를 교체하고 DATABASE_URL의 비밀번호도 맞춥니다. 연결 주소에 들어가는 비밀번호의 URL 특수문자는 인코딩합니다.

### 3. 로컬 DB와 앱 실행

새 빈 DB의 최초 실행 순서입니다.

~~~powershell
pnpm.cmd db:up
pnpm.cmd db:push
pnpm.cmd dev
~~~

이 프로젝트의 DB는 myats-public-db 컨테이너와 myats_public_pgdata 볼륨을 사용합니다. 호스트 55432 포트를 컨테이너 내부 5432 포트에 연결합니다. db:push는 초기 스키마 준비용이며, 기존 데이터가 있는 DB에서는 스키마 변경 제안을 먼저 검토합니다. API 시작 시 추가형 마이그레이션을 적용합니다. Docker 볼륨 삭제 명령은 사용하지 않습니다.

- 웹 화면 — http://localhost:5173
- API 서버 — http://localhost:8080
- 프로젝트 증빙 원본 저장소 — .local/project-evidence

기존 앱과 함께 실행한다면 API_PORT, WEB_PORT와 API_PROXY_TARGET을 각각 맞춰 변경합니다. 업로드 저장소는 DB와 함께 백업하며 Git에서 제외합니다.

### 4. Hasa 연결

.env.local의 서버 전용 항목에 본인의 개발키를 입력합니다.

~~~dotenv
AI_INTEGRATIONS_OPENAI_API_KEY=
AI_INTEGRATIONS_OPENAI_BASE_URL=https://open.hasa.re.kr/v1
SALARY_HASA_ENABLED=0
~~~

커리어 AI 검토를 활성화하려면 SALARY_HASA_ENABLED=1로 변경하고 API를 재시작합니다. 키를 브라우저용 VITE_ 변수에 넣지 않습니다.

관리자 DB의 ai_api_key, ai_base_url, ai_model 값이 설정되어 있으면 환경변수보다 우선합니다. 연결 대상과 모델은 관리자 화면에서도 확인합니다. API 키 없이 자료 저장과 규칙 기반 리포트를 사용할 수 있으며, 실모델 생성에는 유효한 키가 필요합니다. 실제 API 호출 전 계정별 모델 접근·이용 한도와 자료 전송 동의 범위를 확인합니다. [Hasa 공식 API 안내](https://open.hasa.re.kr/docs/api)

### 5. 공식 통계 자료 준비

원본 CSV와 정제 JSON은 저장소에 포함되어 있지 않습니다. 자료를 준비하지 않으면 임금·NCS 결과에 자료 부족 상태가 표시됩니다.

| 자료 | 준비 위치와 다운로드 조건 |
|---|---|
| 임금 CSV | data/raw/salary에 총 6개. 직종·성별 표와 직종·경력년수·성별 표를 각각 2008·2019·2025년으로 준비 |
| NCS CSV | data/raw/ncs에 NCS 능력단위별 훈련 정보 CSV 한 개 |

임금 표는 통계부호 포함, 전체 성별·직종과 전체 경력 구간, UTF-8 BOM·2단 헤더 형식을 사용합니다. 정제기는 2025년 KSCO7 임금 45셀을 검증하고, 과거 연도와 분류를 구별합니다. NCS CSV도 UTF-8 BOM 형식으로 준비합니다.

~~~powershell
python scripts/prepare-salary-ncs.py salary
python scripts/prepare-salary-ncs.py ncs
python scripts/verify-career-sources.py
~~~

제공처의 자료 스냅샷이나 다운로드 형식이 달라지면 정제기 검증 결과를 확인합니다. 원본 코드·행·해시·산식은 정제본에 유지합니다.

### 6. 타입 검사·빌드·테스트

~~~powershell
pnpm.cmd run typecheck
pnpm.cmd --filter @workspace/api-server run build
pnpm.cmd build:frontend
pnpm.cmd --filter @workspace/job-doc-check run test
~~~

공식 자료와 실제 DB 없이 실행할 수 있는 주요 백엔드 단위 검사입니다.

~~~powershell
pnpm.cmd --filter @workspace/api-server exec vitest run salary-statistics ncs-competencies career-roadmap evidence-feedback-core project-interview-core evidence-extraction
~~~

백엔드 전체 테스트 중 PostgreSQL 통합 검사는 전용 테스트 DB가 필요합니다. 실제 사용자 DB를 지정하지 않습니다. 공식 자료가 필요한 career-report 테스트와 브라우저 통계 시연에는 먼저 자료를 준비합니다.

합성 프로젝트·피드백·면접 검증은 scripts/verify-*.mjs를 사용하며 별도 테스트 계정을 만듭니다. 개인 PDF 검증 스크립트·실제 자료·회사 시드는 공개용 구성에서 제외되어 있습니다.

## 데이터 출처와 시스템 한계

### 공식 자료와 계산 기준

| 자료 | 사용 목적 | 제공처 |
|---|---|---|
| 고용형태별근로실태조사 임금 통계 | 직업 대분류·경력 구간별 임금 참고값 | [고용노동부 고용노동통계](https://laborstat.moel.go.kr/) |
| NCS 능력단위별 훈련 정보 | 실제 직무 기준과 이력서 경험의 연결 | [한국산업인력공단 제공 자료](https://www.data.go.kr/data/15175394/fileData.do) |

연봉 참고값은 **2025년 공식 통계의 월임금총액을 연간 환산한 값**입니다.

~~~text
연간 환산 참고값(원) = 월임금총액(천원) × 1,000 × 12
~~~

월임금총액에 포함된 특별급여 월환산분을 중복 가산하지 않습니다. 같은 직업 대분류·경력 구간의 집단 평균으로, 개인의 확정 연봉이나 특정 회사의 제안액과 차이가 있을 수 있습니다.

NCS 제공 페이지의 이용조건은 다운로드 시 확인합니다. 임금 CSV별 재배포 조건이 확인되지 않아 원본과 정제본은 직접 준비하도록 구성했습니다.

### 결과를 해석할 때

- 이력서에 적히지 않은 수행 경험은 추가 확인 대상으로 표시합니다. 문서만으로 실제 능력이나 숙련도를 확정할 수 없습니다.
- NCS 훈련 정보와 이력서 표현의 연결은 정리할 경험을 찾는 데 사용합니다. 공식 역량 인증 결과를 제공하지 않습니다.
- 텍스트 추출은 문서 구조와 읽기 순서의 영향을 받습니다. 이미지 중심 자료는 OCR 등 추가 처리가 필요할 수 있습니다.
- AI가 사용하는 근거 검색 범위와 입력 길이는 제한됩니다. 검증된 출처가 있어도 해석과 제안은 사용자가 원문과 함께 검토해야 합니다.
- 주차별 활동 시간은 사용자가 정한 한도 안에서 배정한 계획값입니다.
- AI 성능, 개인 연봉 정확도, 취업 성공률에 대한 검증 수치를 제공하지 않습니다.

### 이용 및 공개 권한

전체 소스의 공개 재배포 허락과 적용 라이선스는 권리자 확인이 필요합니다. 자세한 안내는 [공개용 구성 및 이용 검토 문서](docs/PUBLIC_READINESS.md)에 있습니다.
