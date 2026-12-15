import { validateState } from '../../../lib/llm.mjs';
import { usesRecipientMemory } from '../../../lib/memory.mjs';
import type { ChatSession, ChatMessage, ConditionPatch } from '../domain';
import type { createLocalChatService } from './chatService';
import type { ChatAgentMode } from '../chatAgentModes';
import type { FeedbackSignal } from '../chatHistory.ts';
import type { MemoryContext } from './personalization.ts';
// The recording route can still replay the original A mode.
export type ServerChatAgentMode = ChatAgentMode | 'a-router';
type View = ReturnType<ReturnType<typeof createLocalChatService>['view']>;
type Auth = { getSession(): Promise<{ data: { session: { access_token: string; user: { id: string } } | null }; error: unknown }> };
type Feedback = () => FeedbackSignal[];
type FeedbackScope = () => string | null;
type Memory = (recipients: string[]) => MemoryContext | null;
export function resolveChatUrl(value?: string) {
  if (!value) return null;
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) throw new Error('추천 API에는 서버 기본 주소를 설정해주세요.');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))) throw new Error('추천 API는 HTTPS 주소여야 합니다.');
  return `${url.origin}/api/chat`;
}
export function createServerChatService(endpoint: string, auth: Auth, owner: string, fetcher: typeof fetch = fetch, feedback?: Feedback, feedbackScope?: FeedbackScope, memory?: Memory) {
  return createChatService(endpoint, {
    async getAuthorization() {
      const { data, error } = await auth.getSession();
      if (error || data.session?.user.id !== owner) throw new Error('다시 로그인해주세요.');
      return `Bearer ${data.session.access_token}`;
    },
    unauthorizedMessage: '다시 로그인해주세요.',
    async isCurrent() { return (await auth.getSession()).data.session?.user.id === owner; },
  }, fetcher, feedback, feedbackScope, memory);
}

export function createStudyChatService(chatEndpoint: string, authorization: string, feedback: Feedback, feedbackScope: FeedbackScope, memory: Memory) {
  return createChatService(new URL('/api/study/chat', chatEndpoint).href, {
    getAuthorization: () => authorization,
    unauthorizedMessage: '실험 연결이 끝났어요. 안내받은 링크로 다시 시작해주세요.',
  }, fetch, feedback, feedbackScope, memory);
}

export function createDemoChatService(origin: string, feedback: Feedback, feedbackScope: FeedbackScope, memory: Memory) {
  return createChatService(new URL('/api/demo/chat', origin).href, {
    unauthorizedMessage: '시연 링크를 다시 열어주세요.',
  }, fetch, feedback, feedbackScope, memory);
}

