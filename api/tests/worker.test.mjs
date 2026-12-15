import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../worker.mjs';
import { singleInitial, finishSingle } from '../../lib/single-gift.mjs';
import { FULL_CHAT_RETRY } from '../../baseline/agents/full-chat/prompts.mjs';
import { readFileSync } from 'node:fs';
const products = JSON.parse(readFileSync(new URL('../../tests/fixtures/food-demo.json', import.meta.url)));
const catalog = async () => products;
// These tests use an Amazon fixture catalog, so they pin CATALOG_SOURCE=amazon.
const env = () => ({ CATALOG_SOURCE: 'amazon', SUPABASE_URL: 'https://test.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', APP_ORIGINS: 'https://app.example', IP_LIMITER: { limit: async () => ({ success: true }) }, USER_LIMITER: { limit: async () => ({ success: true }) } });
const body = (values = {}) => ({ operation: 'turn', session: { state: singleInitial(), issues: [] }, text: '부모님 예산 5만원', history: [], ...values });
const request = (value = body(), headers = {}) => new Request('https://api.example/api/chat', { method: 'POST', headers: { Authorization: 'Bearer test.jwt.value', 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(value) });
const verified = async () => Response.json({ id: 'verified-owner', role: 'authenticated' });

const tasteCatalog = [
  ['macaron', '수제 마카롱 선물세트', 'snack', ['알류', '우유']],
  ['cookies', '쿠키 선물세트', 'snack', ['밀']],
  ['shrimp', '새우 선물세트', 'food', ['새우']],
  ['honey', '벌꿀 선물세트', 'food', []],
  ['tea', '전통차 선물세트', 'coffee_tea', []],
].map(([id, name, category, allergens_declared]) => ({ ...products[0], id, name, category, allergens_declared }));
const tasteConfig = () => ({ ...env(), LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: 'test', LLM_BASE_URL: 'https://llm.example/v1' });
const tasteSession = () => ({ state: { ...singleInitial(), recipients: ['부모님'], occasion: '생일', budget: { amount_krw: 200000, shipping_included: true }, excluded_ingredients: ['견과류'] }, issues: [] });

test('both recommendation modes apply dietary and dislike paraphrases at the stated scope', async () => {
  const api = createApi({ catalog: async () => tasteCatalog, fetcher: async url => {
    assert.match(String(url), /\/auth\/v1\/user$/);
    return verified();
  } });
  for (const agentMode of ['full-chat', 'full-chat-feedback-2']) {
    for (const [text, tag, blocked] of [
      ['새우 못먹어', '새우', 'shrimp'],
      ['달걀 들어간 건 못 드세요', '알류', 'macaron'],
      ['우유가 들어가면 먹을 수가 없대요', '우유', 'macaron'],
      ['새우는 드시기 어려우셔', '새우', 'shrimp'],
      ['부모님은 마카롱을 먹질 못해요', 'avoid_item:마카롱', 'macaron'],
      ['마카롱 잘 못 먹는대요', 'avoid_item:마카롱', 'macaron'],
      ['마카롱은 별로라고 하셔', 'avoid_item:마카롱', 'macaron'],
      ['마카롱을 안좋아해', 'avoid_item:마카롱', 'macaron'],
      ['마카롱 빼달라고', 'avoid_item:마카롱', 'macaron'],
      ['우유는 제외해 달라고', '우유', 'macaron'],
    ]) {
      const session = tasteSession();
      const response = await api.fetch(request(body({ agentMode, text, session })), tasteConfig());
      assert.equal(response.status, 200, text);
      const turn = await response.json();
      const state = turn.session.state;
      assert.deepEqual(state.budget, session.state.budget);
      assert.deepEqual(state.recipients, session.state.recipients);
      assert.deepEqual(state.excluded_categories, []);
      assert.ok([...state.preferences, ...state.excluded_ingredients].includes(tag), text);
      assert.ok(state.excluded_ingredients.includes('견과류'), text);
      assert.ok(turn.view.result.items.length > 0 && !turn.view.result.items.some(product => product.id === blocked), text);
      assert.match(turn.message, /제외 조건/);
    }
    const mixed = await api.fetch(request(body({ agentMode, text: '우유는 못 마시고, 전통차는 좋아하셔', session: tasteSession() })), tasteConfig());
    assert.equal(mixed.status, 200);
    const turn = await mixed.json();
    assert.deepEqual(turn.session.state.excluded_ingredients, ['견과류', '우유']);
    assert.deepEqual(turn.view.result.items.map(item => item.id), ['tea']);
  }
});

test('both agents can apply a grounded item exclusion from an indirect sentence', async () => {
  for (const agentMode of ['full-chat', 'full-chat-feedback-2']) {
    let triedUngrounded = false;
    const api = createApi({ catalog: async () => tasteCatalog, fetcher: async (url, options) => {
      if (String(url).endsWith('/auth/v1/user')) return verified();
      const [system, user] = JSON.parse(options.body).messages;
      const context = JSON.parse(user.content);
      const model = system.content.includes('action reviewer') ? { verdict: 'pass', issues: [], feedback: '' }
        : context.observations.length ? { action: 'respond', type: 'result' }
          : context.capabilityFeedback ? { action: 'update_conditions', patch: { preferences: ['avoid_item:마카롱', 'category:coffee_tea', 'type:tea'] } }
            : (triedUngrounded = true, { action: 'update_conditions', patch: { preferences: ['avoid_item:벌꿀'] } });
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(model) } }] });
    } });
    const text = '부모님은 마카롱 먹으면 속이 뒤집혀서 차라리 차 쪽이 마음에 드신대요.';
    const result = await api.fetch(request(body({ agentMode, text, session: tasteSession() })), tasteConfig());
    assert.equal(result.status, 200, agentMode);
    const turn = await result.json();
    assert.ok(triedUngrounded);
    assert.deepEqual(turn.session.state.preferences, ['avoid_item:마카롱', 'category:coffee_tea', 'type:tea']);
    assert.deepEqual(turn.view.result.items.map(item => item.id), ['tea']);
  }
});

