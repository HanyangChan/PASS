import { ALLERGEN_NAMES } from './allergens.mjs';
import { CATEGORY_NAMES } from './catalog.mjs';

export const LOTION_EXCLUSION = 'avoid_lotion';
const itemPrefix = 'avoid_item:';
export const FISH_EXCLUSION = itemPrefix + '생선';
export const FISH_WORDS = '생선(?:류)?|어류';
export const BEEF_WORDS = '소\\s*고기|쇠\\s*고기|한우|우육';
export const MEAT_WORDS = '(?<![가-힣])고기|육류';
export const FOOD_TASTE_TYPES = ['type:fish', 'type:meat', 'type:beef'];
// Compose the negation, action and inflection so a change in spacing or politeness
// does not change what the user asked to avoid.
const negativeEnding = '(?:요|아(?:요|서)?|어(?:요|서)?|해(?:요|서)?|다(?:고)?|는(?:데|대요?|다(?:고요?)?)|대요?|습니까|습니다|음|함|고|서|셔(?:요|서)?|세요|신(?:다(?:고)?|대요?|데|가요)|십니다|으셔(?:요|서)?|으세요)?';
export const CANNOT_CONSUME = `(?:(?:(?:(?:전혀|아예)\\s*|잘\\s+)?(?:안|못)\\s*(?:먹|마시|마셔|드[시셔세신십])|(?:먹|마시|드시)(?:지|질)(?:도)?\\s*(?:못하|못해|않)|(?:먹을|마실|드실)\\s*수(?:가)?\\s*없|(?:먹|마시|드시)기(?:가)?\\s*(?:어려워|어려우|어렵|힘들|힘들어))${negativeEnding})`;
const dislikeEnding = '(?:하(?:셔(?:서|요)?|세요|십니다|시(?:고|는데|면|며)|신(?:데|다(?:고)?)|는(?:데|다고)?|니까|면|니|고|다|면서|셨(?:어요|어))|한다(?:고)?|한대(?:요)?|해(?:서|요)?|함|해서요)?';
const notLike = `(?:(?:별로|그다지|별로는)?\\s*(?:안\\s*좋아${dislikeEnding}|(?:좋아|선호)하지(?:는)?\\s*않${negativeEnding}))`;
export const DISLIKES = `(?:싫어${dislikeEnding}|싫(?:다|어요|습니다)|${notLike}|${CANNOT_CONSUME}|별로(?:예요|에요|야|라고\\s*하(?:셔(?:요)?|세요|신대요?))?)`;
export const LIKES = '(?:좋아(?:하(?:셔(?:서|요)?|세요|십니다|시(?:고|는데|며)|신(?:데|다(?:고)?)|는(?:데|다고)?|니까|고|다)|한다(?:고)?|해(?:서|요)?|함)?|좋(?:다|습니다|아요|겠어(?:요)?)|선호(?:하셔(?:서|요)?|하세요|한다(?:고)?|해(?:서|요)?)?)';

const normalizeName = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const fishName = /생선|어류|굴비|참조기|부세조기|(?:^|\s)조기(?:$|\s)|고등어|갈치|옥돔|참돔|민어|연어|광어|가자미|도다리|삼치|참치|황태|명태|북어|동태|코다리|대구살|대구포|가다랑어|장어|멸치|꽁치|정어리|(?:^|\s)(?:fish|salmon|tuna|mackerel|pollock|cod|sardines?|anchovies?|trout|eel|croaker|flounder|halibut)(?:$|\s)/;

export function isFishProduct(product) {
  return ['food', 'snack'].includes(product.category) && fishName.test(normalizeName(`${product.name ?? ''} ${product.name_en ?? ''}`));
}

export function foodTypes(product) {
  if (product.category !== 'food') return [];
  const title = normalizeName(`${product.name ?? ''} ${product.name_en ?? ''}`);
  const beef = /(?:소|쇠)\s*고기|한우|우육|\bbeef\b|\bwagyu\b/.test(title);
  const meat = beef || /돼지고기|한돈|삼겹살|닭고기|오리고기|양고기|오리훈제|\b(?:pork|chicken|duck|lamb|mutton|turkey|bacon)\b/.test(title);
  return [...(isFishProduct(product) ? ['type:fish'] : []),
    ...(meat ? ['type:meat'] : []), ...(beef ? ['type:beef'] : [])];
}

