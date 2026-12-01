import { CATEGORY_NAMES, RECIPIENT_CATEGORIES, recipientCategories as categoriesForRecipient } from '../../lib/catalog.mjs';
import { tagsForOccasion } from '../../lib/occasions.mjs';
import { categoryIconIds, type EngineProduct, type Gift } from './domain.ts';
export type { Gift } from './domain.ts';
export const categoryNames: Record<string, string> = CATEGORY_NAMES;
// Chat starters on the home screen (labels are sent as the first message).
export const categories = [
  { label: '생일', emoji: '🎂' }, { label: '결혼', emoji: '💍' }, { label: '졸업', emoji: '🎓' }, { label: '부모님', emoji: '🧡' },
  { label: '아이', emoji: '🧸' }, { label: '연인', emoji: '💝' }, { label: '직장', emoji: '💼' }, { label: '감사', emoji: '🏮' },
];
const iconCategories: readonly string[] = ['fruit', 'hangwa', 'nuts', 'tea', 'coffee', 'oil'];
export function giftFromProduct(p: EngineProduct): Gift {
  return {
    id: p.id, name: p.name.replace('가상 ', ''), category: categoryNames[p.category] ?? p.category,
    price: p.price_krw, description: p.description,
    icon: iconCategories.includes(p.category) || (categoryIconIds as readonly string[]).includes(p.category) ? (p.category as Gift['icon']) : 'gift',
    source: 'engine', image: p.image, rating: p.rating, ratingCount: p.rating_count, link: p.link,
    nameEn: p.name_en, demoFields: p.demo_fields,
    packaging: p.packaging === 'formal' ? '격식 있는 포장' : '기본 포장', arrival: p.arrival_date,
    ingredients: p.ingredients, sweetness: p.sweetness, brand: p.brand ?? undefined,
    allergensDeclared: p.allergens_declared, allergenInfoComplete: p.allergen_information_complete,
  };
}
const recipientCategories: Record<string, string[] | null> = { 전체: null, ...RECIPIENT_CATEGORIES };
export const rankingRecipientOptions = [...Object.keys(recipientCategories), '연인', '아이'];

// Category matches cover untagged catalog items and occasions without a dedicated tag.
const occasionCategories: Record<string, readonly string[]> = {
  생일: ['snack', 'beauty', 'jewelry', 'accessory', 'audio', 'toy', 'flower', 'coffee_tea', 'bag', 'watch'],
  명절: ['food', 'health', 'coffee_tea', 'kitchen', 'snack'],
  집들이: ['kitchen', 'decor', 'personal_care', 'coffee_tea', 'flower'],
  결혼: ['kitchen', 'decor', 'personal_care', 'jewelry', 'flower'],
  기념일: ['jewelry', 'watch', 'bag', 'accessory', 'beauty', 'flower', 'decor'],
  졸업: ['stationery', 'digital', 'audio', 'bag', 'watch', 'flower'],
  감사: ['coffee_tea', 'snack', 'food', 'flower', 'decor', 'health'],
  취업: ['stationery', 'watch', 'bag', 'accessory', 'digital', 'coffee_tea'],
  합격: ['snack', 'stationery', 'coffee_tea', 'flower', 'digital'],
  출산: ['toy', 'decor', 'personal_care', 'food'],
  병문안: ['food', 'coffee_tea', 'health'],
};
export const rankingOccasionOptions = ['전체', ...Object.keys(occasionCategories)];
// Review counts differ by orders of magnitude across categories (earphones dwarf tea),
// so each tab alternates categories, each ordered by its own review count.
function interleave(sorted: EngineProduct[], cats: string[] | null, limit = 100) {
  const groups: EngineProduct[][] = [];
  const slot = new Map<string, number>();
  for (const p of sorted) {
    if (cats && !cats.includes(p.category)) continue;
    if (!slot.has(p.category)) { slot.set(p.category, groups.length); groups.push([]); }
    groups[slot.get(p.category)!].push(p);
  }
  const out: EngineProduct[] = [];
  for (let i = 0; out.length < limit && groups.some(g => i < g.length); i++)
    for (const g of groups) if (i < g.length && out.length < limit) out.push(g[i]);
  return out;
}
// Amazon and Naver review counts sit on different scales (median about 1,500 vs 400), so each product
// is ranked by its review-count percentile within its own catalog. Both catalogs then compete evenly.
const catalogOf = (p: EngineProduct) => (p.id.startsWith('naver_') ? 'web' : 'amazon');
function byPopularity(products: EngineProduct[]): EngineProduct[] {
  const groups = new Map<string, EngineProduct[]>();
  for (const p of products) {
    const key = catalogOf(p);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(p);
  }
  const score = new Map<string, number>();
  for (const group of groups.values()) {
    group.sort((a, b) => (b.rating_count ?? 0) - (a.rating_count ?? 0) || a.id.localeCompare(b.id));
    group.forEach((p, i) => score.set(p.id, 1 - i / group.length));
  }
  return [...products].sort((a, b) => score.get(b.id)! - score.get(a.id)! || a.id.localeCompare(b.id));
}
export function rankGifts(products: EngineProduct[]): Record<string, Gift[]> {
  const sorted = byPopularity(products);
  return Object.fromEntries(Object.entries(recipientCategories).map(([label, cats]) => [label, interleave(sorted, cats).map(giftFromProduct)]));
}


// Search and filters apply to the full catalog before the display limit.
export function selectGifts(products: EngineProduct[], { recipient = '전체', occasion = '전체', search = '', filter = '전체', priceLimit = null, sort = '인기순' }: { recipient?: string; occasion?: string; search?: string; filter?: string; priceLimit?: number | null; sort?: string } = {}): Gift[] {
  const suited = categoriesForRecipient([recipient], { profiles: true });
  const occasionFallback = Object.hasOwn(occasionCategories, occasion) ? occasionCategories[occasion] : undefined;
  const occasionTags: string[] = tagsForOccasion(occasion);
  const query = search.trim().toLowerCase();
  const matching = products.filter(p =>
    (suited.size === 0 || suited.has(p.category)) &&
    (!occasionFallback || (occasionTags.length && p.occasions?.length
      ? occasionTags.some(tag => p.occasions?.includes(tag))
      : occasionFallback.includes(p.category))) &&
    (filter === '전체' || (categoryNames[p.category] ?? p.category) === filter) &&
    (priceLimit === null || p.price_krw <= priceLimit) &&
    [p.name, p.name_en ?? '', p.brand ?? ''].some(value => value.toLowerCase().includes(query)),
  );
  if (sort !== '인기순') return matching.sort((a, b) =>
    (sort === '낮은 가격순' ? a.price_krw - b.price_krw : b.price_krw - a.price_krw) || a.id.localeCompare(b.id),
  ).slice(0, 100).map(giftFromProduct);
  return interleave(byPopularity(matching), null).map(giftFromProduct);
}
