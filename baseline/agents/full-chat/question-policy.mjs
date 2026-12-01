import { rankProducts } from '../../src/vendor/engine.mjs';

// Optional questions (taste, style, "what does she like") are worth a turn only when the answer could
// change the picks. Required slots (recipient, budget, shipping) and blocking allergy questions are
// always asked; this policy only stops a taste question when memory already knows the taste, or when
// the candidates are already narrow — few left, or concentrated in one category (entropy < 1 bit).
// Asks what the recipient likes. "누구의 취향인가요?" (whose taste) is an ownership question and stays allowed.
const TASTE_QUESTION = /(?:어떤|무엇|무슨|뭘|뭐|어느)[^?？]{0,24}(?:좋아|취향|선호|관심|취미|즐겨|종류|스타일|분위기|카테고리)|취향(?:을|이|은)\s*(?:알려|말씀)/;
export const MIN_ENTROPY_BITS = 1;
const TOP = 20;

export function categoryEntropy(items, top = TOP) {
  const counts = new Map();
  for (const item of items.slice(0, top)) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
  const total = Math.min(items.length, top);
  let bits = 0;
  for (const n of counts.values()) bits -= (n / total) * Math.log2(n / total);
  return bits;
}

// Returns reviewer feedback for a needless taste question, or null when the question may stand.
export function tasteQuestionIssue({ question, required, state, products, ranking }) {
  if (required || !TASTE_QUESTION.test(String(question ?? ''))) return null;
  const known = (ranking?.memory?.facts ?? []).filter(f => f.polarity > 0 && f.confidence > 0.5).map(f => f.value);
  if (known.length) return `The recipient's taste is already remembered (${known.join(', ')}) and the server ranks by it. Do not ask about taste; search_products and respond type=result.`;
  const items = rankProducts(products, state, ranking ?? {}).items;
  if (items.length <= 3) return `Only ${items.length} products fit the current conditions, so a taste answer cannot change the picks. Do not ask; search_products and respond type=result.`;
  const bits = categoryEntropy(items);
  if (bits < MIN_ENTROPY_BITS) return `The top candidates are already concentrated in one kind of gift (category entropy ${bits.toFixed(2)} bits), so a taste question adds little. Do not ask; search_products and respond type=result.`;
  return null;
}
