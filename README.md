# PASS — Personalized AI Shopping System

PASS는 받는 사람, 선물하는 날, 예산, 취향을 대화로 입력하면 조건에 맞는 상품을 골라주는 선물 추천 앱입니다. 웹·iOS·Android 화면은 Expo와 React Native로 구성합니다.

[VibeHub에서 PASS 열기](https://pass-new.ai.hy.miwork.ai) · [로컬 실행 가이드](docs/getting-started.md) · [프로젝트 구조](docs/project-structure.md)

## 앱 사용 흐름

- **AI 추천**에서 텍스트나 음성으로 받는 분과 예산을 입력하거나 선물 조건을 고릅니다. 한 문장에 여러 조건을 담을 수 있고, 나중에 취향이나 제외 항목을 추가하면 조건 요약과 추천 결과가 함께 갱신됩니다.
- **선물 랭킹**에서 받는 분·상황·상품군·가격으로 필터링하고 인기순이나 가격순을 선택합니다. 상품 상세를 열면 **최근 본 선물**에 기록되며, 마이페이지에서 선택해 삭제할 수 있습니다.
- **캘린더**에 매년 반복되는 일정을 추가하고 일정 카드에서 선물 추천을 시작할 수 있습니다. 크리스마스는 매년 12월 25일에 기본 일정으로 표시됩니다.
- **마이페이지**에서 찜한 선물, 선물 기록, 지난 대화와 AI가 기억한 정보를 확인합니다. 추천 카드의 하트로 찜을 저장하고, 지난 대화는 다시 열어 이어갈 수 있습니다.

## 추천 아키텍처

| 앱에서 보이는 이름 | 서버 에이전트 | 동작 |
| --- | --- | --- |
| 빠르게 | B · `full-chat` | 대화와 현재 조건을 바탕으로 조건 변경, 상품 검색, 추천 이유, 가상 예산 비교, 확인 질문 중 필요한 행동을 선택합니다. |
| 꼼꼼하게 | C · `full-chat-feedback-2` | B와 같은 도구를 사용하고, 검토가 필요한 행동에 대해 새 조건 누락, 받는 분 혼동, 불필요한 질문, 잘못된 도구 선택을 추가로 점검합니다. |

간단하고 명확한 조건 변경은 서버 규칙으로 적용할 수 있습니다. 예를 들어 “생선은 싫어하셔”라고 말하면 굴비와 연어가 제외되고, “전통차를 좋아한다”라고 말하면 선호가 반영됩니다. 모호한 요청은 선택한 에이전트가 현재 조건과 최근 발화를 함께 읽어 처리합니다.

꼼꼼하게 모드는 행동을 검토할 때 최대 두 번 검토하고, 수정이 필요하면 최대 세 단계에서 행동을 제안합니다. 첫 단계에서 요청을 해석하고, 두 번째에서 문제를 진단해 발화를 조건별로 나누고, 세 번째에서 원래 발화와 도구 결과를 다시 대조합니다. 실제로 필요한 정보가 남아 있으면 해당 조건을 구체적으로 질문합니다.

두 모드는 공통 추천 엔진에서 예산, 배송비 포함 여부, 제외 상품·성분, 상품군과 재고 조건을 적용해 후보를 최대 3개 보여줍니다. 가상 예산 비교 중에는 현재 예산을 유지합니다. 꼼꼼하게 모드에서는 친구의 생일에 예산을 10만 원 이상으로 설정하면 공통 기록의 작년 선물을 참고 후보로 보여줄 수 있습니다. 제외 조건을 적용하고 예산 초과 여부를 카드에 표시합니다.

```mermaid
flowchart LR
  App["Expo 앱"] --> API["추천 API · 세션과 입력 검증"]
  API --> Route{"조건을 바로 적용할 수 있나요?"}
  Route -->|가능| Rules["조건 변경 규칙"]
  Route -->|대화 해석 필요| Actor["AI · 행동 선택"]
  Actor -->|빠르게| Engine["공통 PASS 엔진"]
  Actor -->|꼼꼼하게 · 검토 필요| Review["AI · 행동 검토"]
  Review -->|수정 요청| Actor
  Review -->|검토 완료| Engine
  Rules --> Engine
  Catalog["상품 카탈로그"] --> Engine
  Engine --> Result["추천 카드 · 확인 질문 · 비교"]
  Result --> App
```

[API 진입점](api/worker.mjs) · [빠르게 구현](baseline/agents/full-chat/index.mjs) · [꼼꼼하게 검토 루프](baseline/agents/full-chat-feedback/index.mjs) · [공통 추천 엔진](lib/engine.mjs)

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

A 규칙 우선 Router는 실험 모드로 남아 있습니다. `/survey`에서 A, `/survey?mode=B`에서 빠르게, `/survey?mode=C`에서 꼼꼼하게를 실행합니다. [실험 참가 및 기록 방법](mobile/src/survey/README.md)

다섯 에이전트 설계가 공유하는 실행 코어와 비교 방법은 베이스라인에서 확인할 수 있습니다. [베이스라인 실행 안내](baseline/README.md) · [공통 범위](baseline/docs/common-scope.md) · [이전 Amazon 벤치마크와 결과](https://github.com/HanyangChan/PASS/blob/edaf87345b270bde95ae056b82e81ad1e1e74918/README.md#실험-방법)
