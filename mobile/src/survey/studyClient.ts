import type { ServerChatAgentMode } from '../services/serverChatService';

type TurnBase = { id: string; kind: 'chat_turn'; source: 'typed' | 'quick_reply' | 'conditions'; userText: string; responseMs: number };
export type StudyTurn = TurnBase & (
  | { outcome: 'ok'; assistantText: string; mode: string; productIds: string[] }
  | { outcome: 'failed' | 'cancelled' }
);
export type StudyEvent = StudyTurn
  | { id: string; kind: 'product_opened' | 'product_selected'; productId: string; turnId: string | null }
  | { id: string; kind: 'chat_reset' };
export type StudyAccess = { sessionId: string; authorization: string };
type StudySession = StudyAccess & { participantCode: string; agentMode: ServerChatAgentMode };

export function createStudyClient(endpoint: string | undefined) {
  async function write({ sessionId, authorization }: StudyAccess, operation: Record<string, unknown>) {
    if (!endpoint) throw new Error('실험 기록 서버 연결을 확인해주세요.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authorization },
        body: JSON.stringify({ sessionId, ...operation }),
        signal: controller.signal,
      }).catch(() => { throw new Error('실험 기록 서버에 연결하지 못했어요. 다시 시도해주세요.'); });
      if (response.ok && (await response.json().catch(() => null))?.code === 'ok') return;
      if (response.status === 401) throw new Error('실험 연결을 확인하지 못했어요. 다시 시도해주세요.');
      if (response.status === 429) throw new Error('요청이 너무 많아요. 잠시 후 다시 시도해주세요.');
      if (response.status === 409) throw new Error('이 실험 기록을 이어갈 수 없어요. 운영자에게 알려주세요.');
      throw new Error('실험 기록 서버에 저장하지 못했어요. 다시 시도해주세요.');
    } finally { clearTimeout(timer); }
  }

  return {
    start({ participantCode, agentMode, ...access }: StudySession) {
      return write(access, { action: 'start', participantCode, agentMode });
    },
    session(access: StudyAccess) {
      const pending: StudyEvent[] = [];
      let saving: Promise<void> | undefined;
      function flush() {
        saving ??= (async () => {
          while (pending.length) {
            await write(access, { action: 'event', event: pending[0] });
            pending.shift();
          }
        })().finally(() => { saving = undefined; });
        return saving;
      }
      return {
        append(event: StudyEvent) { pending.push(event); return flush(); },
        flush,
        async end() { await flush(); await write(access, { action: 'end' }); },
      };
    },
  };
}
