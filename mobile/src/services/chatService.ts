import { singleInitial, singleQuestion, engineState, finishSingle } from '../../../lib/single-gift.mjs';
import { prototypeRouterTurn } from '../../../api/router-agent.mjs';
import { recommend, apply, APP_RANKING } from '../../../lib/engine.mjs';
import { budgetAlternatives } from '../../../lib/counterfactual.mjs';
import type { ChatSession, ChatMessage, Conditions, ConditionPatch, Gift, EngineProduct } from '../domain';
import { giftFromProduct } from '../catalog.ts';
import type { FeedbackSignal } from '../chatHistory.ts';
import type { MemoryContext } from './personalization.ts';

type Product = EngineProduct;
type RankedProduct = Product & { total: number; birthday_gift_history?: boolean };

// The local implementation is the guest/offline recommendation path.
// Only this service knows the engine's internal single-gift state conversion.
export function createLocalChatService(products: Product[], feedback: FeedbackSignal[] | (() => FeedbackSignal[]) = [], scope: string | null | (() => string | null) = null, memory: (recipients: string[]) => MemoryContext | null = () => null) {
  // Snapshot on request, not on React render. The engine selects against the interpreted state.
  const rankingNow = (recipients: string[] = []) => {
    const remembered = memory(recipients);
    return { ...APP_RANKING, feedback: { records: structuredClone(typeof feedback === 'function' ? feedback() : feedback), scope: typeof scope === 'function' ? scope() : scope }, ...(remembered ? { memory: remembered } : {}) };
  };
  return {
    createSession(): ChatSession { return { state: singleInitial(), issues: [] }; },
    // Same rules-first router as the server's mode A, without a model: guests get the same understanding.
    async send(session: ChatSession, text: string, history: ChatMessage[] = []) {
      const input = text.trim();
      if (!input) throw new Error('추천할 내용을 입력해주세요.');
      const turn = await (prototypeRouterTurn as (...args: unknown[]) => Promise<{ session: ChatSession; message: string }>)({ operation: 'turn', state: session.state, issues: session.issues, text: input, history: history.slice(-6), source: 'typed' }, products, { ranking: rankingNow(session.state.recipients) });
      return { session: turn.session, message: turn.message, question: singleQuestion(turn.session) };
    },
    updateConditions(session: ChatSession, patch: ConditionPatch, clearIssues = true) {
      const next = apply(session.state, patch);
      return finishSingle(session.state, next, clearIssues ? [] : session.issues, products, rankingNow(next.recipients));
    },
    view(session: ChatSession) {
      const ranking = rankingNow(session.state.recipients);
      const state = engineState(session.state);
      return {
        question: singleQuestion(session),
        result: recommend(products, state, ranking),
        comparison: budgetAlternatives(products, state, ranking),
      };
    },
    toGift(product: RankedProduct, conditions: Conditions): Gift {
      return { ...giftFromProduct(product), price: product.total, shippingIncluded: !product.birthday_gift_history && conditions.budget.shipping_included === true };
    },
  };
}
