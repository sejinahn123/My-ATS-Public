# My ATS Public source preparation

현재 소스에서 실행에 필요한 API, 웹 앱, 공통 라이브러리와 합성 테스트만 선별한 사본이다. 기존 Git 이력과 실제 사용자 데이터는 포함하지 않는다.

**공개 보류.** 원저작자의 전체 소스 공개 허락과 라이선스 증빙이 확인되지 않았다. package.json의 MIT 표기만으로 권한을 확정할 수 없다. 권리자에게 공개 재배포 허락과 적용 라이선스를 확인한 후 공개한다. 원본 로고는 제외하고 텍스트 표식으로 바꿨다.

## 개발 환경과 최초 실행

Node.js 26 계열, pnpm 10.26.1, Docker Desktop과 Python 3를 준비한다. 아래 명령은 이 폴더에서 PowerShell로 실행한다.

    pnpm.cmd install --frozen-lockfile
    Copy-Item .env.example .env.local

예시의 POSTGRES_PASSWORD와 SESSION_SECRET을 개발자별 무작위 값으로 바꾸고 DATABASE_URL의 비밀번호를 맞춘다. URL 특수문자는 인코딩한다. 기존 .env.local이 있으면 복사 단계를 생략한다.

    pnpm.cmd db:up
    pnpm.cmd db:push
    pnpm.cmd dev

이 사본은 별도 myats-public-db 컨테이너와 myats_public_pgdata 볼륨, 호스트 55432 포트를 사용한다. 기존 개발 DB와 공유하지 않는다. db:push는 새 빈 DB의 최초 스키마 준비용이다. 기존 데이터가 있는 DB의 변경 제안은 먼저 검토한다. Docker 볼륨 삭제 명령을 사용하지 않는다.

웹은 localhost:5173, API는 localhost:8080이다. API_PROXY_TARGET=http://localhost:8080으로 요청을 연결한다. 기존 개발 앱과 동시 실행한다면 API_PORT, WEB_PORT와 프록시 대상의 포트도 다르게 설정한다. 업로드는 .local/project-evidence에 보관한다.

## Hasa

.env.local의 AI_INTEGRATIONS_OPENAI_API_KEY에 본인의 개발키를 넣고 AI_INTEGRATIONS_OPENAI_BASE_URL=https://open.hasa.re.kr/v1로 설정한다. 기본 모델은 kanana-2-30b-a3b다. 커리어 AI 검토를 활성화하려면 SALARY_HASA_ENABLED=1로 바꾸고 API를 재시작한다.

키는 서버에서만 읽으며 VITE_ 변수에 넣지 않는다. 관리자 DB의 ai_api_key, ai_base_url, ai_model이 있으면 환경변수보다 우선하므로 관리자 화면에서 확인한다. API 키 없이 자료 저장과 규칙 기반 리포트를 사용할 수 있다. 실제 AI 호출은 계정별 이용조건과 사용자 자료 전송 동의 범위를 확인한다.

공식 문서 https://open.hasa.re.kr/docs/api

## 임금과 NCS 자료

CSV와 정제 JSON은 포함하지 않았다. 데이터가 없으면 임금·NCS에 자료 부족 상태가 표시된다.

공식 NCS 훈련 정보는 https://www.data.go.kr/data/15175394/fileData.do 에서 내려받는다. 제공 페이지는 무료·이용허락범위 제한 없음으로 표시되지만 이번 사본은 원본과 정제본을 모두 제외했다. data/raw/ncs에 UTF-8 BOM CSV 한 개를 둔다.

임금 자료는 고용노동부 고용형태별근로실태조사에서 직종·성별 표와 직종·경력년수·성별 표를 각각 2008·2019·2025년으로 내려받는다. 통계부호 포함·전체 성별·직종과 전체 경력 구간, UTF-8 BOM·2단 헤더를 사용해 data/raw/salary에 총 6개 CSV를 둔다. 임금 CSV별 재배포 조건이 확인되지 않아 직접 다운로드하도록 한다. 공식 제공처 https://laborstat.moel.go.kr/

    python scripts/prepare-salary-ncs.py salary
    python scripts/prepare-salary-ncs.py ncs
    python scripts/verify-career-sources.py

기존 정제기는 2025 KSCO7 임금 45셀과 버전 포함 NCS 단위를 검증한다. 제공처의 스냅샷과 형식이 달라지면 정제기 검증 결과를 확인한다. 원본 코드·행·해시·산식을 유지한다.

## 검사

    pnpm.cmd run typecheck
    pnpm.cmd --filter @workspace/api-server run build
    pnpm.cmd build:frontend
    pnpm.cmd --filter @workspace/job-doc-check run test

백엔드 전체 테스트 중 PostgreSQL 통합 테스트는 전용 테스트 DB를 요구한다. 실제 사용자 DB를 지정하지 않는다. 통계 데이터 없이 실행하는 핵심 단위 검사는 다음과 같다.

    pnpm.cmd --filter @workspace/api-server exec vitest run salary-statistics ncs-competencies career-roadmap evidence-feedback-core project-interview-core evidence-extraction

공식 자료가 필요한 career-report 테스트와 브라우저 통계 시연에는 자료를 먼저 준비한다. 개인 PDF 검증 스크립트·실제 자료·회사 시드는 제외했다. 합성 프로젝트·피드백·면접 검증은 scripts/verify-*.mjs를 사용하며 별도 테스트 계정을 만든다.

## 공유 범위

docs/COPY_MANIFEST.json에 복사한 원본 파일의 해시를 기록했다. 로컬 실행 결과와 제외 자료는 Git에서 무시한다. .git 폴더는 생성하지 않았으며 GitHub 저장소도 생성하지 않았다. 공개 전에 docs/PUBLIC_READINESS.md의 검사 결과와 남은 공개 권한 확인을 읽는다.
