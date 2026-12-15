import {mentionedAllergens,tagAllergens} from './allergens.mjs';
import {FRAGRANCE_TAG,FRAGRANCE_NOTICE,isFragranceProduct} from './fragrance.mjs';
import {recipientCategories,recipientGender,recipientAge,profilePrior} from './catalog.mjs';
import {isGiftSet,productTypes,typeScore,giftFit,genderMismatch,genderLabel,genderLean,looksSweet,ageMismatch,occasionFit,occasionClash,recipientGiftFit,matchesRequestedGift} from './ranking.mjs';
import {contextualFeedbackWeights} from './feedback.mjs';
import {priceBand} from './price-bands.mjs';
import {extractableOccasionSource} from './occasions.mjs';
import {birthdayGiftHistory} from './birthday-gift-history.mjs';
import {LOTION_EXCLUSION,isLotionProduct,excludedItemTerms,excludesNamedItem} from '../baseline/src/vendor/product-exclusions.mjs';
// Catalog rows carry allergens tagged when the catalog was built. Edible items are also re-tagged from
// their names at request time, so a rule added later (e.g. mixed nuts → 땅콩) applies without a rebuild.
const edibleCategories=new Set(['food','snack','coffee_tea','health','liquor']);
const nameAllergenCache=new WeakMap();
export function productAllergens(product){
 const declared=product.allergens_declared??[];
 if(!edibleCategories.has(product.category))return declared;
 let tagged=nameAllergenCache.get(product);
 if(!tagged){tagged=tagAllergens(`${product.name??''} ${product.name_en??''}`);nameAllergenCache.set(product,tagged);}
 return tagged.length?[...new Set([...declared,...tagged])]:declared;
}
export const initial=()=>({occasion:null,recipients:[],quantity:null,same_product:null,budget:{amount_krw:null,scope:null,shipping_included:null},preferences:[],excluded_categories:[],excluded_ingredients:[],brand:null,delivery_by:null,packaging:null});
export function apply(state,patch){const next=structuredClone(state); for(const [k,v] of Object.entries(patch))next[k]=k==='budget'?{...next[k],...v}:v;return next}
export function differences(a,b,path=''){return Object.keys(b).flatMap(k=>{const p=path?`${path}.${k}`:k;return b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])?differences(a[k],b[k],p):JSON.stringify(a[k])!==JSON.stringify(b[k])?[{field:p,before:a[k],after:b[k]}]:[]})}
// A single ranking path is shared by normal and hypothetical recommendations.
export function budgetCost(product, state) {
 const unit = product.price_krw + (state.budget.shipping_included ? product.shipping_fee_per_set_krw : 0);
 return state.budget.scope === 'total' ? unit * (state.quantity || 1) : unit;
}
export const ALLERGY_NOTICE='상품명 기준으로 알레르기 성분을 추정했어요. 구매 전 성분표를 꼭 확인해 주세요.';
// Category-relative popularity, then absolute review count (so leaders of small categories do not tie on price).
export const morePopular=(a,b)=>a.popularity-b.popularity||(a.rating_count||0)-(b.rating_count||0);
// giftAware: recipient profiles, gender-labelled items filtered, gift sets up and pantry/device parts down.
export const APP_RANKING = Object.freeze({ preferBudgetRange: true, preferHolidaySets: true, giftAware: true, contextualFeedback: true, strictGiftPreferences: true });
const practicalGiftCategories = new Set(['kitchen','stationery','personal_care','digital']);
// Card feedback (👍/👎 on recommended products): each category moves by likes − dislikes, capped at ±2,
// and a product marked unhelpful sinks by 5 so it is not offered again. Filters and budget still apply first.
export function feedbackWeights(products, feedback) {
 const categoryOf=new Map(products.map(p=>[p.id,p.category]));
 const categories={};
 const tally=(ids,step)=>{for(const id of ids??[]){const c=categoryOf.get(id);if(c)categories[c]=(categories[c]??0)+step;}};
 tally(feedback?.liked,1);tally(feedback?.disliked,-1);
 for(const c of Object.keys(categories)){categories[c]=Math.max(-2,Math.min(2,categories[c]));if(!categories[c])delete categories[c];}
 return {categories,disliked:new Set(feedback?.disliked??[])};
}
// Recipient memory sent by the app (lib/memory.mjs validates it at the API edge): remembered category
// tastes with confidence above 0.5 (evidence leaning their way) move a category by polarity × 2 (capped at ±2) and a product given to this
// person within the past year by −3. Memory is its own sort key: after tastes stated in this chat, holiday
// sets and the budget band, before the generic priors summed in `score` (group, profile, gift-set fit), so a
// remembered taste beats a guess but never a stated wish. Without memory the order is unchanged.
export function memoryWeights(memory, preferences = []) {
 const categories=new Map(), types=new Map();
 for(const fact of memory?.facts??[]){
  if(fact.kind!=='preference'||preferences.includes(fact.value))continue;
  const weights=fact.value.startsWith('category:')?categories:fact.value.startsWith('type:')?types:null;
  if(!weights)continue;
  const step=fact.confidence>0.5?2:0;
  if(!step)continue;
  const key=weights===categories?fact.value.slice(9):fact.value;
  const old=weights.get(key)??{weight:0,source:null,step:0};
  weights.set(key,{weight:Math.max(-2,Math.min(2,old.weight+fact.polarity*step)),source:step>old.step?fact.source_type:old.source,step:Math.max(step,old.step)});
 }
 return {categories,types,given:new Set(memory?.given??[])};
}
export function rankProducts(products, s, { preferBudgetRange = false, preferHolidaySets = false, feedback = null, giftAware = false, contextualFeedback = false, strictGiftPreferences = false, memory = null } = {}) {
 const remembered=memory?memoryWeights(memory,s.preferences):null;
 // App ranking: an item above the usual range for this relationship sinks a little and says so.
 const band=giftAware?priceBand(s.recipients,s.occasion):null;
 const suited=recipientCategories(s.recipients,{profiles:giftAware,preferences:s.preferences});
 const gender=giftAware?recipientGender(s.recipients,s.preferences):null;
 const age=giftAware?recipientAge(s.recipients,s.preferences):null;
 const learned=contextualFeedback?{categories:{},disliked:new Set()}:feedbackWeights(products,feedback);
 const useFeedback=Object.keys(learned.categories).length>0||learned.disliked.size>0;
 const scopedWeights=contextualFeedback?contextualFeedbackWeights(products,s,feedback):null;
 const leader=new Map();
 for (const product of products) {
  leader.set(product.category, Math.max(leader.get(product.category) ?? 0, product.rating_count ?? 0));
 }
 if(s.budget.scope==='total'&&!s.quantity)return {status:'needs_clarification',message:'총 몇 세트가 필요한가요?',items:[]};
 if(s.quantity>1&&s.same_product!==true)return {status:'needs_clarification',message:'모두 같은 상품으로 보낼까요?',items:[]};

 const quantity=s.quantity||1;
 const cap=s.budget.amount_krw;
 const preferredMinimum=preferBudgetRange&&cap!==null?Math.ceil(cap*2/3):null;
 const holiday=preferHolidaySets&&/^(명절|설날|추석|한가위|설)$/.test(s.occasion??'');
 const excludedItems=excludedItemTerms(s.preferences);
 const ranked=[];
 for (const product of products) {
  if(strictGiftPreferences&&!matchesRequestedGift(product,s))continue;
  if (s.excluded_categories.includes(product.category)
   || (s.brand && product.brand!==s.brand)
   || (s.packaging && product.packaging!==s.packaging)
   || (s.delivery_by && !(product.arrival_date<=s.delivery_by))
   || !(product.stock_sets>=quantity)
   || productAllergens(product).some(allergen=>s.excluded_ingredients.includes(allergen))
   || (s.preferences.includes(FRAGRANCE_TAG) && isFragranceProduct(product))
   || (s.preferences.includes(LOTION_EXCLUSION) && isLotionProduct(product))
   || excludesNamedItem(product,excludedItems)
   || (s.preferences.includes('avoid_wine') && product.category==='liquor' && /와인|포도주|\bwine\b/i.test(`${product.name} ${product.name_en??''}`))
   || genderMismatch(product,gender)
   || ageMismatch(product,age)
   // No alcohol for children or teenagers, even when asked.
   || (giftAware && (age==='child'||age==='teen') && product.category==='liquor')
   // App ranking: parts, pantry staples and appliances are not offered as gifts at all.
   || (giftAware && giftFit(product)<0)) continue;

  const cost=budgetCost(product,s);
  if (cap!==null && cost>cap) continue;
  const feedbackScore=contextualFeedback?(scopedWeights.get(product.id)??0):useFeedback?(learned.categories[product.category]??0)+(learned.disliked.has(product.id)?-5:0):0;
  const explicitScore=(contextualFeedback?0:feedbackScore)+typeScore(product,s)+s.preferences.reduce((score,preference)=>{
   if (preference===`category:${product.category}`) return score+3;
   if (preference==='practical' && practicalGiftCategories.has(product.category)) return score+2;
   // "단 거 싫어하셔" means avoid sweets, not "give groceries": the app ranking only sinks sweet items.
   if (giftAware && ['unsweetened','less_sweet'].includes(preference)) return score-(looksSweet(product)?2:0);
   if (preference==='unsweetened' && product.sweetness==='unsweetened') return score+2;
   if (preference==='less_sweet') return score+({unsweetened:2,naturally_sweet:1}[product.sweetness]??0);
   return score;
  },0);
  const budgetTier=preferredMinimum!==null&&cost>=preferredMinimum?1:0;
  // Gender/age prior: a rough first guess; stated tastes in explicitScore outrank it. For a child of unknown
  // gender, items labelled for one gender sink a little so the first picks are not split between boys and girls.
  const lean=giftAware&&(age==='child'||age==='teen')?genderLean(product):null;
  const profileScore=giftAware?profilePrior(product.category,gender,age)+(lean&&gender?(lean===gender?1:-1):0)-(age==='child'&&!gender&&lean?1:0):0;
  const typeTaste=remembered?.types.size ? productTypes(product).reverse().map(type=>remembered.types.get(type)).find(Boolean) : null;
  const taste=typeTaste??remembered?.categories.get(product.category),given=remembered?.given.has(product.id)??false;
  const memoryScore=(taste?.weight??0)-(given?3:0);
  const overBand=band!==null&&cost>band.max;
  const score=explicitScore-(overBand?1:0)+(suited.has(product.category)?1:0)+profileScore+(giftAware?giftFit(product)+recipientGiftFit(product,s,age)+(occasionFit(product,s.occasion)?1:0)-(occasionClash(product,s.occasion)?2:0):0);
  const holidaySet=holiday&&isGiftSet(product)?1:0;
  ranked.push({explicitScore,memoryScore,holidaySet,budgetTier,feedbackScore,occasionMatch:occasionFit(product,s.occasion)?1:0,item:{
   ...product,
   popularity:(product.rating_count??0)/(leader.get(product.category)||1),
   total:quantity*(product.price_krw+(s.budget.shipping_included?product.shipping_fee_per_set_krw:0)),
   score,
   ...(feedbackScore?{feedback_score:feedbackScore}:{}),
   ...(taste?.weight>0?{memory_source:taste.source}:{}),
   ...(given?{recently_given:true}:{}),
   ...(overBand?{over_band:true}:{}),
  }});
 }
 // Explicit tastes remain meaningful even when matching products cost less than the preferred range.
 const hasContextualVotes=contextualFeedback&&ranked.some(row=>row.feedbackScore!==0);
 ranked.sort((a,b)=>((preferBudgetRange||holiday||remembered) ? b.explicitScore-a.explicitScore : 0)
  ||b.holidaySet-a.holidaySet||b.budgetTier-a.budgetTier||b.memoryScore-a.memoryScore||b.item.score-a.item.score
  ||(hasContextualVotes?b.occasionMatch-a.occasionMatch:0)
  ||(contextualFeedback?b.feedbackScore-a.feedbackScore:0)
  ||morePopular(b.item,a.item)||a.item.price_krw-b.item.price_krw||a.item.id.localeCompare(b.item.id));
 const items=ranked.map(row=>row.item);
 const fragranceNotice=s.preferences.includes(FRAGRANCE_TAG)?FRAGRANCE_NOTICE:null;
 const notice=[s.excluded_ingredients.length?ALLERGY_NOTICE:null,fragranceNotice].filter(Boolean).join(' ')||null;
 return {status:items.length?'ready':'no_match',message:items.length?`현재 조건에 맞는 상품을 골랐어요.${notice?` ${notice}`:''}`:strictGiftPreferences&&s.preferences.some(p=>p.startsWith('category:')||p.startsWith('type:'))?'현재 조건과 요청한 상품 종류에 맞는 후보를 찾지 못했어요. 예산이나 상품 종류를 바꿔볼까요?':`조건에 맞는 상품이 없어요. 예산이나 제외 조건을 조정해 주세요.${fragranceNotice?` ${notice}`:''}`,notice,items};
}
// App ranking shows at most two picks of one category in the top three, unless the giver asked for
// a kind of gift in this chat. A remembered or guessed taste then leads the list without filling it.
/** @template T @param {T[]} items @param {any} state @param {any} ranking @param {number} [count] @returns {T[]} */
export function diverseTop(items, state, ranking, count = 3) {
 if (!ranking?.giftAware || state.preferences.some(p => p.startsWith('category:') || p.startsWith('type:'))) return items.slice(0, count);
 /** @type {T[]} */ const picked = []; /** @type {T[]} */ const skipped = []; const perCategory = new Map();
 for (const item of items) {
  if (picked.length === count) break;
  const n = perCategory.get(item.category) ?? 0;
  if (n >= 2) { skipped.push(item); continue; }
  perCategory.set(item.category, n + 1); picked.push(item);
 }
 return picked.length < count ? [...picked, ...skipped.slice(0, count - picked.length)] : picked;
}
export function recommend(products, state, ranking) {
 const result = rankProducts(products, state, ranking);
 const standard = {...result, items:diverseTop(result.items, state, ranking)};
 const {recipient, occasion, product} = birthdayGiftHistory;
 const budget = state.budget.amount_krw;
 if (!ranking?.includeBirthdayGiftHistory || budget === null || budget < 100000 ||
     state.recipients.length !== 1 || state.recipients[0] !== recipient || state.occasion !== occasion ||
     state.delivery_by || state.excluded_categories.includes(product.category)) return standard;

 // The example is eligible from ₩100,000. Its actual price still appears on the card,
 // and other items and budget comparisons continue to use the original ceiling.
 const cost = budgetCost(product, state);
 const overBudget = cost > budget;
 const [item] = rankProducts([product], {
  ...state, budget:{...state.budget, amount_krw:Math.max(budget, cost)},
 }, {...ranking, strictGiftPreferences:false}).items;
 if (!item) return standard;
 const items = result.items.filter(candidate => candidate.id !== product.id).slice(0, 2);
 return {
  ...result, status:'ready',
  items:[...items, {...item, birthday_gift_history:true, ...(overBudget ? {over_budget:true} : {})}],
  message:[
   items.length && '예산에 맞는 상품을 골랐어요.',
   overBudget ? '작년 선물 기록에서 고른 상품은 예산을 초과하는 참고 후보예요.' : '작년 선물 기록을 추천에 반영했어요.',
   result.notice,
  ].filter(Boolean).join(' '),
 };
}
const nums={'한':1,'두':2,'세':3,'네':4,'다섯':5,'네 집':4};
const CATEGORY_WORDS=[['food',/과일|식품|기름|오일/],['coffee_tea',/커피|홍차|녹차|전통차|차로|차를|차\s*(?:좋아|선호)/],['snack',/과자|간식|초콜릿|쿠키|한과/],['beauty',/향수|화장품|스킨케어|로션/],['makeup',/메이크업|립스틱|섀도/],['fitness',/운동|헬스|요가|피트니스/],['audio',/이어폰|헤드폰|스피커|음악/],['jewelry',/주얼리|목걸이|팔찌|귀걸이|반지/],['watch',/시계/],['bag',/가방|백팩/],['accessory',/지갑|선글라스/],['toy',/장난감|완구|인형|레고/],['health',/건강|영양제|홍삼/],['kitchen',/주방|요리/],['decor',/인테리어|장식|향초|무드등/],['personal_care',/면도기|드라이기/],['flower',/꽃다발|꽃바구니|생화|화분|(?<![가-힣])꽃(?=$|\s|[을이은는도과으,.!?])/],['stationery',/문구|필기구|볼펜|만년필|(?<![가-힣])펜(?=$|\s|[을이은는도과으,.!?])/],['digital',/전자기기|디지털기기|카메라|보조배터리/],['liquor',/전통주|와인(?!잔|글라스)|주류|막걸리|(?<![가-힣])술(?=$|\s|[을이은는도과,.!?]|선물|세트)/]];
export function extract(text,state){const p={},questions=[];let recognized=false;const set=(k,v)=>{p[k]=v;recognized=true};
 if(/추석|설(?:날|\s|$)/.test(text))set('occasion',text.includes('추석')?'추석':'설');
 else {
  const occasions=new Set(Array.from(text.matchAll(/(명절|생일)(?=\s*(?:선물|$))/g),match=>match[1]));
  // The other occasions of the catalog (병문안, 송별, 프러포즈 …), whole words only, from the table in occasions.mjs.
  for(const match of text.matchAll(new RegExp(`(?<![가-힣])(${extractableOccasionSource()})(?=\\s*(?:선물|$))`,'g')))occasions.add(match[1].replace(/\s+/g,''));
  if(occasions.size===1)set('occasion',[...occasions][0]);
 }
 text=text.replaceAll('엄마','어머니').replaceAll('아빠','아버지');
 const rs=['부모님','어머니','아버지','처가','교수님','직장 상사','동료','친구','동창'].filter(x=>text.includes(x));if(rs.length)set('recipients',/에도/.test(text)?[...new Set([...state.recipients,...rs])]:rs);
 const qm=text.match(/(다섯|한|두|세|네|\d+)\s*(?:세트|집)/);if(qm)set('quantity',nums[qm[1]]||Number(qm[1]));
 if(/같은|동일/.test(text))set('same_product',true);
 if(/서로 다른/.test(text))set('same_product',false);
 const money=[...text.matchAll(/(\d+(?:\.\d+)?)\s*(만\s*원|천\s*원|원)/g)];
 if(money.length){const m=money.at(-1);set('budget',{amount_krw:Math.round(Number(m[1])*(m[2].includes('만')?10000:m[2].includes('천')?1000:1)),scope:/합쳐|총|전체/.test(text)?'total':/세트당/.test(text)?'per_set':state.budget.scope||'per_set'});}
 if(/배송비 포함/.test(text)){p.budget={...p.budget,shipping_included:true};recognized=true}
 if(/상품값|배송비는.*빼/.test(text)){p.budget={...p.budget,shipping_included:false};recognized=true}
 if(/저렴/.test(text)&&!money.length)questions.push('원하는 새 예산 상한을 알려주세요.');
 if(/단맛 없는|달지|단 건|덜 단/.test(text))set('preferences',[...new Set([...state.preferences,/단맛 없는/.test(text)?'unsweetened':'less_sweet'])]);
 if(/차\s*(한|세트)|차로/.test(text))set('preferences',[...new Set([...(p.preferences||state.preferences),'category:coffee_tea'])]);
 // Apply exclusion verbs within their clause, not to every category in the message.
 const clauses=text.split(/[.,!?;\n]+|(?:그리고|하지만)|(?:하고|지만|고)\s+/).filter(Boolean);
 for(const clause of clauses){
  const removal=/빼|제외|포함해도/.test(clause);
  // "향수 알레르기" names what to avoid, not a taste: drop allergy phrases before reading categories.
  const scan=clause.replace(/[가-힣]+\s*알레르기/g,'');
  for(const [cat,re] of CATEGORY_WORDS){if(!re.test(scan))continue;
   if(removal){const arr=p.excluded_categories||[...state.excluded_categories];set('excluded_categories',/포함해도/.test(clause)?arr.filter(x=>x!==cat):[...new Set([...arr,cat])]);}
   else if(!/좋아하지|선호하지|안\s*좋아|싫/.test(clause)){const typed=cat==='coffee_tea'?[...(/커피/.test(clause)?['type:coffee']:[]),...(/홍차|녹차|전통차|차로|차를|차\s*(?:좋아|선호)/.test(clause)?['type:tea']:[])]:[];set('preferences',[...new Set([...(p.preferences||state.preferences),`category:${cat}`,...typed])]);}}
  // Nuts are an ingredient exclusion in this catalog, not a product category.
  if(/견과/.test(clause)&&removal){const current=p.excluded_ingredients||state.excluded_ingredients;set('excluded_ingredients',/포함해도/.test(clause)?current.filter(x=>x!=='견과류'):[...new Set([...current,'견과류'])]);}
 }
 if(/알레르기|피해야/.test(text)){
  // Non-food allergies the catalog can honour: pollen excludes flowers, fragrance turns on the scent filter.
  const denied=/알레르기[는가]?\s*없/.test(text);
  const pollen=!denied&&/꽃가루/.test(text),scent=!denied&&/향료|향수|인공\s*향|(?<![가-힣])향\s*알레르기/.test(text);
  if(pollen)set('excluded_categories',[...new Set([...(p.excluded_categories||state.excluded_categories),'flower'])]);
  if(scent)set('preferences',[...new Set([...(p.preferences||state.preferences),FRAGRANCE_TAG])]);
  const ingredients=mentionedAllergens(text);if(ingredients.length)set('excluded_ingredients',[...new Set([...(p.excluded_ingredients||state.excluded_ingredients),...ingredients])]);else if(!pollen&&!scent)questions.push('피해야 할 성분을 알려주세요.');}
 if(/가상브랜드\d+/.test(text))set('brand',text.match(/가상브랜드\d+/)[0]);if(/브랜드.*상관없/.test(text))set('brand',null);
 if(/격식/.test(text))set('packaging','formal');
 const date=text.match(/(\d{4})\s*(?:년|-)\s*(\d{1,2})\s*(?:월|-)\s*(\d{1,2})/);if(date)set('delivery_by',`${date[1]}-${date[2].padStart(2,'0')}-${date[3].padStart(2,'0')}`);else if(/전날|내일|까지.*(와야|받)|명절 전/.test(text))questions.push('수령 마감일을 2026-09-21처럼 알려주세요.');
 if(!recognized&&!questions.length)questions.push('이 데모는 정해진 표현을 처리해요. 예: “상품값 5만 원 이하”, “견과류는 빼줘”.');
 return {patch:p,questions};
}
