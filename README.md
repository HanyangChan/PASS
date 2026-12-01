# PASS — Personalized AI Shopping System

Expo / React Native 기반 iOS·Android 선물 추천 앱입니다. 웹에서도 같은 모바일 화면과 서비스를 사용합니다.

[PASS 웹 앱](https://temporary-prompt-sable-s15js3l.vercel.app) · [추천 API 상태](https://pass-recommendation-api.a73342776.workers.dev/health)

[실행 가이드](docs/getting-started.md) · [프로젝트 구조](docs/project-structure.md) · [배포 가이드](docs/deployment.md)

## 아키텍처

PASS 앱은 A(규칙 우선), B(풀 에이전트), C(피드백 에이전트)를 같은 채팅 API에서 선택한다. 아래는 영문 Amazon 상품 30만 개 벤치마크에 사용한 구현이다. 최신 조회·후보 표시·재검색 경로의 소스는 벤치마크 브랜치에 있다. [실험 코드와 결과](https://github.com/HanyangChan/PASS/blob/edaf87345b270bde95ae056b82e81ad1e1e74918/README.md#실험-방법) · [운영 구조와 배포 설정](docs/architecture.md)

세 모드는 같은 상품 카탈로그와 PASS 추천 엔진으로 재고·예산·배송·제외 조건을 적용한다. 가상 예산 비교는 별도의 조건으로 계산하며, 현재 세션의 예산은 사용자가 변경을 요청할 때 갱신한다.

### A · 규칙 우선 Router

서버가 요청을 분류하고 다음 동작을 결정한다. 단순한 ASIN·상품명·모델명 조회는 카탈로그 인덱스에서 처리한다. 명확한 추천 조건은 규칙으로 적용하고, 해석이 필요한 문장에만 실험 설정의 LLM을 한 번 호출해 조건 후보를 만든다. 정확 상품을 하나로 좁히기 어려우면 색상이나 모델명을 묻는다.

```mermaid
flowchart TB
  request(["PASS 앱 또는 웹"])
  gate["채팅 API · 인증과 입력 검증"]
  route{"규칙 우선 Router"}
  index["ASIN·상품명·모델명 인덱스 조회"]
  rules["명확한 조건 파싱"]
  interpret["LLM 1회 · 조건 후보 추출"]
  check["조건과 조회 결과 검증"]
  engine["공통 PASS 엔진 · 필터링과 정렬"]
  answer(["추천 카드 또는 확인 질문"])

  request --> gate --> route
  route -->|단순한 정확 상품 조회| index --> check
  route -->|규칙으로 해석 가능| rules --> check
  route -->|추가 해석 필요| interpret --> check
  check -->|상품과 조건 확인| engine --> answer
  check -->|입력 또는 옵션 확인 필요| answer
```

[A 실험 구현](https://github.com/HanyangChan/PASS/blob/627a8cfa11fc0b90e8f06c424d015bc1af679de9/api/router-agent.mjs)

### B · 풀 에이전트

단순한 정확 상품 요청은 인덱스로 처리한다. 일반 대화에서는 모델이 현재 조건과 최근 대화를 바탕으로 조건 변경, 상품 조회, 설명, 가상 예산 비교 또는 확인 질문을 선택한다. 서버는 허용된 도구와 인자를 검증하고, 필요할 때만 도구 결과를 모델에 돌려보낸다. 상품을 하나로 특정할 수 없으면 조건을 충족하는 확인 후보를 최대 3개 표시한다.

```mermaid
flowchart TB
  request(["PASS 앱 또는 웹"])
  gate["채팅 API · 인증과 입력 검증"]
  route{"단순한 정확 상품 조회인가?"}
  index["공통 상품 인덱스 조회"]
  actor["LLM · 다음 행동 선택"]
  tools["서버 · 행동과 도구 인자 검증"]
  engine["공통 PASS 엔진 · 조건 적용과 결과 생성"]
  answer(["추천 카드 · 확인 질문과 후보 · 비교 또는 설명"])

  request --> gate --> route
  route -->|예| index --> engine
  route -->|일반 대화| actor --> tools --> engine
  engine -->|추가 행동 필요 · 호출 한도 내| actor
  engine -->|결과 준비| answer
  actor -->|질문 또는 대화 응답| answer
```

[B 실험 구현](https://github.com/HanyangChan/PASS/blob/627a8cfa11fc0b90e8f06c424d015bc1af679de9/baseline/agents/full-chat/index.mjs)

### C · 피드백 에이전트

C는 B와 같은 상품 인덱스와 추천 엔진을 사용한다. 수령인 변경이나 제외 조건 수정처럼 검토가 필요한 행동은 검토자가 확인하고, 수정 근거를 행동 선택 모델에 전달한다. 행동당 검토는 최대 2회다. 실행 한도 안에서 요청을 어떻게 적용했는지 검토하고, 카드가 있으면 카탈로그 근거도 확인한다.

복구 근거가 있는 빈 일반 추천은 예산·납기·제외 조건을 유지한 채 한 번 다시 검색한다. 고난도 실험에서 정확 상품도 첫 조회에서 못 찾았거나 후보가 여러 개이거나 검토에서 옵션 불일치가 확인되면 단서를 바탕으로 최대 한 번 재검색한다. 상품을 하나로 구분하기 어려우면 확인 질문과 후보를 표시한다.

```mermaid
flowchart TB
  request(["PASS 앱 또는 웹"])
  gate["채팅 API · 인증과 입력 검증"]
  route{"단순한 정확 상품 조회인가?"}
  index["공통 상품 인덱스 조회"]
  actor["LLM · 다음 행동 선택"]
  check{"행동 검토가 필요한가?"}
  reviewer["검토 LLM · 행동당 최대 2회"]
  engine["공통 PASS 엔진 · 조건 적용과 결과 생성"]
  audit["요청 반영과 상품 근거 점검"]
  retry{"첫 결과에서 재검색 근거가 확인됐는가?"}
  search["제약을 유지하며 1회 재검색"]
  repair["요청한 옵션으로 1회 재검색"]
  answer(["추천 카드 · 확인 질문과 후보 · 비교 또는 설명"])

  request --> gate --> route
  route -->|예| index --> engine
  route -->|일반 대화| actor --> check
  check -->|검토 필요| reviewer
  reviewer -->|수정 근거| actor
  reviewer -->|검토 통과| engine
  check -->|서버에서 검증 가능| engine
  engine -->|첫 검색 결과| retry
  retry -->|예 · 실행 한도 내| search --> audit
  retry -->|아니요| audit
  audit -->|옵션 불일치 · 재검색 미실행| repair --> answer
  audit -->|결과 준비 또는 추가 확인 필요| answer
```

[C 행동 검토](https://github.com/HanyangChan/PASS/blob/627a8cfa11fc0b90e8f06c424d015bc1af679de9/baseline/agents/full-chat-feedback/index.mjs) · [결과 검토와 재검색](https://github.com/HanyangChan/PASS/blob/627a8cfa11fc0b90e8f06c424d015bc1af679de9/api/full-chat-agent.mjs)

### 비교 기준

| 구분 | A · 규칙 우선 | B · 풀 에이전트 | C · 피드백 에이전트 |
|---|---|---|---|
| 다음 행동 결정 | 서버 규칙 | 모델이 제안하고 서버가 검증 | 모델이 제안하고 필요한 행동을 추가 검토 |
| 단순 정확 상품 조회 | 카탈로그 인덱스 | 카탈로그 인덱스 | 카탈로그 인덱스와 조건부 재검색 |
| 상품이 여러 개 일치할 때 | 확인 질문 | 확인 질문과 후보 최대 3개 | 근거가 있으면 재검색 후 확인 질문과 후보 최대 3개 |
| 일반 추천의 빈 결과 | 조건 조정 안내 | 조건 조정 안내 | 복구 근거가 있으면 1회 재검색 |

## 수령인별 기억과 구매 이력

### 카드의 상황별 상품 평가

추천 카드의 기존 **👍/👎** 버튼은 이 상황에 상품이 맞는지 평가합니다. 이 상품 평가만 같은 대화·같은 조건에서 비슷하게 맞는 후보의 순서를 조정합니다. 현재 명시한 품목·선호와 상황 적합도가 과거 평가보다 우선하며 카테고리 전체를 가산하지 않습니다. 수령인·기념일·선호·예산·제외 등 조건이 달라지거나 새 대화를 시작하면 이전 상황의 평가는 적용하지 않습니다.

평가 당시 조건과 출처별 상품 키를 저장합니다. 같은 상품의 같은 평가를 다시 누르면 취소되며, 마이페이지의 **지난 피드백 반영** 스위치로 적용을 끌 수 있습니다. 설정은 기기에 계정별로 저장하며, 채팅 하단에는 별도 스위치를 표시하지 않습니다. 기존 형식의 설명 평가는 보존하지만 상품 선호로 변환하지 않습니다. 현재 수령인 고유 ID가 없으므로 이름이 같다는 이유로 다른 대화의 인물을 연결하지 않습니다. 계정의 현재 대화를 복원하면 그 대화의 평가도 복원합니다.

재현·검증: `node --experimental-strip-types scripts/verify-context-feedback.mjs`. 운영 계정 대신 고정 카탈로그·가짜 인증을 사용합니다. [수정 및 검증 계획](docs/superpowers/plans/2026-11-16-context-feedback-validation.md).

### 새 문장과 상품 적합성 후속 평가

앱은 현재 명시한 상품군·종류에 맞는 후보만 보여주며, 3개를 채우려고 다른 종류를 끼워 넣지 않습니다. 꽃다발·필기구·차와 커피를 구분하고, 후보가 부족하면 적은 수를 보여주거나 없다고 안내합니다. 이런 경우의 버튼은 예산·상품 종류를 직접 입력하도록 돕고 기존 제외 조건은 자동 해제하지 않습니다.

배송료·택배비, 명시적인 이전 예산 정정, 이전/현재 수령인 전환 등의 표현을 보완했습니다. 개발에 없던 문장은 입력과 기대값을 먼저 고정해 평가하고, 실제 상품은 별도 LLM 기준으로 검토했습니다. 평가자는 현재 코딩 어시스턴트와 같으며 독립 외부 모델이나 사람 평가를 뜻하지 않습니다. 상세 결과는 [후속 평가 보고서](docs/verification/unseen-and-llm-gift-review-2026-11-16.md)를 참고하세요.

기존 수령인 기억과 구매 이력은 기기 내 계정별 기록으로 보존하며 분석에서만 별도로 조회합니다. AI 추천 화면에서는 이력 관리와 저장 기능을 숨겼으며 추천에는 현재 대화의 조건을 사용합니다. [보존 범위와 분석 경로](docs/personalization.md)를 참고하세요.

## 에이전트 공통 베이스라인

다섯 아키텍처가 공유하는 실행 가능한 추천 코어는 [`baseline/`](baseline/README.md)에 있다. 조건·세션·버전 검증, 질문, 고정 PASS 엔진, 원본 상태를 바꾸지 않는 예산 비교, 결과 제약 검증과 템플릿 응답을 제공한다. 앱의 A·B·C 모드는 이 공통 코어를 확장해 채팅 API에 연결한다.

```sh
npm --prefix baseline test
npm --prefix baseline run demo
```

[다섯 설계의 공통 범위와 확장 경계](baseline/docs/common-scope.md) · [현재 프로토타입 PRD](PRD.md)

이전 버전·연구 자료·과거 평가 산출물은 정리했다. 음성인식, 카메라·앨범·파일 선택, 로그인과 개인화 구현은 유지한다. 첨부 기능은 파일명 표시까지이며 실제 서버 업로드·내용 분석은 아직 제공하지 않는다.

## 플랫폼 LLM 시험

A안 Router는 OpenAI 호환 플랫폼의 `deepseek-v4-flash`를 지원한다. 서버 `api/.dev.vars`에 플랫폼 키를 설정하고 `npm run smoke:llm`으로 실제 연결을 시험한다. 명확한 조건은 규칙으로 처리하고 모호한 발화에만 모델을 호출한다. [설정 및 실제 시험 결과](docs/llm-platform.md).

LLM 연결부만 공통으로 사용할 때는 [`baseline/llm/`](baseline/llm/README.md)를 가져오면 됩니다. 공통 main에는 이 독립 모듈만 추가했으며 Router·조건 추출 프롬프트는 각 에이전트에서 구성합니다.

A안의 Supervisor·전문 서브 에이전트·종합 판단 초기 구현을 추가했습니다. `A_ROUTER_LLM_MODE=subagents`로 시험하고, 설정을 생략하면 기존 `single`을 유지합니다. [실행·진단 안내](baseline/agents/a-router/README.md).

## PR 로컬 검토

Node 22.13 이상에서 저장소 루트의 `npm run setup` → `npm run setup:local` → `npm run dev:api` 순으로 실행합니다. 웹은 다른 터미널에서 `npm --prefix mobile run web -- --port 8766`으로 시작합니다. A 규칙 모드가 기본이며 서버 채팅은 Supabase 로그인이 필요합니다. B·C에는 서버 LLM 키가 필요합니다. 기존 환경 파일은 덮어쓰지 않습니다. [설정·포트·CORS·상태 확인 안내](api/README.md#로컬-시험)를 참고하세요.

## 상품 카탈로그 선택 (`CATALOG_SOURCE`)

앱의 A·B·C는 API가 한 번 불러온 같은 상품 목록을 쓴다. 이 목록은 `CATALOG_SOURCE`로 고른다. 기본값은 `amazon`이라 설정하지 않으면 지금과 같다.

| 값 | 상품 |
|---|---|
| `amazon`(기본) | Supabase의 아마존(Kaggle) 카탈로그 |
| `web` | 네이버 쇼핑에서 모은 한국 선물 카탈로그 `supabase/seed/products-kr.json`(명절·생일·수험·꽃, 590개) |
| `both` | 둘을 합친 목록(같은 상품만 중복 제거) |

웹 데모·실험에서 `web`을 켜는 방법은 둘 중 하나다.

- `api/.dev.vars`에 `CATALOG_SOURCE=web` 한 줄을 넣고 `npm run dev:api`
- 한 번만: `CATALOG_SOURCE=web npm run dev:api`

배포한 Worker에서는 `npx wrangler deploy --var CATALOG_SOURCE:web`(api 폴더)로 켠다.

앱의 선물 랭킹 화면과 게스트 채팅도 같은 카탈로그를 쓴다. 앱은 시작할 때 채팅 서버(`EXPO_PUBLIC_CHAT_API_URL`)의 `/health`에서 `catalog` 값을 읽어 따라가므로 서버 쪽 설정 하나만 바꾸면 된다. 서버에 닿지 않으면 `mobile/.env.local`의 `EXPO_PUBLIC_CATALOG_SOURCE`(기본 `amazon`)를 쓴다. `/health`의 `catalog` 값이 `naver-web-v1`이면 웹 카탈로그가 켜진 것이다. 웹 카탈로그 카드는 실제 상품 사진을 보여준다. 사진은 팀 공유용으로 `supabase/seed/images-kr/`에 커밋되어 있어 pull만 하면 뜨고, 채팅 서버가 `/catalog-images/<파일>`로 내려준다(로컬 API와 배포 Worker static assets 모두, 논문 캡처에는 사용하지 않음). 사진을 다시 준비할 때는 `node scripts/catalog/web/images.mjs`. 배송비는 네이버 목록의 기본 배송비이고, 도착일·재고·포장은 아마존 카탈로그와 같은 규칙으로 만든 데모 값이다. 품목 필터(`ITEM_FILTER=on`, 기본 `off`)를 켜면, 사용자가 말한 품목(예: "카네이션", "한우")의 상품이 3개 이상일 때 그 상품만 남긴 목록으로 A·B·C가 추천한다. 점수 계산과 LLM 호출은 그대로다.
- 대화 중 품목이 바뀌면 가장 최근에 말한 품목을 따른다. "카네이션 말고 장미"처럼 말고·빼고·제외가 붙은 품목은 쓰지 않는다.
- 한 글자 품목(배·김·꿀·떡·쌀)은 띄어 쓴 단어로만 인정한다. 그래서 배송·김치·떡볶이는 품목으로 읽지 않는다.
- 현재 품목은 응답의 `session.item_filter`에, 적용 결과는 `itemFilter`에 담긴다. 켜는 방법은 `CATALOG_SOURCE`와 같다(`api/.dev.vars` 또는 `ITEM_FILTER=on npm run dev:api`).

카탈로그 비교 결과는 [docs/catalog-kr/comparison.md](docs/catalog-kr/comparison.md), 수집 보고서는 [docs/catalog-kr/report.md](docs/catalog-kr/report.md)에 있다.