export function beverageTypes(product) {
  if (product.category !== 'coffee_tea') return [];
  const title = `${product.name ?? ''} ${product.name_en ?? ''}`;
  const coffee = /coffee|espresso|cappuccino|커피|에스프레소|카푸치노|원두/i.test(title);
  const tea = /\btea\b|matcha|oolong|sencha|rooibos|홍차|녹차|우롱|말차|보이차|허브차|전통차|차\s*(?:선물|세트)/i.test(title) ||
    (!coffee && /티백/.test(title));
  return [...(tea ? ['type:tea'] : []), ...(coffee ? ['type:coffee'] : [])];
}

const beverageTargets = { 차: 'type:tea', 커피: 'type:coffee' };
export function conflictingItemPreferences(value, preferences) {
  const name = itemExclusionTerm(value);
  const subtype = Object.hasOwn(beverageTargets, name) ? beverageTargets[name] : value === FISH_EXCLUSION ? 'type:fish' : null;
  if (!subtype) return [];
  const removed = [subtype];
  if (Object.values(beverageTargets).includes(subtype) && preferences.includes(subtype) &&
      !Object.values(beverageTargets).some(type => type !== subtype && preferences.includes(type))) removed.push('category:coffee_tea');
  return removed;
}

export function itemExclusionTerm(value) {
  if (typeof value !== 'string' || !value.startsWith(itemPrefix)) return null;
  const term = value.slice(itemPrefix.length);
  const validLength = term.length >= 2 || /^[가-힣]$/.test(term);
  return validLength && term.length <= 64 && term === normalizeName(term) ? term : null;
}

export function itemExclusionPreference(name) {
  return itemPrefix + normalizeName(name);
}

function matchesItem(product, term) {
  if (/^(?:생선(?:류)?|어류)$/.test(term)) return isFishProduct(product);
  if (Object.hasOwn(beverageTargets, term)) return beverageTypes(product).includes(beverageTargets[term]);
  return [product.name, product.name_en].some(name => {
    const title = normalizeName(name ?? '');
    if (term.length === 1) return title.split(' ').includes(term);
    return /[가-힣]/.test(term)
      ? title.replaceAll(' ', '').includes(term.replaceAll(' ', ''))
      : ` ${title} `.includes(` ${term} `);
  });
}

export function excludedItemTerms(preferences) {
  return preferences.map(itemExclusionTerm).filter(Boolean);
}

export function excludesNamedItem(product, terms) {
  return terms.some(term => matchesItem(product, term));
}

export function modelGiftState(state) {
  const preferences = state.preferences.filter(value => !itemExclusionTerm(value));
  return preferences.length === state.preferences.length ? state : { ...state, preferences };
}

export function isLotionProduct(product) {
  return /[로료][션숀]|\blotions?\b/i.test(`${product.name ?? ''} ${product.name_en ?? ''}`);
}

