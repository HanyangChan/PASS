# PASS 사용 실험

VibeHub에 배포된 PASS의 `/survey`를 엽니다. 운영자는 참가자에게 `P014` 같은 코드를 미리 배정합니다. 참가자는 로그인 없이 코드를 입력하고 **실험 시작**을 누릅니다. 코드는 영문·숫자·하이픈으로 3~32자이며 저장 시 대문자로 통일됩니다. 여러 실험 조건에서 같은 코드를 사용할 수 있습니다.

상품 상세에서 **이 상품 선택**을 누르면 선택이 기록됩니다. **실험 종료** 후 화면에 표시되는 참가자 코드를 설문의 참가자 코드 문항에 입력합니다. 설문 데이터의 참가자 코드에도 대문자 규칙을 적용해 연결합니다. 저장 오류가 표시되면 탭을 닫기 전에 **기록 저장 다시 시도**를 누릅니다.

같은 참가자 코드로 다른 버전을 시작하면 대화 상태가 초기화됩니다. 실험 중 **새 대화**를 눌러도 대화, 추천 조건, 취향 기억과 상품 피드백이 초기화됩니다. 분석 기록은 원래 실험 세션에 남습니다.

## 실험 조건과 녹화

기본 추천 방식은 `a-router`입니다. B는 `/survey?mode=B`, C는 `/survey?mode=C`에서 실행합니다. 기존 링크의 `mode=full-chat`과 `mode=full-chat-feedback-2`도 지원합니다. DB에는 각각 `full-chat`과 `full-chat-feedback-2`로 기록됩니다.

두 링크는 PASS 추천 방식을 선택합니다. LLM 사용 여부와 설명 노출을 비교하는 2×2 실험을 진행하려면 각 조건을 별도로 제어해야 합니다.

녹화용 화면은 `/survey?recording=1`에서 사용할 수 있습니다. 추천 방식을 지정하려면 `&mode=B`처럼 추가합니다.

## VibeHub 저장 및 조회

앱에 연결된 PostgreSQL 리소스 `pass db`의 `PASS_DB_DATABASE_URL`을 사용합니다. 서버가 `public.pass_study_sessions`와 `public.pass_study_events`를 생성합니다. 실험 대화는 이 두 테이블에 저장되고 앱의 평소 채팅 기록과는 별도로 진행됩니다.

- `pass_study_sessions`에는 참가자 코드, 세션 ID, 추천 방식, 시작·종료 시각이 있습니다. 기록 쓰기 권한은 브라우저에서 생성한 세션별 인증 값으로 확인하고, DB에는 그 해시를 저장합니다. 기존 로그인 방식으로 저장된 기록도 같은 참가자 코드로 조회할 수 있습니다.
- `pass_study_events`에는 대화 입력과 응답, 성공·실패 상태, 앱에서 응답을 처리하기까지 걸린 시간(`response_ms`), 표시된 상품 ID, 상세 열람, 선택이 있습니다.

`pass db`에서 아래 쿼리로 설문과 연결할 열을 조회할 수 있습니다.

```sql
SELECT s.participant_code, s.id AS session_id, s.agent_mode, s.started_at,
       s.ended_at, e.kind, e.recorded_at, e.payload
FROM public.pass_study_sessions s
LEFT JOIN public.pass_study_events e ON e.session_id = s.id
ORDER BY s.started_at, e.recorded_at;
```