test('B and C apply fish exclusions to gulbi and distinguish explicit likes from dislikes', async () => {
  const sample = [
    ['gulbi', '프리미엄 영광굴비 10마리 선물세트 국내산 참조기', 'food'],
    ['salmon', '훈제 연어 선물세트', 'food'],
    ['beef', '한우 선물세트', 'food'],
    ['shrimp', '새우 선물세트', 'food'],
    ['tea', '전통차 선물세트', 'coffee_tea'],
  ].map(([id, name, category]) => ({ ...products[0], id, name, category }));
  const api = createApi({ catalog: async () => sample, fetcher: async url => {
    assert.match(String(url), /\/auth\/v1\/user$/);
    return verified();
  } });
  const config = { ...env(), LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: 'test', LLM_BASE_URL: 'https://llm.example/v1' };
  const state = { ...singleInitial(), recipients: ['부모님'], occasion: '생일', budget: { amount_krw: 200000, shipping_included: true }, preferences: ['avoid_item:마사지기'] };
  for (const agentMode of ['full-chat', 'full-chat-feedback-2']) {
    const send = async (text, session = { state, issues: [] }, operation = 'turn') => {
      const response = await api.fetch(request(body({ agentMode, text, session, operation })), config);
      assert.equal(response.status, 200, text);
      return response.json();
    };
    for (const text of ['생선은 싫어하셔', '생선은 빼줘', '생선을 안 좋아한다고', '부모님은 생선류가 싫다', '생선은 안 드셔', '생선은 별로 안 좋아해요']) {
      const result = await send(text);
      assert.deepEqual(result.session.state.preferences, ['avoid_item:마사지기', 'avoid_item:생선'], text);
      assert.deepEqual(result.session.state.budget, state.budget);
      assert.match(result.message, /생선 제외/);
      assert.ok(result.view.result.items.some(item => item.id === 'beef'));
      assert.ok(result.view.result.items.some(item => item.id === 'shrimp'));
      assert.ok(result.view.result.items.every(item => !['gulbi', 'salmon'].includes(item.id)));
    }
    const previous = { state: { ...state, preferences: [...state.preferences, 'avoid_item:생선'] }, issues: [] };
    assert.ok((await send('', previous, 'view')).view.result.items.every(item => !['gulbi', 'salmon'].includes(item.id)));
    const like = await send('생선이 좋다', previous);
    assert.deepEqual(like.session.state.preferences, ['avoid_item:마사지기', 'type:fish']);
    assert.deepEqual(like.view.result.items.map(item => item.id).sort(), ['gulbi', 'salmon']);
    const specific = await send('굴비를 싫어한다', like.session);
    assert.ok(specific.session.state.preferences.includes('avoid_item:굴비'));
    assert.deepEqual(specific.view.result.items.map(item => item.id), ['salmon']);
    const likedTea = await send('전통차를 좋아한다');
    assert.deepEqual(likedTea.view.result.items.map(item => item.id), ['tea']);
    const combinedTaste = await send('생선도 좋아해', likedTea.session);
    assert.deepEqual(combinedTaste.view.result.items.map(item => item.id).sort(), ['gulbi', 'salmon', 'tea']);
    const dislikedTea = await send('차는 좋아하지 않아요', likedTea.session);
    assert.deepEqual(dislikedTea.session.state.excluded_categories, agentMode === 'full-chat' ? ['coffee_tea'] : []);
    if (agentMode === 'full-chat-feedback-2') assert.ok(dislikedTea.session.state.preferences.includes('avoid_item:차'));
    assert.ok(dislikedTea.view.result.items.every(item => item.id !== 'tea'));
  }
});

