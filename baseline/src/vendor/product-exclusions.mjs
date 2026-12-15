import { ALLERGEN_NAMES } from './allergens.mjs';
import { CATEGORY_NAMES } from './catalog.mjs';

export const LOTION_EXCLUSION = 'avoid_lotion';
const itemPrefix = 'avoid_item:';
export const FISH_EXCLUSION = itemPrefix + '생선';
export const FISH_WORDS = '생선(?:류)?|어류';
export const DISLIKES = '(?:싫어(?:하(?:셔(?:서|요)?|세요|십니다|시(?:고|는데|면|며)|신(?:데|다(?:고)?)|는(?:데|다고)?|니까|면|니|고|다|면서|셨(?:어요|어))|한다(?:고)?|해(?:서|요)?)?|싫(?:다|어요|습니다)|(?:별로\\s*)?안\\s*좋아(?:하셔(?:서|요)?|하세요|해(?:서|요)?|한다(?:고)?)?|(?:안|못)\\s*(?:드셔(?:서|요)?|드세요|드신다|먹어(?:서|요)?|먹는다)|(?:별로\\s*)?좋아하지(?:는)?\\s*않(?:으셔(?:서|요)?|으세요|아요|아|는다|습니다)|별로(?:예요|에요|야)?)';
export const LIKES = '(?:좋아(?:하(?:셔(?:서|요)?|세요|십니다|시(?:고|는데|며)|신(?:데|다(?:고)?)|는(?:데|다고)?|니까|고|다)|한다(?:고)?|해(?:서|요)?|함)?|좋(?:다|습니다|아요|겠어(?:요)?)|선호(?:하셔(?:서|요)?|하세요|한다(?:고)?|해(?:서|요)?)?)';

const normalizeName = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const fishName = /생선|어류|굴비|참조기|부세조기|(?:^|\s)조기(?:$|\s)|고등어|갈치|옥돔|참돔|민어|연어|광어|가자미|도다리|삼치|참치|황태|명태|북어|동태|코다리|대구살|대구포|가다랑어|장어|멸치|꽁치|정어리|(?:^|\s)(?:fish|salmon|tuna|mackerel|pollock|cod|sardines?|anchovies?|trout|eel|croaker|flounder|halibut)(?:$|\s)/;

export function isFishProduct(product) {
  return ['food', 'snack'].includes(product.category) && fishName.test(normalizeName(`${product.name ?? ''} ${product.name_en ?? ''}`));
}

export function itemExclusionTerm(value) {
  if (typeof value !== 'string' || !value.startsWith(itemPrefix)) return null;
  const term = value.slice(itemPrefix.length);
  return term.length >= 2 && term.length <= 64 && term === normalizeName(term) ? term : null;
}

function matchesItem(product, term) {
  if (/^(?:생선(?:류)?|어류)$/.test(term)) return isFishProduct(product);
  return [product.name, product.name_en].some(name => {
    const title = normalizeName(name ?? '');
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
].map(target => ({ ...target, match: new RegExp(`^(?:${target.words})$`) }));
const names = targets.map(target => target.words).join('|');
const word = `(?:${names})`;
const join = '(?:이랑|랑|이나|나|하고|또는|과|와|및|,)';
const separator = new RegExp(`\\s*${join}\\s*`);
const include = '(?:제외\\s*(?:를\\s*)?(?:취소|해제)(?:\\s*해\\s*(?:줘(?:요)?|주세요))?|포함해도\\s*(?:돼(?:요)?|됩니다)|다시\\s*넣어\\s*(?:줘(?:요)?|주세요))';
const exclude = '(?:빼(?:\\s*(?:줘(?:요)?|주세요|고))?|제외(?:\\s*해(?:\\s*(?:줘(?:요)?|주세요))?|\\s*하고)?)';
const negative = `(?:${exclude}|${DISLIKES})`;
const particle = '(?:만|도|은|는|을|를)?';
const end = '(?=$|[\\s,.!?])';
const command = new RegExp(`^(${word}(?:\\s*${join}\\s*${word})*)\\s*${particle}\\s*(?:(?:둘\\s*다|모두|전부)\\s*)?(?:(${include})|말고|${negative})${end}`);
const namedTarget = `^([^.!?\\n]{1,100}?)\\s*${particle}\\s*(?:(?:둘\\s*다|모두|전부)\\s*)?`;
const namedCommand = new RegExp(`${namedTarget}(?:(${include})|${exclude})${end}`);
const namedDislike = new RegExp(`${namedTarget}${DISLIKES}${end}`);
function catalogExclusion(text) {
  const commandMatch = namedCommand.exec(text);
  if (commandMatch) return commandMatch;
  const dislike = namedDislike.exec(text);
  // Keep general taste statements in the condition parser. Named fish can be excluded
  // separately from the whole fish group.
  return dislike && fishName.test(normalizeName(dislike[1])) ? dislike : null;
}
const recommendationTail = /^(?:(?:나머지(?:는|로)?|다른\s*(?:상품|제품|선물)(?:으로|을|로)?)\s*)?(?:추천(?:해\s*(?:줘(?:요)?|주세요))?|보여\s*(?:줘(?:요)?|주세요)|골라\s*(?:줘(?:요)?|주세요))[.!?]*$/;
const lotionCancellation = new RegExp(`(?<![가-힣])${lotionWords}\\s*${particle}\\s*${include}${end}`);
const reserved = new Set([
  ...ALLERGEN_NAMES, ...Object.values(CATEGORY_NAMES), '견과', '음식', '과일', '과자', '과자류', '간식', '와인', '차', '커피', '술', '꽃', '음료',
  '향수', '향', '향 제품', '꽃가루', '배송비', '배송료', '택배비', '단 것', '단 거', '단 건',
].map(normalizeName));
const vague = /^(?:이거|그거|저거|이 상품|그 상품|저 상품|이 제품|그 제품|추천 상품|상품|제품|선물)$/;

export function hasProductExclusionCommand(text) {
  return Boolean(catalogExclusion(text.normalize('NFKC').trim()));
}

export function retainProductExclusions(state, patch, text) {
  if (!patch.preferences) return patch;
  const kept = state.preferences.filter(value => !patch.preferences.includes(value) &&
    (itemExclusionTerm(value) || (value === LOTION_EXCLUSION && !lotionCancellation.test(text))));
  return kept.length ? { ...patch, preferences: [...patch.preferences, ...kept] } : patch;
}

function resolveTarget(name, state, products) {
  const fixed = targets.find(target => target.match.test(name));
  if (fixed) return fixed;
  const item = normalizeName(name);
  if (reserved.has(item) || /^먹는\s*(?:것|거|건|걸)$/.test(item) ||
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
export function explicitProductExclusions(text, state, products) {
  const edits = new Map();
  let rest = text.normalize('NFKC').trim();
  while (rest) {
    const fixed = command.exec(rest);
    const match = fixed ?? (products && catalogExclusion(rest));
    if (!match) return null;
    const name = match[1].trim();
    const exact = resolveTarget(name, state, products ?? []);
    const matched = exact ? [exact] : (fixed ? name.split(separator) : name.split(/\s*(?:,|그리고)\s*|\s+(?:및|또는)\s+|(?:이랑|랑|이나|하고)\s+/))
      .map(part => resolveTarget(part, state, products ?? []));
    if (matched.some(target => target?.reserved)) return null;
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
    if (excluded && target.preference === FISH_EXCLUSION) preferences.delete('type:fish');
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
