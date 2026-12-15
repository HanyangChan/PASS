import { classifyIntent, parseConditions } from '../baseline/agents/a-router/parser.mjs';
import { rankProducts, recommend, diverseTop } from '../lib/engine.mjs';
import { engineState } from '../lib/single-gift.mjs';
import { CATEGORY_NAMES } from '../lib/catalog.mjs';
import { DISLIKES, EXCLUDE_REQUEST, FISH_EXCLUSION, LIKES } from '../baseline/src/vendor/product-exclusions.mjs';

const edibleCategories = new Set(['food', 'snack', 'coffee_tea', 'health']);
const edibleGift = /먹(?:을|는)\s*(?:것|거|건|걸)|음식|먹거리/;
const alternateRequest = /^(?:그거\s*말고\s*)?다른\s*(?:상품|제품|선물|것|거)(?:은|는|도|을|를|으로|로)?\s*(?:없(?:나요|나|어(?:요)?|습니까)|있(?:나요|나|어(?:요)?)|(?:추천(?:해)?|보여|골라|찾아|바꿔)\s*(?:줘(?:요)?|주세요)?)?[.!?？\s]*$/;
const followedPreference = /덜\s*(?:단|달게)|실용적(?:인|으로)|장난감\s*(?:을|를)?\s*(?:선호|좋아)/;
const statedTaste = new RegExp(`(?:${DISLIKES}|${LIKES})(?=$|[\\s,.!?])`);
const statedExclusion = new RegExp(`${EXCLUDE_REQUEST}(?=$|[\\s,.!?])`);
const maxShown = 75;

const timeNow = '(?:이젠|요샌|앞으론|(?:요즘|이제|지금|최근|앞으로)(?:엔|에는|은|는|부터)?)';
const historicalLike = new RegExp(`^(?:예전|이전|전|옛날|한때|원래)(?:엔|에는|은|는|에)?\\s+(.+?)\\s*(?:좋아(?:했|하셨|하곤\\s*했)|선호(?:했|하셨)|즐겨\\s*(?:먹었|드셨|마셨))(?:었)?(?:는데|지만|으나)[,\\s]*${timeNow}\\s*(.+)$`);
const noLonger = new RegExp(`^(?:(?:더\\s*이상|더는|별로)\\s*)?(?:아니(?:야|에요|예요|라고|래요?)?|${DISLIKES}|${EXCLUDE_REQUEST})[.!?。\\s]*$`);
const startsWithNow = new RegExp(`^${timeNow}\\s+`);
const changesAfterTarget = new RegExp(`^(.+?)\\s+${timeNow}\\s+(.+)$`);

// Translate a clear before/after statement into its present instruction. Scope-less
// “아니야” then inherits the named target, never the old positive preference.
export function currentTasteStatement(text) {
  if (typeof text !== 'string' || text.length > 1200) return null;
  const trimmed = text.trim();
  const historical = historicalLike.exec(trimmed);
  if (historical) {
    const [, target, present] = historical;
    const item = target.trim().replace(/\s+(?:먹는|마시는|쓰는|받는)\s*(?:것|거|건|걸)(?:을|를)?$/, '');
    if (noLonger.test(present)) return `${item} 싫어해`;
    if (statedTaste.test(present) || statedExclusion.test(present)) return present.trim();
    return null;
  }
  const present = trimmed.replace(startsWithNow, '');
  if (present !== trimmed && (statedTaste.test(present) || statedExclusion.test(present))) return present;
  const changed = changesAfterTarget.exec(trimmed);
  return changed && noLonger.test(changed[2]) ? `${changed[1].trim()} 싫어해` : null;
}