test('Feedback Agent applies present dislikes instead of the old taste and keeps their scope', async () => {
  const samples = [
    ['tea', '홍차 선물세트', 'coffee_tea'], ['coffee', '원두 커피 선물세트', 'coffee_tea'],
    ['tumbler', '텀블러 선물세트', 'kitchen'], ['cup', '머그컵 선물세트', 'kitchen'],
    ['toy', '보드게임 선물세트', 'toy'], ['honey', '벌꿀 선물세트', 'food'],
  ].map(([id, name, category]) => ({ ...products[0], id, name, category, allergens_declared: [] }));
  const api = createApi({ catalog: async () => samples, fetcher: async url => {
    assert.match(String(url), /\/auth\/v1\/user$/);
    return verified();
  } });
  const send = async (text, preferences) => {
    const session = { ...tasteSession(), state: { ...tasteSession().state, preferences } };
    const response = await api.fetch(request(body({ agentMode: 'full-chat-feedback-2', text, session })), tasteConfig());
    assert.equal(response.status, 200, text);
    const turn = await response.json();
    assert.deepEqual(turn.session.state.budget, session.state.budget);
    assert.deepEqual(turn.session.state.excluded_ingredients, ['견과류']);
    assert.doesNotMatch(turn.message, /적용하지 못했어요/);
    return turn;
  };
  for (const text of ['예전에는 차를 좋아했는데 이제는 아니야', '예전에는 차를 좋아했는데 이제는 싫어해',
    '이제 차를 싫어해', '차는 요즘 안 좋아해']) {
    const result = await send(text, ['category:coffee_tea', 'type:tea', 'type:coffee', 'age:adult']);
    assert.deepEqual(result.session.state.preferences, ['category:coffee_tea', 'type:coffee', 'age:adult', 'avoid_item:차'], text);
    assert.deepEqual(result.session.state.excluded_categories, []);
    assert.deepEqual(result.view.result.items.map(item => item.id), ['coffee']);
  }
  const coffee = await send('예전에는 커피를 좋아했는데 이제는 아니야', ['category:coffee_tea', 'type:coffee', 'type:tea']);
  assert.deepEqual(coffee.view.result.items.map(item => item.id), ['tea']);
  for (const text of ['원래 텀블러를 좋아했지만 요즘은 별로야', '텀블러는 이제 안 좋아해', '텀블러를 싫어해']) {
    const item = await send(text, ['category:kitchen']);
    assert.deepEqual(item.session.state.preferences, ['category:kitchen', 'avoid_item:텀블러']);
    assert.deepEqual(item.view.result.items.map(product => product.id), ['cup']);
  }
  const category = await send('예전엔 장난감을 좋아했는데 이젠 싫어해', ['category:toy', 'age:adult']);
  assert.deepEqual(category.session.state.preferences, ['age:adult']);
  assert.deepEqual(category.session.state.excluded_categories, ['toy']);
});

test('both modes recognize beef and meat preferences without carrying an earlier fish requirement', async () => {
  const sample = [
    ['beef', '한우 채끝 선물세트'], ['pork', '한돈 돼지고기 선물세트'],
    ['fish', '영광굴비 선물세트'], ['fruit', '사과 선물세트'],
  ].map(([id, name]) => ({ ...products[0], id, name, category: 'food', allergens_declared: [] }));
  const api = createApi({ catalog: async () => sample, fetcher: async url => {
    assert.match(String(url), /\/auth\/v1\/user$/);
    return verified();
  } });
  for (const agentMode of ['full-chat', 'full-chat-feedback-2']) {
    for (const [text, type, expected] of [
      ['부모님은 소고기를 좋아해', 'type:beef', ['beef']],
      ['부모님은 소고기를 좋아하셔', 'type:beef', ['beef']],
      ['부모님은 한우를 좋아하셔요', 'type:beef', ['beef']],
      ['부모님은 고기를 좋아하셔', 'type:meat', ['beef', 'pork']],
    ]) {
      const prior = { state: { ...singleInitial(), preferences: ['type:fish', 'age:elder'], excluded_ingredients: ['견과류'] }, issues: [] };
      const response = await api.fetch(request(body({ agentMode, text, session: prior })), tasteConfig());
      assert.equal(response.status, 200, text);
      const turn = await response.json();
      assert.deepEqual(turn.session.state.recipients, ['부모님']);
      assert.deepEqual(turn.session.state.preferences, ['age:elder', type]);
      assert.equal(turn.view.question.key, 'amount');
      const priced = await api.fetch(request(body({ agentMode, operation: 'conditions', session: turn.session,
        patch: { budget: { amount_krw: 200000, shipping_included: false } } })), tasteConfig());
      assert.equal(priced.status, 200);
      const ranked = await priced.json();
      assert.deepEqual(ranked.view.result.items.map(item => item.id).sort(), expected);
      assert.deepEqual(ranked.session.state.excluded_ingredients, ['견과류']);
    }
  }
});