const lotionWords = '(?:(?:바디|페이스)\\s*)?[로료][션숀](?:\\s*(?:제품|상품))?';
const targets = [
  { words: '생활\\s*가전(?:\\s*(?:기기|제품))?|가전(?:\\s*(?:기기|제품))?', label: '생활가전', categories: ['personal_care'] },
  { words: '뷰티(?:\\s*(?:제품|상품|전체))?', label: '뷰티·메이크업', categories: ['beauty', 'makeup'] },
  { words: '화장품(?:\\s*(?:전체))?', label: '뷰티', categories: ['beauty'] },
  { words: lotionWords, label: '로션', preference: LOTION_EXCLUSION },
  { words: FISH_WORDS, label: '생선', preference: FISH_EXCLUSION },
  { words: '차|티백', label: '차', preference: itemPrefix + '차', preciseBeverage: true },
  { words: '커피|원두', label: '커피', preference: itemPrefix + '커피', preciseBeverage: true },
].map(target => ({ ...target, match: new RegExp(`^(?:${target.words})$`) }));
const names = targets.map(target => target.words).join('|');
const word = `(?:${names})`;
const join = '(?:이랑|랑|이나|나|하고|또는|과|와|및|,)';
const separator = new RegExp(`\\s*${join}\\s*`);
const include = '(?:제외\\s*(?:를\\s*)?(?:취소|해제)(?:\\s*해\\s*(?:줘(?:요)?|주세요))?|포함해도\\s*(?:돼(?:요)?|됩니다)|다시\\s*넣어\\s*(?:줘(?:요)?|주세요))';
const requestEnding = '(?:줘(?:요)?|주세요|줄래(?:요)?|주면\\s*좋(?:겠어(?:요)?|아요)|달라(?:고|니까)?|달랬(?:어|어요)|다오)';
export const EXCLUDE_REQUEST = `(?:빼(?:\\s*(?:${requestEnding}|고))?|제외(?:\\s*해(?:\\s*${requestEnding})?|\\s*하고)?)(?!\\s*(?:취소|해제))`;
const exclude = EXCLUDE_REQUEST;
const negative = `(?:${exclude}|${DISLIKES})`;
const particle = '(?:만|도|은|는|을|를)?';
const end = '(?=$|[\\s,.!?])';
const command = new RegExp(`^(${word}(?:\\s*${join}\\s*${word})*)\\s*${particle}\\s*(?:(?:둘\\s*다|모두|전부)\\s*)?(?:(${include})|말고|${negative})${end}`);
const namedTarget = `^([^.!?\\n]{1,100}?)\\s*${particle}\\s*(?:(?:둘\\s*다|모두|전부)\\s*)?`;
const namedCommand = new RegExp(`${namedTarget}(?:(${include})|${exclude})${end}`);
const namedDislike = new RegExp(`${namedTarget}${DISLIKES}${end}`);
function catalogExclusion(text, generalTaste) {
  const commandMatch = namedCommand.exec(text);
  if (commandMatch) return commandMatch;
  const dislike = namedDislike.exec(text);
  // Full chat tries a catalog match after the condition parser handles known categories.
  return dislike && (generalTaste || fishName.test(normalizeName(dislike[1]))) ? dislike : null;
}
const recommendationTail = /^(?:(?:나머지(?:는|로)?|다른\s*(?:상품|제품|선물)(?:으로|을|로)?)\s*)?(?:추천(?:해\s*(?:줘(?:요)?|주세요))?|보여\s*(?:줘(?:요)?|주세요)|골라\s*(?:줘(?:요)?|주세요))[.!?]*$/;
const lotionCancellation = new RegExp(`(?<![가-힣])${lotionWords}\\s*${particle}\\s*${include}${end}`);
const reserved = new Set([
  ...ALLERGEN_NAMES, ...Object.values(CATEGORY_NAMES), '견과', '음식', '과일', '과자', '과자류', '간식', '와인', '차', '커피', '술', '꽃', '음료',
  '향수', '향', '향 제품', '꽃가루', '배송비', '배송료', '택배비', '단 것', '단 거', '단 건',
].map(name => normalizeName(name).replaceAll(' ', '')));
const vague = /^(?:이거|그거|저거|이 상품|그 상품|저 상품|이 제품|그 제품|추천 상품|상품|제품|선물)$/;

function exclusionText(text, state) {
  const normalized = text.normalize('NFKC').trim();
  const recipient = state?.recipients?.length === 1 ? state.recipients[0] : '';
  // Strip a subject only when it names the current recipient.
  if (recipient && normalized.startsWith(recipient)) {
    const suffix = normalized.slice(recipient.length);
    const subjectEnd = /^(?:께서는|은|는|이|가)?\s+/.exec(suffix);
    if (subjectEnd) return suffix.slice(subjectEnd[0].length);
  }
  return normalized;
}

export function hasProductExclusionCommand(text, state, generalTaste = false) {
  return Boolean(catalogExclusion(exclusionText(text, state), generalTaste));
}

export function unsupportedModelItemExclusion(state, patch, userText, products) {
  if (!Array.isArray(patch.preferences)) return null;
  const evidence = normalizeName(userText);
  return patch.preferences.find(value => {
    const term = itemExclusionTerm(value);
    if (!term || state.preferences.includes(value)) return false;
    const compactTerm = term.replaceAll(' ', '');
    const named = term === '생선' ? new RegExp(FISH_WORDS).test(evidence) : evidence.replaceAll(' ', '').includes(compactTerm);
    const target = resolveTarget(term, state, products, true);
    return !named || !target || target.reserved;
  }) ?? null;
}