// Use the shared parser only when it accounts for the full request. In particular, a named
// exclusion that happens to occur next to food must never become a whole-category exclusion.
export function feedbackConditionEdit(text, state, pendingQuestion, includePreferences) {
  const core = engineState(state);
  if (classifyIntent(text, core).kind !== 'message') return null;
  if (/(?:덜\s*단|실용적인)\s*(?:음식|식품|상품|제품)(?:은|는|도|을|를)?\s*(?:빼|제외|말고)/.test(text)) return null;
  const { patch, unresolved, questions, limitations, ageProfile, askOptionalAge, foodTastes } = parseConditions(text, core, { pendingQuestion });
  if (askOptionalAge) return { patch: {}, message: questions[0] };
  if (unresolved || questions.length || limitations?.length || patch.quantity !== undefined ||
      patch.same_product !== undefined || patch.budget?.scope !== undefined) return null;
  const addedCategories = (patch.excluded_categories ?? []).filter(category => !state.excluded_categories.includes(category));
  const sameRecipient = state.recipients.length === 1 && !patch.recipients?.some(recipient => recipient !== state.recipients[0]);
  const recipientCanBeIdentified = sameRecipient || !state.recipients.length;
  const directTaste = recipientCanBeIdentified && statedTaste.test(text);
  const ingredientEdit = recipientCanBeIdentified && (directTaste || statedExclusion.test(text)) && Boolean(patch.excluded_ingredients?.length);
  const ingredients = ingredientEdit ? patch.excluded_ingredients.filter(name => !state.excluded_ingredients.includes(name)) : [];
  const toyEdit = /(?<![가-힣])(?:장난감|완구)(?:을|를|은|는|도)?\s*(?:제외|싫어|안\s*좋아|빼|말고)/.test(text) &&
    patch.excluded_categories?.includes('toy');
  if (!directTaste && addedCategories.some(category => !edibleCategories.has(category) && !(category === 'toy' && toyEdit))) return null;
  const categoryEdit = addedCategories.length > 0 || toyEdit || (directTaste && patch.excluded_categories !== undefined) ||
    (edibleGift.test(text) && patch.excluded_categories?.some(category => edibleCategories.has(category)));
  const supportedPreference = includePreferences && followedPreference.test(text) &&
    patch.preferences?.some(value => ['less_sweet', 'practical', 'category:toy'].includes(value));
  const fishExcluded = patch.preferences?.includes(FISH_EXCLUSION) && (directTaste || !state.preferences.includes(FISH_EXCLUSION));
  const directPreference = directTaste && (foodTastes?.length || patch.preferences?.some(value => !state.preferences.includes(value) &&
    (value.startsWith('category:') || value.startsWith('type:'))));
  if (!categoryEdit && !supportedPreference && !directPreference && !fishExcluded && !ingredientEdit && !(ageProfile && sameRecipient)) return null;
  return { patch, ageProfile, message: feedbackConditionMessage([...addedCategories.map(category => CATEGORY_NAMES[category]), ...ingredients], ageProfile, fishExcluded, directPreference) };
}

const ageLabels = { 'age:child': '어린이로', 'age:teen': '청소년으로', 'age:adult': '성인으로', 'age:elder': '어르신으로' };
function feedbackConditionMessage(exclusions, age, fishExcluded, directPreference) {
  if (fishExcluded) exclusions.push('생선');
  return [
    age && `받는 분의 연령대를 ${ageLabels[age]} 반영했어요.`,
    exclusions.length > 0 && `${exclusions.join(' · ')} 제외 조건을 적용했어요.`,
    directPreference && '받는 분이 좋아하는 선물을 추천에 반영했어요.',
  ].filter(Boolean).join('\n');
}

export function answeredIssues(issues, { patch, ageProfile }) {
  return issues.filter(issue => {
    if (/성분|알레르기/.test(issue)) return !patch.excluded_ingredients?.length;
    if (/마감일/.test(issue)) return true;
    if (patch.budget?.amount_krw && /(?:예산.*얼마|얼마까지)/.test(issue) && !/(?:배송|최소|이상|비교)/.test(issue)) return false;
    if (patch.budget?.shipping_included !== undefined && /배송비.*(?:포함|별도)/.test(issue)) return false;
    if (ageProfile && /연령대|몇\s*(?:살|세)/.test(issue)) return false;
    return true;
  });
}

export function requestsDifferentProducts(text) {
  return alternateRequest.test(text.trim());
}

export function shownProducts(value) {
  if (!Array.isArray(value) || value.length > maxShown || value.some(id => typeof id !== 'string' || !id.length || id.length > 200)) return null;
  return new Set(value);
}

export function differentProducts(products, state, ranking, shown) {
  const core = engineState(state);
  const previouslyShown = shown ?? new Set(recommend(products, core, ranking).items.map(item => item.id));
  const ranked = rankProducts(products, core, ranking);
  const items = diverseTop(ranked.items.filter(item => !previouslyShown.has(item.id)), core, ranking);
  const message = items.length ? '같은 조건에 맞는 다른 상품을 골랐어요.' : '현재 조건에 맞는 다른 상품을 찾지 못했어요. 예산이나 선물 조건을 바꿔볼까요?';
  return {
    result: { ...ranked, items, status: items.length ? 'ready' : 'no_match', message: [message, ranked.notice].filter(Boolean).join(' ') },
    shown: [...new Set([...previouslyShown, ...items.map(item => item.id)])].slice(-maxShown),
  };
}