test('photo-only chat sends image bytes for recognition and keeps related products through condition edits', async () => {
  const image = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const makeProduct = (id, name) => ({ ...products[0], id, name, seed_keywords: [] });
  const photoProducts = [makeProduct('beef', '소고기 선물 세트'), makeProduct('other', '홍삼 선물 세트')];
  let visionCalls = 0;
  let recognized = '소고기';
  const api = createApi({ catalog: async () => photoProducts, fetcher: async (url, options) => {
    if (String(url).endsWith('/auth/v1/user')) return verified();
    visionCalls++;
    const { messages } = JSON.parse(options.body);
    assert.deepEqual(messages[1].content[1], { type: 'image_url', image_url: { url: image } });
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ item: recognized }) } }] });
  } });
  const config = { ...env(), LLM_PROVIDER: 'openai-compatible', LLM_MODEL: 'gpt-5.6-luna', LLM_API_KEY: 'test', LLM_BASE_URL: 'https://llm.example/v1' };
  const session = { state: { ...singleInitial(), recipients: ['친구'], budget: { amount_krw: 100000, shipping_included: false } }, issues: [] };
  const upload = (photo, authorization = 'Bearer test.jwt.value') => new Request('https://api.example/api/chat?image=1', {
    method: 'POST', headers: { Authorization: authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(body({ session, text: '', image: photo })),
  });

  assert.equal((await api.fetch(upload(image, ''), config)).status, 401);
  assert.equal((await api.fetch(upload('data:image/jpeg;base64,not-jpeg'), config)).status, 400);
  assert.equal(visionCalls, 0);
  const response = await api.fetch(upload(image), config);
  assert.equal(response.status, 200);
  const turn = await response.json();
  assert.match(turn.message, /사진 속 품목\(소고기\)/);
  assert.deepEqual(turn.view.result.items.map(item => item.id), ['beef']);
  assert.doesNotMatch(JSON.stringify(turn), /base64/);
  const changed = await api.fetch(request(body({ operation: 'conditions', session: turn.session, patch: { budget: { amount_krw: 90000 } } })), config);
  assert.deepEqual((await changed.json()).view.result.items.map(item => item.id), ['beef']);
  assert.equal(visionCalls, 1);
  recognized = null;
  const unclear = await api.fetch(upload(image), config);
  assert.equal(unclear.status, 422);
  assert.equal((await unclear.json()).code, 'image_unclear');
});

test('C resolves recorded condition edits and clears the stale occasion question', async () => {
  const api = createApi({ catalog, fetcher: async url => {
    if (String(url).endsWith('/auth/v1/user')) return verified();
    assert.fail('These complete condition edits do not require a model call');
  } });
  const config = { ...env(), LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: 'test', LLM_BASE_URL: 'https://llm.example/v1' };
  const original = { state: { ...singleInitial(), recipients: ['친구'], budget: { amount_krw: 200000, shipping_included: true }, excluded_ingredients: ['견과류'] }, issues: [] };
  async function send(text, session = original) {
    const response = await api.fetch(request(body({ agentMode: 'full-chat-feedback-2', text, session })), config);
    assert.equal(response.status, 200);
    return response.json();
  }
  const birthday = await send('생일', { ...original, issues: ['친구에게 어떤 occasion으로 주는 선물인가요? (예: 생일, 집들이, 감사)', FULL_CHAT_RETRY] });
  assert.equal(birthday.session.state.occasion, '생일');
  assert.equal(birthday.view.question.key, null);
  assert.doesNotMatch(birthday.message, /occasion|나누어/);
  const toys = await send('장난감 선호', birthday.session);
  assert.ok(toys.session.state.preferences.includes('category:toy'));
  assert.equal(toys.view.question.key, null);

  const sweet = await send('덜 단 상품으로');
  assert.deepEqual(sweet.session.state.preferences, ['less_sweet']);
  assert.deepEqual(sweet.session.state.excluded_ingredients, ['견과류']);
  const combined = await send('생일 선물로 예산은 2만원 이하로 해줘 배송비 제외하고 식품도 제외해줘', { ...original, issues: ['예산을 얼마까지 생각하고 계세요?'] });
  assert.equal(combined.session.state.occasion, '생일');
  assert.deepEqual(combined.session.state.budget, { amount_krw: 20000, shipping_included: false });
  assert.deepEqual(combined.session.state.excluded_categories, ['food']);
  assert.deepEqual(combined.session.state.excluded_ingredients, ['견과류']);
  assert.equal(combined.view.question.key, null);

  for (const text of ['먹을거는 넣지말고, 실용적인걸로', '먹을거는 추천하지마.', '음식 제외']) {
    const result = await send(text);
    assert.deepEqual(result.session.state.excluded_categories, ['food', 'snack', 'coffee_tea', 'health']);
    if (text.includes('실용')) assert.ok(result.session.state.preferences.includes('practical'));
    assert.equal(result.view.question.key, null);
  }
  const healthOnly = await send('건강 식품 제외');
  assert.deepEqual(healthOnly.session.state.excluded_categories, ['health']);
});

test('C offers unseen products under the existing constraints and then reports when none remain', async () => {
  const sample = Array.from({ length: 7 }, (_, i) => ({ ...products[0], id: `other-${i}` }));
  const api = createApi({ catalog: async () => sample, fetcher: verified });
  const state = { ...singleInitial(), recipients: ['친구'], budget: { amount_krw: 100000, shipping_included: true } };
  let session = { state, issues: [] };
  const seen = new Set();
  for (let i = 0; i < 4; i++) {
    const response = await api.fetch(request(body({ agentMode: 'full-chat-feedback-2', operation: i === 0 ? 'view' : 'turn', text: '다른 상품은 없나', session })), {
      ...env(), LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: 'test', LLM_BASE_URL: 'https://llm.example/v1',
    });
    assert.equal(response.status, 200);
    const turn = await response.json();
    const ids = turn.view.result.items.map(item => item.id);
    assert.equal(ids.length, [3, 3, 1, 0][i]);
    assert.ok(ids.every(id => !seen.has(id)));
    for (const id of ids) seen.add(id);
    assert.deepEqual(turn.session.state, state);
    if (i === 3) assert.match(turn.message, /다른 상품을 찾지 못했어요/);
    session = turn.session;
  }
});