function createChatService(endpoint: string, access: {
  getAuthorization?: () => string | Promise<string>;
  unauthorizedMessage: string;
  isCurrent?: () => Promise<boolean>;
}, fetcher: typeof fetch, feedback: Feedback = () => [], feedbackScope: FeedbackScope = () => null, memory: Memory = () => null) {
  async function request(body: { session: ChatSession; [key: string]: unknown }, signal?: AbortSignal, agentMode?: ServerChatAgentMode) {
    const signals = structuredClone(feedback());
    const scope = feedbackScope();
    const remembered = usesRecipientMemory(agentMode) ? memory(body.session.state.recipients) : null;
    const authorization = await access.getAuthorization?.();
    const controller = new AbortController(); let timedOut = false;
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) controller.abort();
    const imageRequest = typeof body.image === 'string';
    const url = new URL(endpoint);
    if (imageRequest) url.searchParams.set('image', '1');
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, imageRequest ? 40000 : 25000);
    try {
      const context = { ...(signals.length && scope ? { feedback: signals, feedbackScope: scope } : {}), ...(remembered ? { memory: remembered } : {}) };
      const response = await fetcher(url.href, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) }, body: JSON.stringify({ ...body, agentMode, ...context }), signal: controller.signal });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        const failures: Record<string, string> = {
          interpretation_unavailable: 'AI가 조건 해석을 완료하지 못했어요. 입력은 보관했으니 다시 시도해주세요.',
          agent_unavailable: 'AI가 요청을 완료하지 못했어요. 입력은 보관했으니 다시 시도해주세요.',
          catalog_unavailable: '상품 정보를 불러오지 못했어요. 잠시 후 다시 시도해주세요.',
          auth_unavailable: '로그인 확인에 실패했어요. 잠시 후 다시 시도해주세요.',
          configuration: '추천 서버의 AI 연결 설정을 확인해야 합니다.',
          invalid_image: '사진 파일을 다시 선택해 주세요.',
          image_unclear: '사진에서 상품을 알아보기 어려워요. 상품 이름이나 원하는 선물을 함께 적어 주세요.',
          image_unavailable: '사진 분석에 실패했어요. 첨부한 사진은 입력창에 있으니 다시 보내 주세요.',
        };
        const messages: Record<number, string> = { 400: '입력 조건을 확인해주세요.', 401: access.unauthorizedMessage, 403: '앱의 서버 연결 설정을 확인해주세요.', 413: '입력이 너무 길어요.', 429: '요청이 너무 많아요. 잠시 후 다시 시도해주세요.', 503: '추천 서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요.' };
        if (imageRequest && response.status === 413) throw new Error('사진이 너무 커요. 더 작은 사진으로 다시 시도해 주세요.');
        throw new Error(typeof failure?.code === 'string' && Object.hasOwn(failures, failure.code) ? failures[failure.code] : messages[response.status] ?? '추천 요청에 실패했어요.');
      }
      const turn = await response.json();
      if (agentMode && turn.agent !== agentMode) throw new Error('선택한 추천 방식을 적용하지 못했어요. 다시 시도해주세요.');
      try { validateState(turn.session?.state); } catch { throw new Error('추천 서버 응답 형식을 확인해주세요.'); }
      if (!Array.isArray(turn.session.issues) || turn.session.issues.some((v: unknown) => typeof v !== 'string') || typeof turn.message !== 'string' ||
        !['rules', 'rules_fast', 'llm'].includes(turn.mode) || !turn.view || !Array.isArray(turn.view.result?.items) ||
        !Array.isArray(turn.view.comparison?.alternatives) || !Array.isArray(turn.view.question?.choices) ||
        typeof turn.view.question?.text !== 'string' || typeof turn.view.result?.message !== 'string' ||
        turn.view.result.items.some((p: { id: unknown; name: unknown; total: unknown }) => typeof p.id !== 'string' || typeof p.name !== 'string' || !Number.isFinite(p.total))) throw new Error('추천 서버 응답 형식을 확인해주세요.');
      if (access.isCurrent && !await access.isCurrent()) throw new Error('계정이 변경되거나 요청이 취소되었어요.');
      if (controller.signal.aborted) throw new Error('요청이 취소되었어요.');
      return turn as { session: ChatSession; message: string; view: View; mode: 'rules' | 'rules_fast' | 'llm' };
    } catch (error) {
      if (timedOut) throw new Error('추천 응답 시간이 초과됐어요. 다시 시도해주세요.');
      if (error instanceof TypeError) throw new Error('추천 서버 연결을 확인해주세요.');
      throw error;
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }
  return {
    send(session: ChatSession, text: string, history: ChatMessage[], source: 'typed' | 'quick_reply' = 'typed', signal?: AbortSignal, agentMode?: ServerChatAgentMode, image?: string) {
      return request({ operation: 'turn', session, text: text.trim(), history: history.slice(-6).map(message => ({ ...message, text: message.text.slice(0, 1200) })), source, ...(image ? { image } : {}) }, signal, agentMode);
    },
    updateConditions(session: ChatSession, patch: ConditionPatch, clearIssues = true, signal?: AbortSignal, agentMode?: ServerChatAgentMode) {
      return request({ operation: 'conditions', session, patch, clearIssues }, signal, agentMode);
    },
    view(session: ChatSession, signal?: AbortSignal, agentMode?: ServerChatAgentMode) { return request({ operation: 'view', session }, signal, agentMode); },
  };
}
