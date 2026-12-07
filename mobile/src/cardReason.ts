import { CATEGORY_NAMES, recipientCategories } from '../../lib/catalog.mjs';
import { birthdayGiftHistoryReason } from '../../lib/birthday-gift-history.mjs';
import { isGiftSet } from '../../lib/ranking.mjs';
import type { Conditions } from './domain';

// A recommended item as the engine returns it (guest engine and server agents share this shape).
// Every field is optional so a partial server payload degrades to fewer reasons, never a crash.
export type ReasonItem = {
  category?: string; sweetness?: string; packaging?: string; arrival_date?: string;
  rating_count?: number; popularity?: number;
  name?: string; name_en?: string; gift_set?: boolean; feedback_score?: number;
  memory_source?: string; recently_given?: boolean; over_band?: boolean;
  birthday_gift_history?: boolean; over_budget?: boolean;
};
// Where a remembered taste came from, so the giver can tell a stated taste from a learned one.
const MEMORY_SOURCE: Record<string, string> = { stated_by_giver: '말씀하신 취향', self_stated: '받는 분이 말한 취향', observed_outcome: '지난 선물 반응', inferred: '추정한 취향' };
const names = CATEGORY_NAMES as Record<string, string>;
const money = (amount: number) => amount % 10000 === 0 ? `${amount / 10000}만 원` : `${amount.toLocaleString('ko-KR')}원`;

// One short line built only from facts the engine already used. It says which conditions the item
// satisfies; it does not claim why it outranks other items (ties are broken by popularity and price).
export function cardReason(item: ReasonItem, conditions: Conditions): string {
  if (item.birthday_gift_history) {
    return item.over_budget ? `${birthdayGiftHistoryReason} 예산 초과 참고 후보예요.` : birthdayGiftHistoryReason;
  }
  const category = item.category ? names[item.category] ?? item.category : '';
  const picks: (string | null)[] = [
    item.recently_given ? '최근 1년 안에 드린 선물' : null,
    item.over_band ? '관계에 비해 부담스러울 수 있어요' : null,
    item.memory_source && MEMORY_SOURCE[item.memory_source] ? `${MEMORY_SOURCE[item.memory_source]}: ${category}` : null,
    // Past 👍/👎 moved this item; show the exact score change so the effect is visible.
    item.feedback_score ? `같은 상황의 상품 평가 반영 (${item.feedback_score > 0 ? '+' : ''}${item.feedback_score}점)` : null,
    conditions.occasion === '명절' && isGiftSet(item) ? '명절 선물세트' : null,
    item.category && conditions.preferences.includes(`category:${item.category}`) ? `${category} 선호 반영` : null,
    conditions.preferences.includes('unsweetened') && item.sweetness === 'unsweetened' ? '단맛 없는 상품'
      : conditions.preferences.includes('less_sweet') && ['unsweetened', 'naturally_sweet'].includes(item.sweetness ?? '') ? '덜 단 상품' : null,
    item.category && conditions.recipients.length && recipientCategories(conditions.recipients, { profiles: true }).has(item.category)
      ? `${conditions.recipients.join('·')}에게 어울리는 ${category}` : null,
    conditions.budget.amount_krw ? `예산 ${money(conditions.budget.amount_krw)} 이하` : null,
    // Allergen data is estimated from product names, so say "reflected", never "safe".
    conditions.excluded_ingredients.length ? `${conditions.excluded_ingredients.slice(0, 2).join('·')} 제외 조건 반영` : null,
    conditions.delivery_by && item.arrival_date && item.arrival_date <= conditions.delivery_by
      ? `${Number(conditions.delivery_by.slice(5, 7))}월 ${Number(conditions.delivery_by.slice(8, 10))}일 전 도착` : null,
    conditions.packaging === 'formal' && item.packaging === 'formal' ? '격식 있는 포장' : null,
    (item.rating_count ?? 0) > 0 && (item.popularity ?? 0) >= 0.5 ? `리뷰 ${item.rating_count!.toLocaleString('ko-KR')}개의 인기 상품` : null,
  ];
  const facts = picks.filter((fact): fact is string => Boolean(fact)).slice(0, 2);
  return facts.length ? facts.join(' · ') : '현재 조건에 맞는 상품';
}