test('B and C immediately apply each grandchild follow-up without losing earlier conditions', async () => {
  const sample = ['toy', 'food', 'snack', 'coffee_tea', 'health', 'stationery', 'digital', 'bag'].map(category => ({
    ...products[0], id: category, category, name: `입학 선물세트 ${category}`, price_krw: 39000, shipping_fee_per_set_krw: 1000,
  }));
  const api = createApi({ catalog: async () => sample, fetcher: async url => {
    if (String(url).endsWith('/auth/v1/user')) return verified();
    assert.fail('Verified condition edits must finish without the model');
  } });
  const config = { ...env(), LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: 'test', LLM_BASE_URL: 'https://llm.example/v1' };
  const initial = {
    ...singleInitial(), recipients: ['손주들'], budget: { amount_krw: 50000, shipping_included: true },
    preferences: ['age:child'], excluded_ingredients: ['견과류'],
  };
  for (const agentMode of ['full-chat', 'full-chat-feedback-2']) {
    let session = { state: initial, issues: [FULL_CHAT_RETRY] };
    const followUps = [
      ['손주가 이제 대학입학해', [], /성인/],
      ['손주의 나이가 많아', [], /성인/],
      ['장난감 제외하고', ['toy'], /장난감 제외/],
      ['추천', ['toy'], /상품을 골랐어요/],
      ['손주가 먹을거를 별로 안좋아해', ['toy', 'food', 'snack', 'coffee_tea', 'health'], /식품.*제외/],
    ];
    for (const [text, exclusions, message] of followUps) {
      const response = await api.fetch(request(body({ agentMode, text, session })), config);
      assert.equal(response.status, 200, text);
      const turn = await response.json();
      session = turn.session;
      assert.deepEqual(session.state, { ...initial, occasion: '입학', preferences: ['age:adult'], excluded_categories: exclusions }, text);
      assert.deepEqual(session.issues, []);
      assert.equal(turn.view.question.key, null);
      assert.match(turn.message, message);
      assert.doesNotMatch(turn.message, /적용하지 못했어요/);
      assert.ok(turn.view.result.items.length);
      assert.ok(turn.view.result.items.every(item => !exclusions.includes(item.category) && item.total <= 50000));
    }

    session = { state: initial, issues: [] };
    const question = await (await api.fetch(request(body({ agentMode, text: '손주의 나이가 많아', session })), config)).json();
    assert.match(question.message, /연령대를 알려주실래요/);
    assert.deepEqual(question.session.state, initial);
    assert.equal(question.view.question.key, null);
    const answered = await (await api.fetch(request(body({ agentMode, text: '20대예요', session: question.session })), config)).json();
    assert.deepEqual(answered.session.state.preferences, ['age:adult']);
    assert.deepEqual(answered.session.state.budget, initial.budget);
  }
});

test('grandchild preferences work when phrased differently and keep named product exclusions narrow', async () => {
  const sample = [
    { ...products[0], id: 'blocks', name: '조립 블록 선물세트', category: 'toy' },
    { ...products[0], id: 'doll', name: '인형 선물세트', category: 'toy' },
  ];
  const api = createApi({ catalog: async () => sample, fetcher: verified });
  const config = { ...env(), LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: 'test', LLM_BASE_URL: 'https://llm.example/v1' };
  const agentMode = 'full-chat-feedback-2';
  let session = { state: { ...singleInitial(), recipients: ['손녀'], budget: { amount_krw: 50000, shipping_included: false } }, issues: [] };
  for (const text of ['손녀가 이번에 대학에 들어가', '조립 블록 빼줘', '손녀가 먹는 건 좋아하지 않아요']) {
    const response = await api.fetch(request(body({ agentMode, text, session })), config);
    assert.equal(response.status, 200);
    session = (await response.json()).session;
  }
  assert.equal(session.state.occasion, '입학');
  assert.deepEqual(session.state.excluded_categories, ['food', 'snack', 'coffee_tea', 'health']);
  assert.deepEqual(session.state.preferences, ['age:adult', 'avoid_item:조립 블록']);
});

