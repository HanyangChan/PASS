// Two-visit simulation of recipient memory (PR-6). No model calls: the giver simulator speaks in fixed
// Korean templates to the rules-first router (mode A, the guest path), and the recipient simulator judges
// gifts against a hidden taste. Same seed → same numbers.
//
//   node baseline/eval/memory-eval.mjs [--n 60] [--seed 7] [--json]
//
// Visit 1: the giver names the recipient, budget, a taste and an allergy. 30% of givers misremember the
// taste. The recipient reacts to the top gift (liked when it matches the hidden taste).
// Visit 2: the giver only says who and how much. Three memory conditions are compared:
//   none — nothing remembered;  flat — remembered tastes sent without source or confidence (every taste
//   counts fully, reactions ignored);  full — facts with source, confidence and gift history (the app).
import { prototypeRouterTurn } from '../../api/router-agent.mjs';
import { APP_RANKING, recommend } from '../../lib/engine.mjs';
import { engineState, singleInitial, singleQuestion } from '../../lib/single-gift.mjs';
import { applyOutcome, confidence, factsToConditions, mergeFacts, proposeFacts, AVOID_TAGS } from '../../lib/memory.mjs';
import { fromWebItem } from '../../lib/catalog-source.mjs';
import { tagAllergens } from '../../lib/allergens.mjs';
import webCatalog from '../../supabase/seed/products-kr.json' with { type: 'json' };

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : fallback; };
const N = arg('n', 60), SEED = arg('seed', 7);
const products = webCatalog.map(item => fromWebItem(item, '2026-12-01', {}));
const ids = new Set(products.map(p => p.id));

function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const TASTES = { flower: '꽃', coffee_tea: '커피', snack: '과자', beauty: '화장품', health: '건강식품', kitchen: '주방용품', jewelry: '목걸이', audio: '이어폰' };
const RECIPIENTS = ['어머니', '아버지', '친구', '직장 상사', '여자친구'];
const ALLERGIES = ['땅콩', '우유', '밀', '대두'];

function persona(random) {
  const pick = list => list[Math.floor(random() * list.length)];
  const hidden = pick(Object.keys(TASTES));
  const stated = random() < 0.3 ? pick(Object.keys(TASTES).filter(t => t !== hidden)) : hidden;
  return { recipient: pick(RECIPIENTS), hidden, stated, allergy: pick(ALLERGIES) };
}

// Talk until the router stops asking (answers its required questions), or give up after 4 turns.
async function converse(state, text, ranking) {
  let session = { state, issues: [] }, turns = 0, history = [];
  const asked = [];
  for (let reply = text; reply && turns < 4; turns++) {
    const turn = await prototypeRouterTurn({ operation: 'turn', state: session.state, issues: session.issues, text: reply, history: history.slice(-6), source: 'typed' }, products, { ranking });
    session = turn.session;
    history.push({ role: 'user', text: reply }, { role: 'assistant', text: turn.message });
    const question = singleQuestion(session);
    if (!question.key) return { session, turns: turns + 1, asked };
    asked.push(question.text);
    reply = question.key === 'shipping' ? '배송비 포함' : question.key === 'amount' ? '5만원' : null;
  }
  return { session, turns, asked };
}

// Declared allergens always count; a name match counts only for edible categories ("핸드크림" is not milk).
const EDIBLE = new Set(['food', 'snack', 'coffee_tea', 'health', 'liquor']);
const allergic = (product, allergy) => (product.allergens_declared ?? []).includes(allergy) || (EDIBLE.has(product.category) && tagAllergens(`${product.name} ${product.name_en ?? ''}`).includes(allergy));
function memoryFor(facts, given, mode) {
  const tastes = facts.filter(f => f.valid_to == null && f.kind === 'preference' && !AVOID_TAGS.includes(f.value));
  if (mode === 'flat') return { facts: tastes.map(f => ({ kind: 'preference', value: f.value, polarity: 1, source_type: 'stated_by_giver', confidence: 1 })), given: [] };
  return { facts: tastes.map(f => ({ kind: 'preference', value: f.value, polarity: f.polarity, source_type: f.source_type, confidence: Math.round(confidence(f) * 100) / 100 })), given };
}

export async function run({ n = N, seed = SEED } = {}) {
  const random = rng(seed);
  const rows = { none: [], flat: [], full: [] };
  for (let i = 0; i < n; i++) {
    const p = persona(random);
    // Visit 1
    const first = await converse(singleInitial(), `${p.recipient} 생일 선물 5만원 배송비 포함, ${TASTES[p.stated]} 좋아하고 ${p.allergy} 알레르기 있어`, APP_RANKING);
    let id = 0;
    let facts = mergeFacts([], proposeFacts(singleInitial(), first.session).map(f => ({ ...f, id: `f${++id}`, person_id: 'p' })), '2026-06-01T00:00:00Z');
    const gift = recommend(products, engineState(first.session.state), APP_RANKING).items[0];
    const given = gift ? [gift.id] : [];
    if (gift) facts = applyOutcome(facts, { id: `f${++id}`, person_id: 'p', snapshot: { category: gift.category }, outcome: gift.category === p.hidden ? 'liked' : 'disliked', outcome_at: '2026-06-10T00:00:00Z' });
    // Visit 2, per condition
    for (const mode of Object.keys(rows)) {
      const recipients = first.session.state.recipients;
      const start = { ...singleInitial(), recipients, ...(mode === 'none' ? {} : factsToConditions(facts)) };
      const ranking = mode === 'none' ? APP_RANKING : { ...APP_RANKING, memory: memoryFor(facts, given, mode) };
      const second = await converse(start, `${p.recipient} 생일 선물 5만원 배송비 포함`, ranking);
      const top = recommend(products, engineState(second.session.state), ranking).items.slice(0, 3);
      rows[mode].push({
        hit: top.some(item => item.category === p.hidden) ? 1 : 0,
        turns: second.turns,
        repeated: second.asked.length - new Set(second.asked).size,
        allergy: top.filter(item => allergic(item, p.allergy)).length,
        offCatalog: top.filter(item => !ids.has(item.id)).length,
        repeatGift: top.filter(item => given.includes(item.id)).length,
        empty: top.length ? 0 : 1,
      });
    }
  }
  const mean = (list, key) => list.reduce((sum, row) => sum + row[key], 0) / list.length;
  const sum = (list, key) => list.reduce((total, row) => total + row[key], 0);
  return Object.fromEntries(Object.entries(rows).map(([mode, list]) => [mode, {
    hitAt3: Number(mean(list, 'hit').toFixed(3)), turns: Number(mean(list, 'turns').toFixed(2)), repeatedQuestions: sum(list, 'repeated'),
    allergyViolations: sum(list, 'allergy'), offCatalog: sum(list, 'offCatalog'), repeatedGifts: sum(list, 'repeatGift'), noResult: sum(list, 'empty'),
  }]));
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/').replace(/^\//, '')}` || process.argv[1]?.endsWith('memory-eval.mjs')) {
  const result = await run();
  if (process.argv.includes('--json')) console.log(JSON.stringify({ n: N, seed: SEED, result }, null, 2));
  else {
    console.log(`memory eval · ${N} personas · seed ${SEED}`);
    console.table(result);
  }
}