export function retainProductExclusions(state, patch, text) {
  if (!patch.preferences) return patch;
  const kept = state.preferences.filter(value => !patch.preferences.includes(value) &&
    (itemExclusionTerm(value) || (value === LOTION_EXCLUSION && !lotionCancellation.test(text))));
  return kept.length ? { ...patch, preferences: [...patch.preferences, ...kept] } : patch;
}

function resolveTarget(name, state, products, preciseBeverage = false) {
  const fixed = targets.find(target => target.match.test(name));
  if (fixed?.preciseBeverage && !preciseBeverage) return { reserved: true };
  if (fixed) return fixed;
  const item = normalizeName(name);
  if (reserved.has(item.replaceAll(' ', '')) || /^먹는\s*(?:것|거|건|걸)$/.test(item) ||
      ALLERGEN_NAMES.some(allergen => item.startsWith(`${allergen} `) && /들어|함유|성분|포함/.test(item))) {
    return { reserved: true };
  }
  const preference = itemPrefix + item;
  if (!vague.test(item) && itemExclusionTerm(preference) &&
      (state.preferences.includes(preference) || products.some(product => matchesItem(product, item)))) {
    return { label: item, preference };
  }
  return null;
}

// Whole exclusion commands run without asking the model to infer a product category.
export function explicitProductExclusions(text, state, products, generalTaste = false, preciseBeverage = false) {
  const edits = new Map();
  let rest = exclusionText(text, state);
  while (rest) {
    const fixed = command.exec(rest);
    const match = fixed ?? (products && catalogExclusion(rest, generalTaste));
    if (!match) return null;
    const name = match[1].trim();
    const exact = resolveTarget(name, state, products ?? [], preciseBeverage);
    const matched = exact ? [exact] : (fixed ? name.split(separator) : name.split(/\s*(?:,|그리고)\s*|\s+(?:및|또는)\s+|(?:이랑|랑|이나|하고)\s+/))
      .map(part => resolveTarget(part, state, products ?? [], preciseBeverage));
    if (matched.some(target => target?.reserved)) return null;
    // An unclear taste should go through conversation understanding, not return a false
    // product-not-found message or publish a guessed exclusion.
    if (matched.some(target => !target) && !fixed && !namedCommand.test(rest)) return null;
    for (const target of matched) {
      if (!target && (name.trim().split(/\s+/).length > 3 || /\d+\s*(?:만|천|원)|예산|배송|주려고|선물로/.test(name))) return null;
      const label = target?.label ?? name;
      edits.set(label, { target, excluded: !match[2] });
    }
    rest = rest.slice(match[0].length).replace(/^[\s,.!?]+/, '').replace(/^(?:그리고|또)\s+/, '');
    if (recommendationTail.test(rest)) break;
  }
  if (!edits.size) return null;

  const unresolved = [...edits].find(([, edit]) => !edit.target);
  if (unresolved) return { patch: {}, message: `‘${unresolved[0]}’에 해당하는 상품을 확인하지 못했어요. 상품명을 조금 더 구체적으로 알려주세요.` };

  const categories = new Set(state.excluded_categories);
  const preferences = new Set(state.preferences);
  const removed = [], restored = [];
  for (const { target, excluded } of edits.values()) {
    (excluded ? removed : restored).push(target.label);
    for (const category of target.categories ?? []) {
      if (excluded) {
        categories.add(category);
        preferences.delete(`category:${category}`);
      } else categories.delete(category);
    }
    if (target.preference) {
      if (excluded) preferences.add(target.preference);
      else preferences.delete(target.preference);
    }
    if (excluded) for (const tag of conflictingItemPreferences(target.preference, [...preferences])) preferences.delete(tag);
  }
  const itemCount = [...preferences].filter(itemExclusionTerm).length;
  if (itemCount > 12 || preferences.size - itemCount > 12) return { patch: {}, message: '제외 조건을 더 추가하려면 선물 조건에서 기존 항목을 먼저 정리해주세요.' };
  return {
    patch: { excluded_categories: [...categories], preferences: [...preferences] },
    message: [
      removed.length && `${removed.join(', ')} 제외 조건을 적용했어요.`,
      restored.length && `${restored.join(', ')} 제외 조건을 해제했어요.`,
    ].filter(Boolean).join(' '),
  };
}