test('C localizes genuine occasion comparisons and records review loops without conversation text', async () => {
  const steps = [
    { action: 'clarify', question: '생일과 집들이 중 어느 occasion인가요?' },
    { verdict: 'pass', issues: [], feedback: '' },
    { action: 'search_products' }, { verdict: 'pass', issues: [], feedback: '' },
    { action: 'search_products' }, { verdict: 'pass', issues: [], feedback: '' },
  ];
  const diagnostics = [];
  const api = createApi({ catalog, onDiagnostic: event => diagnostics.push(event), fetcher: async url => {
    if (String(url).endsWith('/auth/v1/user')) return verified();
    assert.ok(steps.length);
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(steps.shift()) } }] });
  } });
  const config = { ...env(), LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: 'test', LLM_BASE_URL: 'https://llm.example/v1' };
  const state = { ...singleInitial(), recipients: ['친구'], budget: { amount_krw: 50000, shipping_included: true } };
  const send = async (text, session = { state, issues: [] }) => (await api.fetch(request(body({ agentMode: 'full-chat-feedback-2', text, session })), config)).json();
  const ambiguous = await send('생일이나 집들이 선물이 필요해');
  assert.match(ambiguous.message, /생일과 집들이 중 어느 상황인가요/);
  assert.doesNotMatch(ambiguous.message, /occasion/);
  // Repeating the same search adds nothing; the turn finishes with the result it already has.
  const limited = await send('맞는 후보를 찾아봐줘');
  assert.doesNotMatch(limited.message, /나누어|적용하지 못했어요/);
  assert.deepEqual(limited.session.state, state);
  assert.ok(limited.view.result.items.length > 0);
  assert.equal(limited.routing.stopReason, 'repeated_action');
  assert.equal(diagnostics.length, 0);
  const resumed = await send('덜 단 상품으로', limited.session);
  assert.deepEqual(resumed.session.issues, []);
  assert.ok(resumed.session.state.preferences.includes('less_sweet'));
});

test('explicit appliance, beauty and lotion exclusions apply in B and C and clear a stale retry', async () => {
  const base = products[0];
  const sample = [
    { ...base, id: 'dryer', name: '프리미엄 헤어드라이어 선물세트', category: 'personal_care' },
    { ...base, id: 'lotion-kr', name: '바디로션 선물세트', category: 'beauty', seed_keywords: ['바디로션'] },
    { ...base, id: 'lotion-en', name: '바디케어 기프트 세트', name_en: 'Body Lotion Gift Set', category: 'beauty', seed_keywords: ['바디로션'] },
    { ...base, id: 'cream', name: '수분 핸드크림 선물세트', category: 'beauty' },
    { ...base, id: 'lip', name: '립스틱 선물세트', category: 'makeup' },
  ];
  let modelCalls = 0;
  const api = createApi({ catalog: async () => sample, fetcher: async url => {
    if (String(url).endsWith('/auth/v1/user')) return verified();
    modelCalls++;
    throw Error('explicit exclusion should not call the model');
  } });
  const config = { ...env(), LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: 'test', LLM_BASE_URL: 'https://llm.example/v1', ITEM_FILTER: 'on' };
  for (const agentMode of ['full-chat', 'full-chat-feedback-2']) {
    const initial = { state: { ...singleInitial(), recipients: ['친구'], occasion: '생일', budget: { amount_krw: 50000, shipping_included: true }, excluded_ingredients: ['견과류'] }, issues: [FULL_CHAT_RETRY], item_filter: '바디로션' };
    const send = async (text, session = initial) => {
      const response = await api.fetch(request(body({ agentMode, text, session })), config);
      assert.equal(response.status, 200);
      return response.json();
    };
    const combined = await send('가전기기 빼줘 로션은 제외해줘');
    assert.equal(combined.agent, agentMode);
    assert.equal(combined.mode, 'rules_fast');
    assert.match(combined.message, /생활가전, 로션 제외 조건을 적용했어요/);
    assert.deepEqual(combined.session.issues, []);
    assert.deepEqual(combined.session.state.budget, initial.state.budget);
    assert.deepEqual(combined.session.state.excluded_ingredients, ['견과류']);
    assert.deepEqual(combined.session.state.excluded_categories, ['personal_care']);
    assert.ok(combined.session.state.preferences.includes('avoid_lotion'));
    assert.equal(combined.session.item_filter, null);
    const ids = combined.view.result.items.map(product => product.id);
    assert.ok(ids.includes('cream'));
    assert.ok(ids.every(id => !['dryer', 'lotion-kr', 'lotion-en'].includes(id)));

    const beauty = await send('뷰티는 제외해줘', combined.session);
    assert.deepEqual(beauty.session.state.excluded_categories, ['personal_care', 'beauty', 'makeup']);
    assert.deepEqual(beauty.view.result.items, []);
    const cosmetics = await send('화장품은 빼줘', combined.session);
    assert.deepEqual(cosmetics.session.state.excluded_categories, ['personal_care', 'beauty']);
    const restored = await send('로션 제외 취소해줘', combined.session);
    assert.ok(!restored.session.state.preferences.includes('avoid_lotion'));
    assert.deepEqual(restored.session.state.excluded_categories, ['personal_care']);
    const pending = await send('가전기기 제외', { ...initial, issues: ['피해야 할 성분을 알려주세요.'] });
    assert.deepEqual(pending.session.issues, ['피해야 할 성분을 알려주세요.']);
  }
  assert.equal(modelCalls, 0);
});

