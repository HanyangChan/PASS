import { CATEGORY_NAMES } from '../../../lib/catalog.mjs';
import { normalizeConditions } from '../../../lib/condition-compat.mjs';
import { validateState } from '../../../lib/llm.mjs';
import { itemExclusionTerm } from '../../../baseline/src/vendor/product-exclusions.mjs';
import type { Conditions } from '../domain.ts';
const categoryNames: Record<string, string> = CATEGORY_NAMES;
const special: Record<string, string> = { 'type:tea': '차 선호', 'type:coffee': '커피 선호', 'type:writing': '필기구 선호', 'type:bouquet': '꽃다발 선호', 'type:fish': '생선 선호', 'type:meat': '육류 선호', 'type:beef': '소고기 선호', less_sweet: '덜 달게', unsweetened: '단맛 없이', practical: '실용적인 선물 선호', avoid_fragrance: '향 제품 제외', avoid_wine: '와인 제외', avoid_lotion: '로션 제외', 'gender:male': '남성', 'gender:female': '여성', 'age:child': '어린이', 'age:teen': '청소년', 'age:adult': '성인', 'age:elder': '어르신', formal: '격식 있는 포장', basic: '기본 포장' };
const aliases: Record<string, string> = { 차: 'tea', 커피: 'coffee', 과일: 'fruit', 한과: 'hangwa', 견과류: 'nuts', 식용유: 'oil' };
export function conditionLabel(value: string): string {
  const item = itemExclusionTerm(value);
  if (item) return `${item} 제외`;
  if (value.startsWith('category:')) return categoryNames[value.slice(9)] ?? value;
  return special[value] ?? categoryNames[value] ?? value;
}
export function conditionValue(value: string, field: string): string {
  if (field === 'preferences' && ['차', '커피'].includes(value)) return value === '차' ? 'type:tea' : 'type:coffee';
  if (field === 'preferences' || field === 'excluded_categories') {
    const category = Object.entries(CATEGORY_NAMES).find(([, label]) => label === value)?.[0] ?? aliases[value];
    if (category) return field === 'preferences' ? `category:${category}` : category;
  }
  return Object.entries(special).find(([, label]) => label === value)?.[0] ?? value;
}
export function normalizeEditedConditions(conditions: Conditions): { state: Conditions; notices: string[] } {
  const normalized = normalizeConditions(conditions);
  validateState(normalized.state);
  return normalized;
}
