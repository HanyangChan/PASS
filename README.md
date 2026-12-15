# PASS — Personalized AI Shopping System

PASS는 받는 사람, 선물하는 날, 예산, 취향을 대화로 입력하면 조건에 맞는 상품을 골라주는 선물 추천 앱입니다. 웹·iOS·Android 화면은 Expo와 React Native로 구성합니다.

[VibeHub에서 PASS 열기](https://pass-new.ai.hy.miwork.ai) · [로컬 실행 가이드](docs/getting-started.md) · [프로젝트 구조](docs/project-structure.md)

## 앱 사용 흐름

- **AI 추천**에서 텍스트나 음성으로 받는 분과 예산을 입력하거나 선물 조건을 고릅니다. 한 문장에 여러 조건을 담을 수 있고, 나중에 취향이나 제외 항목을 추가하면 조건 요약과 추천 결과가 함께 갱신됩니다.
- **선물 랭킹**에서 받는 분·상황·상품군·가격으로 필터링하고 인기순이나 가격순을 선택합니다. 상품 상세를 열면 **최근 본 선물**에 기록되며, 마이페이지에서 선택해 삭제할 수 있습니다.
- **캘린더**에 매년 반복되는 일정을 추가하고 일정 카드에서 선물 추천을 시작할 수 있습니다. 크리스마스는 매년 12월 25일에 기본 일정으로 표시됩니다.
- **마이페이지**에서 찜한 선물, 선물 기록, 지난 대화와 AI가 기억한 정보를 확인합니다. 추천 카드의 하트로 찜을 저장하고, 지난 대화는 다시 열어 이어갈 수 있습니다.

## 추천 아키텍처

앱의 **빠르게**는 Full Agent(`full-chat`), **꼼꼼하게**는 Feedback Agent(`full-chat-feedback-2`)를 사용합니다. 선물 조건 화면에서 선택한 값과 해석이 명확한 요청은 서버가 바로 적용합니다. 대화 해석이 필요하면 선택한 에이전트에 최신 발화, 최근 대화, 현재 조건과 직전 확인 질문을 전달합니다.

### Full Agent · 빠르게

Full Agent는 대화 맥락을 읽고 조건 변경, 상품 검색, 추천 이유 설명, 가상 예산 비교 중 필요한 행동을 고릅니다. 서버는 제안된 행동과 인자를 확인하고 공통 엔진에서 도구를 실행합니다. 에이전트는 도구 결과를 받은 뒤 답변을 확정하거나 추가 행동을 고릅니다. 필수 조건이 비어 있으면 해당 조건을 묻습니다.

```mermaid
flowchart LR
  Request["최신 발화<br/>현재 조건 · 최근 대화"] --> Decide["Full Agent<br/>다음 행동 선택"]
  Decide -->|조건 변경 · 검색 · 설명 · 비교| Validate["서버 · 행동과 인자 검증"]
  Validate --> Engine["공통 PASS 엔진<br/>조건 적용과 도구 실행"]
  Engine -->|추가 행동이 필요할 때| Decide
  Decide -->|확인 질문 · 답변 확정| Reply["사용자 응답"]
  Engine -->|필수 조건이 비어 있을 때| Reply

  classDef model fill:#e0ecff,stroke:#326bc0,color:#102a52
  class Decide model
```

[Full Agent 실행 코드](baseline/agents/full-chat/index.mjs) · [서버 도구와 조건 변경 규칙](baseline/agents/full-chat/capabilities.mjs)

### Feedback Agent · 꼼꼼하게

Feedback Agent는 Full Agent와 같은 도구를 사용합니다. 검토가 필요한 행동이 제안되면 검토 모델이 원래 발화, 현재 조건과 이번 요청의 도구 결과를 대조합니다. 새 조건이 누락됐거나 받는 분이 뒤바뀌었거나 잘못된 도구를 골랐다면 문제 지점과 수정 방향을 돌려줍니다. 서버에서 이미 확인한 행동은 별도 검토 없이 진행할 수 있습니다.

```mermaid
flowchart TD
  Request["최신 발화 · 현재 조건 · 도구 결과"] --> First["1차 제안 · 요청을 바로 해석"]
  First --> Review1{"1차 검토 · 조건 누락과 행동 확인"}
  Review1 -->|수정 필요| Second["2차 제안 · 실패 지점을 진단하고<br/>발화를 조건별로 분리"]
  Review1 -->|통과| Validate["서버 · 행동과 인자 검증"]
  Second --> Review2{"2차 검토 · 원문과 수정안 대조"}
  Review2 -->|수정 필요| Third["3차 제안 · 원문과 도구 근거에서<br/>남은 모호함을 다시 판단"]
  Review2 -->|통과| Validate
  Third -->|구체적인 질문 또는 실행 가능한 행동| Validate
  Third -->|같은 오류 반복 또는 막연한 재질문| Recover["기존 조건 유지 · 재시도 안내"]
  Validate --> Tool["공통 PASS 엔진에서 도구 실행<br/>또는 확인 질문과 답변 반환"]

  classDef model fill:#e0ecff,stroke:#326bc0,color:#102a52
  classDef reviewer fill:#f2e7ff,stroke:#8860ba,color:#35204e
  class First,Second,Third model
  class Review1,Review2 reviewer
```

한 행동에 검토는 최대 두 번, 행동 제안은 최대 세 번입니다. 이 한도는 검토가 필요한 행동에 적용됩니다. 마지막 제안도 서버의 행동·인자 검증을 거칩니다. 도구를 실행한 뒤 응답을 확정하려면 이번 요청에서 받은 도구 결과가 있어야 합니다.

#### Feedback Agent의 오류 대응

| 상황 | 처리 |
| --- | --- |
| 첫 제안에서 받는 분이나 명시한 조건을 놓침 | 검토자가 누락된 조건이나 잘못 해석한 문구를 지적합니다. 두 번째 제안에서 받는 분, 상황, 예산, 배송비, 취향과 제외 항목을 각각 확인하고 유지할 조건과 새로 바꿀 조건을 나눕니다. |
| 두 번째 제안에도 오류가 남음 | 세 번째 제안에서 이전 해석을 그대로 따르지 않고 원문, 기존 조건, 실행한 도구의 결과를 다시 비교합니다. 적용할 수 있는 조건을 확정하고, 중요한 정보가 끝까지 모호하면 해당 항목만 질문합니다. |
| 같은 수령인 혼동이나 조건 누락을 반복함 · 호출 한도에 도달함 | 이번 요청에서 임시로 변경한 조건을 확정하지 않습니다. 이전 조건을 유지하고 다시 보내거나 선물 조건에서 직접 수정할 수 있게 안내합니다. |
| 모델 연결 실패 · 응답 형식 오류 · 시간 초과 | 서버가 요청을 종료하고 이전 조건을 유지합니다. 화면은 오류를 안내하며 직접 입력한 메시지를 복원해 다시 보낼 수 있게 합니다. |
| 조건에 맞는 상품이 없음 | 적용된 조건을 유지하고 후보가 없다고 안내합니다. 사용자가 다음 검색에서 바꿀 조건을 고를 수 있습니다. |

가령 “손주가 이제 대학에 들어가. 장난감은 싫어해”라는 요청은 입학 상황, 성인 연령대, 장난감 제외로 나눠 봅니다. 앞서 정한 예산이 있다면 그대로 적용합니다.

[Feedback Agent 검토 루프와 단계별 프롬프트](baseline/agents/full-chat-feedback/index.mjs) · [API 오류 처리](api/worker.mjs)

### 공통 추천 엔진

공통 엔진은 예산, 배송비 포함 여부, 제외 상품·성분, 상품군과 재고 조건을 적용해 후보를 최대 3개 보여줍니다. “생선은 싫어하셔”라고 말하면 굴비와 연어가 제외되고, “전통차를 좋아한다”라고 말하면 선호가 반영됩니다. 가상 예산을 비교할 때는 현재 예산을 유지합니다.

Feedback Agent에서 친구의 생일에 예산을 10만 원 이상으로 설정하면 공통 기록의 작년 선물을 참고 후보로 보여줄 수 있습니다. 제외 조건은 그대로 적용하고 예산을 넘기는 참고 후보는 카드에 표시합니다.

[공통 추천 엔진](lib/engine.mjs) · [추천 API 진입점](api/worker.mjs)

## 계정과 기록

| 환경 | 계정과 저장 방식 |
| --- | --- |
| VibeHub 기본 주소 | 로그인 입력 없이 브라우저별 시연 계정을 만듭니다. 찜, 최근 본 선물, 대화, 선물 기록과 일정은 해당 브라우저에 남습니다. 브라우저 데이터를 지우면 새 계정으로 시작합니다. |
| Supabase 로그인 환경 | 일반 계정은 Supabase Auth를 사용합니다. 계정 동기화가 지원되는 기록은 Supabase에 저장되며 캘린더와 일부 설정은 기기에 저장됩니다. |
| 실험 참가 화면 | `/survey`에서 참가자 코드로 시작합니다. 연결된 PostgreSQL에 실험 세션과 이벤트를 기록합니다. |

VibeHub 시연 계정에는 지난 대화 3개가 표시됩니다. 친구의 커피·차 선호, 직장 동료의 문구 선호와 공통 선물 기록도 제공됩니다. **AI가 기억한 정보**에서는 기억한 내용이 추천에 어떻게 쓰이는지를 확인할 수 있습니다. 현재 대화에서 지정한 조건을 우선 적용합니다.

[시연 계정과 저장 구현](mobile/src/auth/localDemoAccount.ts) · [공통 시연 대화](mobile/src/demoChatHistory.ts) · [참가자 화면과 실험 기록](mobile/src/survey/README.md)

## 서버와 상품 데이터

- **VibeHub**는 [Node 서버](api/vibehub-server.mjs)에서 Expo 웹과 API를 같은 도메인으로 제공합니다. `/api/demo/session`에서 시연 세션을 시작하고 `/api/demo/chat`에서 추천합니다. 일반 계정용 `/api/chat`은 Supabase 인증을 사용합니다. `/healthz`는 서버 상태를, `/health`는 사용 가능한 추천 에이전트와 상품 카탈로그를 표시합니다.
- **모델 연동**은 서버에서 처리합니다. VibeHub에서는 승인 후 주입되는 `MINIAPP_LLM_BASE_URL`과 `MINIAPP_LLM_API_KEY`를 사용합니다. 로컬 추천 모델은 OpenAI 호환 공급자를 설정할 수 있습니다.
- **상품 사진 및 첨부**를 지원합니다. 카메라나 앨범에서 선택한 사진을 메시지와 함께 보내면 AI가 품목을 분석해 비슷한 선물을 찾습니다. 상품 카드의 사진은 카탈로그에 연결된 이미지입니다.
- **구매 체험**은 판매처 링크를 열고 사용자가 완료를 확인한 결과를 선물 기록에 남깁니다. 결제와 배송은 판매처에서 진행합니다.

API는 `CATALOG_SOURCE`로 상품 데이터를 선택합니다.

| 값 | 데이터 |
| --- | --- |
| `both` | 서버 기본값입니다. Amazon과 한국 선물 카탈로그를 합칩니다. |
| `amazon` | Supabase의 Amazon 카탈로그를 사용합니다. Amazon 기준 실험을 재현할 때 지정합니다. |
| `web` | 네이버 쇼핑 기반 [한국 선물 카탈로그](supabase/seed/products-kr.json)를 사용합니다. 로컬 시연은 이 값을 사용합니다. |

한국 카탈로그의 상품 이미지는 API의 `/catalog-images/`에서 제공합니다. 일부 재고, 도착일과 포장 정보는 시연용 값입니다.

[추천 API 설정](api/README.md) · [상품 수집 보고서](docs/catalog-kr/report.md)

## 로컬 실행

Node.js 22.13 이상에서 저장소 루트의 다음 명령을 실행합니다.

```sh
npm ci
npm --prefix mobile ci --legacy-peer-deps
npm --prefix baseline/agents/d-langgraph ci
npm run build
PASS_LOCAL_DEMO=1 ./entrypoint.sh
```

[http://localhost:3000](http://localhost:3000)에서 시연 화면을 엽니다. 로컬에서 두 AI 모드로 추천받으려면 `api/.dev.vars`에 `LLM_PROVIDER=openai-compatible`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`를 설정합니다. 키는 서버에서만 사용합니다.

```sh
npm run typecheck
npm run lint
npm test
```

[개발 환경 설정](docs/getting-started.md) · [Worker와 Expo 배포 참고](docs/deployment.md)

## 실험 코드와 결과

규칙 우선 Router는 `/survey`에서 실험할 수 있습니다. Full Agent는 `/survey?mode=full-chat`, Feedback Agent는 `/survey?mode=full-chat-feedback-2`에서 실행합니다. [실험 참가 및 기록 방법](mobile/src/survey/README.md)

다섯 에이전트 설계가 공유하는 실행 코어와 비교 방법은 베이스라인에서 확인할 수 있습니다. [베이스라인 실행 안내](baseline/README.md) · [공통 범위](baseline/docs/common-scope.md) · [이전 Amazon 벤치마크와 결과](https://github.com/HanyangChan/PASS/blob/edaf87345b270bde95ae056b82e81ad1e1e74918/README.md#실험-방법)