test('misspelled lotion and named products never expand to category exclusions', async () => {
  const base = products[0];
  const groups = [
    { category: 'beauty', drop: '바디로션 선물세트', keep: '핸드크림 선물세트', command: '료션은 제외해줘', label: '로션' },
    { category: 'kitchen', drop: '스테인리스 텀블러', keep: '머그컵 선물세트', command: '텀블러 빼고 추천해줘', label: '텀블러' },
    { category: 'makeup', drop: '립스틱 선물세트', keep: '마스카라 선물세트', command: '립스틱만 제외해줘', label: '립스틱' },
    { category: 'audio', drop: '블루투스 이어폰', keep: '블루투스 스피커', command: '이어폰은 빼주세요', label: '이어폰' },
  ];
  const state = { ...singleInitial(), recipients: ['친구'], budget: { amount_krw: 50000, shipping_included: true }, excluded_ingredients: ['견과류'] };
  for (const { category, drop, keep, command, label } of groups) {
    const sample = [{ ...base, id: 'excluded', name: drop, category }, { ...base, id: 'retained', name: keep, category }];
    let modelCalls = 0;
    const api = createApi({ catalog: async () => sample, fetcher: async url => {
      if (String(url).endsWith('/auth/v1/user')) return verified();
      modelCalls++;
      throw Error('a product command must not ask the model to infer its category');
    } });
    const config = { ...env(), LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: 'test', LLM_BASE_URL: 'https://llm.example/v1' };
    for (const agentMode of ['a-router', 'full-chat', 'full-chat-feedback-2']) {
      const send = async (text, session, operation = 'turn') => {
        const response = await api.fetch(request(body({ agentMode, operation, text, session })), config);
        assert.equal(response.status, 200, `${agentMode} ${text}`);
        return response.json();
      };
      const started = { state, issues: [] };
      const original = await send('', started, 'view');
      assert.ok(original.view.result.items.some(item => item.id === 'excluded'));
      const excluded = await send(command, started);
      assert.match(excluded.message, new RegExp(`^${label} 제외 조건을 적용했어요`));
      assert.deepEqual(excluded.session.state.excluded_categories, []);
      assert.deepEqual(excluded.session.state.excluded_ingredients, ['견과류']);
      assert.deepEqual(excluded.view.result.items.map(item => item.id), ['retained']);
      const refreshed = await send('', excluded.session, 'view');
      assert.deepEqual(refreshed.view.result.items.map(item => item.id), ['retained']);
      const unknown = await send('존재하지않는상품 제외', excluded.session);
      assert.match(unknown.message, /확인하지 못했어요/);
      assert.deepEqual(unknown.session.state, excluded.session.state);
      const restored = await send(`${label} 제외 취소`, excluded.session);
      assert.deepEqual(restored.session.state.preferences, []);
      assert.ok(restored.view.result.items.some(item => item.id === 'excluded'));
    }
    assert.equal(modelCalls, 0);
  }
});

test('authenticated browser and native turns use server engine and return matching ranking', async () => {
  const api = createApi({ catalog,  fetcher: verified });
  const response = await api.fetch(request(body(), { Origin: 'https://app.example' }), env());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://app.example');
  const turn = await response.json();
  assert.equal(turn.session.state.budget.amount_krw, 50000);
  assert.deepEqual(turn.session.state.recipients, ['부모님']);
  assert.equal(turn.view.question.key, turn.question.key);
  assert.equal((await api.fetch(request(), env())).status, 200);
});
test('disallowed CORS origins and preflight do not call auth or the model', async () => {
  const api = createApi({ catalog,  fetcher: () => { throw Error('must not call'); } });
  assert.equal((await api.fetch(request(body(), { Origin: 'https://evil.example' }), env())).status, 403);
  const response = await api.fetch(new Request('https://api.example/api/chat', { method: 'OPTIONS', headers: { Origin: 'https://app.example' } }), env());
  assert.equal(response.status, 204);
  assert.match(response.headers.get('access-control-allow-headers'), /Authorization/);
});
test('forged/missing tokens and revoked tokens are rejected before model work', async () => {
  const api = createApi({ catalog,  fetcher: async () => new Response(null, { status: 401 }) });
  assert.equal((await api.fetch(request(body(), { Authorization: '' }), env())).status, 401);
  assert.equal((await api.fetch(request(), env())).status, 401);
});
test('rate limiting uses verified identity and fails closed when bindings are missing', async () => {
  const config = env(); let key;
  config.USER_LIMITER.limit = async value => { key = value.key; return { success: false }; };
  const response = await createApi({ catalog,  fetcher: verified }).fetch(request(body({ user_id: 'spoofed' })), config);
  assert.equal(key, 'verified-owner'); assert.equal(response.status, 429); assert.equal(response.headers.get('retry-after'), '60');
  delete config.USER_LIMITER;
  assert.equal((await createApi({ catalog,  fetcher: verified }).fetch(request(), config)).status, 503);
});
test('streaming body bounds and invalid condition patches do not reach model', async () => {
  const api = createApi({ catalog,  fetcher: verified, extract: () => { throw Error('must not call'); } });
  const oversized = new Request('https://api.example/api/chat', { method: 'POST', headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' }, body: new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('a'.repeat(33000))); controller.close(); } }), duplex: 'half' });
  assert.equal((await api.fetch(oversized, env())).status, 413);
  assert.equal((await api.fetch(request(body({ operation: 'conditions', patch: { budget: { amount_krw: -1 } } })), env())).status, 400);
  assert.equal((await api.fetch(request(body({ operation: 'conditions', patch: { quantity: 5 } })), env())).status, 400);
  assert.equal((await api.fetch(request(body({ operation: 'conditions', patch: { budget: null } })), env())).status, 400);
});
test('condition edits and quick replies preserve constraints and are ranked server-side', async () => {
  const api = createApi({ catalog,  fetcher: verified });
  const initial = { state: { ...singleInitial(), recipients: ['부모님'], budget: { amount_krw: 50000, shipping_included: null } }, issues: [] };
  const quick = await (await api.fetch(request(body({ session: initial, text: '배송비 포함', source: 'quick_reply' })), env())).json();
  assert.equal(quick.mode, 'rules_fast'); assert.equal(quick.session.state.budget.shipping_included, true);
  const edited = await (await api.fetch(request(body({ operation: 'conditions', session: quick.session, patch: { budget: { amount_krw: 70000 } } })), env())).json();
  assert.equal(edited.session.state.budget.shipping_included, true); assert.equal(edited.session.state.budget.amount_krw, 70000);
  assert.ok(edited.view.result.items.every(item => item.total <= 70000));
});
test('Gemini is server-only and provider failure does not silently change conditions', async () => {
  const config = { ...env(), GEMINI_API_KEY: 'secret-test' };
  let received;
  const api = createApi({ catalog,  fetcher: verified, extract: async (input, products, options) => { received = options.apiKey; return finishSingle(input.state, { ...input.state, recipients: ['부모님'] }, [], products); } });
  const response = await api.fetch(request(), config); const text = await response.text();
  assert.equal(received, 'secret-test'); assert.equal(JSON.parse(text).mode, 'llm'); assert.ok(!text.includes('secret-test'));
  const failed = await createApi({ catalog,  fetcher: verified, extract: async () => { throw Error('secret-test raw input'); } }).fetch(request(), config);
  assert.equal(failed.status, 503); assert.ok(!(await failed.text()).includes('secret-test'));
});
test('catalog outage returns 503 without calling the model', async () => {
  const api = createApi({ fetcher: verified, catalog: async () => { throw Error('down'); }, extract: () => { throw Error('must not call'); } });
  const response = await api.fetch(request(), env());
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, 'catalog_unavailable');
});
test('health reports catalog id and product count', async () => {
  const health = await (await createApi({ catalog }).fetch(new Request('https://api.example/health'), env())).json();
  assert.deepEqual([health.ok, health.catalog, health.products], [true, 'amazon-kaggle-v1', products.length]);
});
test('default catalog reads Supabase once per TTL with the publishable key', async () => {
  const calls = [];
  const row = { id: 'amz-B000000001', name: '테스트 차', name_en: 'Test Tea', category: 'coffee_tea', description: '커피·차', price_krw: 20000, shipping_fee_krw: 3000, stock: 99, arrival_days: 3, packaging: 'basic', sweetness: 'unknown', brand: 'Test', allergens: [], rating: 4.5, rating_count: 100, image_url: 'https://m.media-amazon.com/a.jpg', source_url: 'https://www.amazon.in/dp/B000000001', demo_fields: [] };
  const fetcher = async (url, init) => { if (String(url).includes('/rest/v1/products')) { calls.push(init.headers.apikey); return Response.json([row]); } return verified(); };
  const api = createApi({ fetcher });
  for (let i = 0; i < 2; i++) assert.equal((await (await api.fetch(new Request('https://api.example/health'), env())).json()).products, 1);
  assert.deepEqual(calls, ['sb_publishable_test']);
  const turn = await (await api.fetch(request(body({ text: '부모님 5만원 배송비 포함' })), env())).json();
  assert.equal(turn.catalog, 'amazon-kaggle-v1');
  assert.equal(turn.view.result.items[0].id, 'amz-B000000001');
});

test('legacy session categories are normalized before view, turn, and condition validation', async () => {
 const api=createApi({catalog,fetcher:verified});
 const legacy={state:{...singleInitial(),recipients:['부모님'],preferences:['category:tea'],excluded_categories:['nuts'],excluded_ingredients:['우유'],budget:{amount_krw:50000,shipping_included:true}},issues:[]};
 for(const operation of ['view','turn','conditions']){
  const input=body({operation,session:legacy,...(operation==='conditions'?{patch:{excluded_categories:['nuts','coffee']}}:{})});
  const response=await api.fetch(request(input),env());
  assert.equal(response.status,200,operation);
  const result=await response.json();
  assert.deepEqual(result.session.state.preferences,['category:coffee_tea']);
  assert.ok(result.session.state.excluded_ingredients.includes('견과류'));
  assert.ok(result.session.state.excluded_ingredients.includes('우유'));
  assert.ok(!result.session.state.excluded_categories.includes('nuts'));
  if(operation==='conditions')assert.deepEqual(result.session.state.excluded_categories,['coffee_tea']);
 }
 assert.deepEqual(legacy.state.excluded_categories,['nuts']);
 const unknown=body({operation:'view',session:{state:{...singleInitial(),excluded_categories:['unknown']},issues:[]}});
 assert.equal((await api.fetch(request(unknown),env())).status,400);
});
