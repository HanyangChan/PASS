import { normalizeConditions } from '../lib/condition-compat.mjs';
import { fetchCatalog, toEngineProduct, cachedCatalog, todayKst } from '../lib/catalog.mjs';
import { CATALOG_IMAGE_PATH, catalogId, catalogSource, fromWebItem, mergeCatalogs } from '../lib/catalog-source.mjs';
import { currentItem, itemFilterEnabled, itemVocabulary, narrowByItem, productsForItem } from '../lib/item-filter.mjs';
import { CHAT_IMAGE_MAX_LENGTH, isChatImage, isImageItem } from '../lib/chat-image.mjs';
import { identifyImageItem } from './chat-image.mjs';
import webCatalog from '../supabase/seed/products-kr.json' with { type: 'json' };
import { validateRequest, validateState, geminiFailure } from '../lib/llm.mjs';
import { fastRuleTurn, singleTurn, finishSingle, engineState, singleQuestion, occasionReply, explicitShippingReply } from '../lib/single-gift.mjs';
import { apply, recommend, APP_RANKING } from '../lib/engine.mjs';
import { budgetAlternatives } from '../lib/counterfactual.mjs';
import { prototypeRouterTurn, RouterInterpretationError } from './router-agent.mjs';
import { prototypeFullChatTurn, FullChatError, fullChatIssues } from './full-chat-agent.mjs';
import { feedbackConditionEdit, answeredIssues, currentTasteStatement, requestsDifferentProducts, shownProducts, differentProducts } from './feedback-chat.mjs';
import { createAgent as createFeedbackAgent } from '../baseline/agents/full-chat-feedback/index.mjs';
import { FULL_CHAT_RETRY, REVIEW_RETRY } from '../baseline/agents/full-chat/prompts.mjs';
import { resolveLlm } from '../lib/llm-provider.mjs';
import { classifyIntent, hasOccasionPhrase, parseConditions } from '../baseline/agents/a-router/parser.mjs';
import { validProductFeedback } from '../lib/feedback.mjs';
import { validateMemoryContext, usesRecipientMemory } from '../lib/memory.mjs';
import { parseStudyAuthorization } from '../lib/study.mjs';
import { excludedItemTerms, excludesNamedItem, explicitProductExclusions, hasProductExclusionCommand, LOTION_EXCLUSION, isLotionProduct } from '../baseline/src/vendor/product-exclusions.mjs';

const selectableAgents = ['a-router', 'full-chat', 'full-chat-feedback-2'];

class ApiError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
async function readJson(request, maxBytes = 32768) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) throw new ApiError(415, 'content_type', 'JSON 요청이 필요합니다.');
  if (Number(request.headers.get('content-length')) > maxBytes) throw new ApiError(413, 'too_large', '입력이 너무 깁니다.');
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, 'invalid_request', '요청 내용이 없습니다.');
  const chunks = []; let size = 0, timeout;
  try {
    const deadline = new Promise((_, reject) => { timeout = setTimeout(() => reject(new ApiError(408, 'body_timeout', '요청 시간이 초과되었습니다.')), 5000); });
    while (true) {
      const { value, done } = await Promise.race([reader.read(), deadline]);
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new ApiError(413, 'too_large', '입력이 너무 깁니다.');
      chunks.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { throw new ApiError(400, 'invalid_request', '입력 형식을 확인해주세요.'); }
  } finally { clearTimeout(timeout); void reader.cancel().catch(() => {}); }
}
function explicitGiftPatch(text, state, shoppingText, fullChat) {
  const shipping = fullChat ? explicitShippingReply(text) : null;
  if (shipping !== null) return { budget: { shipping_included: shipping } };
  const occasion = occasionReply(text);
  if (occasion) return { occasion };
  const shopping = shoppingText?.(text);
  const explicitOccasion = fullChat
    ? /(?:명절|설날|추석|한가위)(?:에)?\s*(?:(?:드릴|줄|드리는|주는)\s+)?선물/.test(text)
    : hasOccasionPhrase(text);
  if (!shopping && !explicitOccasion) return null;
  const parsed = parseConditions(shopping ?? text, engineState(state));
  const patch = parsed.patch;
  if (parsed.unresolved || parsed.questions.length || parsed.limitations?.length || patch.quantity !== undefined ||
      patch.same_product !== undefined || patch.budget?.scope !== undefined) return null;
  if (!patch.occasion && !patch.brand) return null;
  return patch;
}
function inputOf(raw, shoppingText, fullChat, feedbackMode) {
  try {
    if (!raw || !['turn', 'conditions', 'view'].includes(raw.operation)) throw Error();
    const session = { ...raw.session, state: normalizeConditions(raw.session?.state).state };
    validateState(session.state);
    if (!Array.isArray(session.issues) || session.issues.length > 12 || session.issues.some(q => typeof q !== 'string' || q.length > 400)) throw Error();
    if (fullChat) session.issues = fullChatIssues(session.issues);
    let occasionText, conditionMessage;
    if (raw.operation === 'turn') {
      const turn = validateRequest({ ...session, text: raw.text, history: raw.history, source: raw.source });
      const productExclusion = explicitProductExclusions(turn.text, session.state, undefined, false, feedbackMode);
      if (productExclusion) return { ...turn, operation: 'conditions', patch: productExclusion.patch, productExclusionMessage: productExclusion.message };
      const feedbackEdit = fullChat ? feedbackConditionEdit(turn.text, turn.state, turn.issues[0], feedbackMode) : null;
      if (!feedbackEdit && hasProductExclusionCommand(turn.text, turn.state, fullChat)) return { ...turn, operation: 'turn', checkProductName: true };
      const patch = feedbackEdit?.patch ?? explicitGiftPatch(turn.text, session.state, shoppingText, fullChat);
      if (!patch || (!feedbackEdit && session.issues.length && patch.excluded_ingredients)) {
        const recommendNow = fullChat && !turn.issues.length && turn.state.excluded_categories.length > 0 &&
          classifyIntent(turn.text, engineState(turn.state)).intent === 'recommend';
        return { ...turn, operation: recommendNow ? 'view' : 'turn' };
      }
      occasionText = patch.occasion ? turn.text : undefined;
      if (feedbackEdit) {
        session.issues = answeredIssues(session.issues, feedbackEdit);
        conditionMessage = feedbackEdit.message;
      }
      raw = { operation: 'conditions', patch, clearIssues: false };
    }
    if (raw.operation === 'conditions') {
      if (!raw.patch || typeof raw.patch !== 'object' || Array.isArray(raw.patch) || Object.keys(raw.patch).some(key => !Object.hasOwn(session.state, key))) throw Error();
      if (raw.patch.budget !== undefined && (!raw.patch.budget || Array.isArray(raw.patch.budget) || typeof raw.patch.budget !== 'object' || Object.keys(raw.patch.budget).some(key => !['amount_krw', 'shipping_included'].includes(key)))) throw Error();
      const patch = normalizeConditions(apply(session.state, raw.patch)).state;
      validateState(patch);
      const routerPatch = Object.fromEntries(Object.keys(raw.patch).map(key => [key, key === 'budget' ? Object.fromEntries(Object.keys(raw.patch.budget).map(k => [k, patch.budget[k]])) : patch[key]]));
      raw = { ...raw, patch, routerPatch };
      if (raw.clearIssues !== undefined && typeof raw.clearIssues !== 'boolean') throw Error();
    }
    return { ...raw, session, state: session.state, issues: session.issues, occasionText, conditionMessage };
  } catch { throw new ApiError(400, 'invalid_request', '입력 형식을 확인해주세요.'); }
}
// Rows are cached per isolate for 10 minutes; demo arrival dates are recomputed per request day.
// CATALOG_SOURCE=amazon | web | both (default) picks the product list every chat mode receives.
// apiBase is this API's own address: web photos are served from it at /catalog-images/.
function defaultCatalog(fetcher) {
  let rows = null;
  return async (env, { apiBase } = {}) => {
    const source = catalogSource(env.CATALOG_SOURCE);
    const today = todayKst();
    const lists = [];
    if (source !== 'web') {
      rows ??= cachedCatalog(() => fetchCatalog({ url: env.SUPABASE_URL, key: env.SUPABASE_PUBLISHABLE_KEY, fetcher }));
      const amazon = (await rows()).map(row => toEngineProduct(row, today));
      if (source === 'amazon') return amazon;
      lists.push(amazon);
    }
    if (source !== 'amazon') lists.push(webCatalog.filter(purchasableListing).map(item => fromWebItem(item, today, { apiBase })));
    return mergeCatalogs(...lists);
  };
}
// "알림받기 전용" listings only notify when stock returns; they cannot be bought, so they are never offered.
export const purchasableListing = item => !/알림\s*받기\s*전용/.test(item?.name ?? '');
const catalogLabel = env => { try { return catalogId(env.CATALOG_SOURCE); } catch { return 'invalid'; } };
// Bounded contextual observations; never trusted as conditions or catalog facts.
export function feedbackRanking(feedback, scope) {
  if (feedback === undefined || feedback === null) return APP_RANKING;
  if (!Array.isArray(feedback) || feedback.length > 200 || feedback.some(f => !f || typeof f.giftId !== 'string' || !f.giftId || f.giftId.length > 200 || typeof f.helpful !== 'boolean')) throw new ApiError(400, 'invalid_request', '피드백 기록을 확인해주세요.');
  if (scope !== undefined && (typeof scope !== 'string' || !scope || scope.length > 100) ||
      feedback.some(f => f.kind === 'gift_preference' && !validProductFeedback(f))) throw new ApiError(400, 'invalid_request', '상품 평가의 상황을 확인해주세요.');
  return { ...APP_RANKING, feedback: { records: feedback.filter(validProductFeedback), scope } };
}
// Recipient memory from the app: soft ranking only, validated strictly like feedback.
export function withMemory(ranking, memory) {
  let valid;
  try { valid = validateMemoryContext(memory); } catch { throw new ApiError(400, 'invalid_request', '받는 사람 기억 형식을 확인해주세요.'); }
  return valid ? { ...ranking, memory: valid } : ranking;
}
// The ready-state shortcuts are about sweets and nuts; for picks with nothing to eat they offer
// another set or a cheaper one instead.
const edibleShortcuts = new Set(['food', 'snack', 'coffee_tea', 'health']);
export function readyChoices(question, result) {
  if (question.key || !result.items.length || result.items.some(item => edibleShortcuts.has(item.category))) return question;
  return { ...question, choices: ['다른 거 보여줘', '좀 더 저렴한 걸로'] };
}
export function recommendationView(session, products, ranking = APP_RANKING) {
  const state = engineState(session.state);
  const result = recommend(products, state, ranking);
  return { question: readyChoices(singleQuestion(session), result), result, comparison: budgetAlternatives(products, state, ranking) };
}

async function limitRequests(limiter, key) {
  if (!limiter) throw new ApiError(503, 'configuration', '서버 연결 설정이 필요합니다.');
  if (!(await limiter.limit({ key })).success) throw new ApiError(429, 'rate_limit', '요청이 너무 많아요. 잠시 후 다시 시도해주세요.');
}

async function authenticatedOwner(env, fetcher, authorization) {
  if (!/^Bearer [A-Za-z0-9_.-]+$/.test(authorization ?? '')) throw new ApiError(401, 'unauthorized', '다시 로그인해주세요.');
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_') || new URL(env.SUPABASE_URL).protocol !== 'https:') {
    throw new ApiError(503, 'configuration', '서버 연결 설정이 필요합니다.');
  }
  let auth;
  try { auth = await fetcher(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/user`, { headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: authorization }, signal: AbortSignal.timeout(5000) }); }
  catch { throw new ApiError(503, 'auth_unavailable', '로그인 확인에 실패했어요. 잠시 후 다시 시도해주세요.'); }
  if (!auth.ok) {
    if ([401, 403].includes(auth.status)) throw new ApiError(401, 'unauthorized', '다시 로그인해주세요.');
    throw new ApiError(503, 'auth_unavailable', '로그인 확인에 실패했어요.');
  }
  // Only trust the account returned by the authentication server.
  const user = await auth.json();
  if (!user.id || user.role !== 'authenticated') throw new ApiError(401, 'unauthorized', '다시 로그인해주세요.');
  return user.id;
}

export function createApi({ fetcher = fetch, extract, catalog = defaultCatalog(fetcher), flowerAdvice, shoppingText, onDiagnostic, catalogBase, studyRecords, demoAccess } = {}) {
  return {
    async fetch(request, env) {
      const origin = request.headers.get('origin');
      const allowed = (env.APP_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean);
      const headers = { 'Cache-Control': 'no-store', Vary: 'Origin', 'X-Request-ID': crypto.randomUUID() };
      const json = (body, status = 200) => Response.json(body, { status, headers });
      const diagnose = (code,status,routing) => { try { onDiagnostic?.({event:'recommendation_request_failed',requestId:headers['X-Request-ID'],code,status,...(routing?{routing}:{})}); } catch {} };
      if (origin && !allowed.includes(origin)) return json({ error: '허용되지 않은 요청입니다.', code: 'origin_denied' }, 403);
      if (origin) Object.assign(headers, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600' });
      const { pathname: path, origin: requestOrigin, searchParams } = new URL(request.url);
      const apiBase = catalogBase ?? requestOrigin;
      // Web catalog photos (supabase/seed/images-kr/, Worker static assets bound as ASSETS in wrangler.jsonc).
      const photo = request.method === 'GET' && env.ASSETS ? path.match(CATALOG_IMAGE_PATH) : null;
      if (photo) {
        const file = await env.ASSETS.fetch(new URL(`/${photo[1]}`, request.url));
        if (!file.ok) return new Response(null, { status: 404 });
        return new Response(file.body, { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=86400' } });
      }
      if (path === '/health' && request.method === 'GET') {
        let count = null;
        try { count = (await catalog(env, { apiBase })).length; } catch {}
        let llm;
        try { llm = resolveLlm(env, {extract,fetcher}); } catch { return json({ok:false,code:'configuration'},503); }
        const fullChat=['full-chat','full-chat-feedback-1','full-chat-feedback-2'].includes(env.CHAT_AGENT);
        if(fullChat && (llm.provider!=='openai-compatible'||!llm.options.apiKey)) return json({ok:false,agent:'full-chat',code:'configuration'},503);
        const availableAgents=llm.provider==='openai-compatible'&&llm.options.apiKey ? selectableAgents : ['a-router'];
        return json({ agent: env.CHAT_AGENT || 'legacy', llmMode: fullChat?env.CHAT_AGENT==='full-chat'?'agent-loop':'feedback-loop':env.A_ROUTER_LLM_MODE || 'single', ok: count !== null, provider: llm.options.apiKey ? llm.provider : 'rules', model: llm.options.model, availableAgents, catalog: catalogLabel(env), products: count ?? 0, ...(flowerAdvice ? { flowerSeasons: true } : {}) },count===null?503:200);
      }
      const study = path === '/api/study' && studyRecords;
      const studyChat = path === '/api/study/chat' && studyRecords;
      const demoStart = path === '/api/demo/session' && demoAccess;
      const demoChat = path === '/api/demo/chat' && demoAccess;
      if (path !== '/api/chat' && !study && !studyChat && !demoStart && !demoChat) return json({ error: 'API 경로를 확인해주세요.', code: 'not_found' }, 404);
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      if (request.method !== 'POST') return json({ error: 'POST 요청이 필요합니다.', code: 'method' }, 405);
      try {
        const ip = request.headers.get('CF-Connecting-IP') ?? 'native-local';
        if (demoStart) {
          if (demoAccess.session(request)) return json({ ok: true });
          await limitRequests(env.DEMO_START_LIMITER, ip);
          const cookie = demoAccess.start();
          return Response.json({ ok: true }, { headers: { ...headers, 'Set-Cookie': cookie } });
        }
        if (!study && env.CHAT_AGENT && ![...selectableAgents, 'full-chat-feedback-1', 'legacy'].includes(env.CHAT_AGENT)) throw new ApiError(503, 'configuration', '추천 에이전트 설정을 확인해주세요.');
        const authorization = request.headers.get('authorization');
        const guest = study || studyChat ? parseStudyAuthorization(authorization) : null;
        let owner, surveyMode;
        if (demoChat) {
          await limitRequests(env.IP_LIMITER, ip);
          const id = demoAccess.session(request);
          if (!id) throw new ApiError(401, 'unauthorized', '시연 링크를 다시 열어주세요.');
          await limitRequests(env.USER_LIMITER, `demo:${id}`);
        } else if (guest || studyChat) {
          await limitRequests(env.STUDY_IP_LIMITER, ip);
          if (!guest) throw new ApiError(401, 'unauthorized', '참가자 코드로 실험을 시작해주세요.');
          await limitRequests(env.STUDY_USER_LIMITER, `study:${guest.sessionId}`);
        } else {
          await limitRequests(env.IP_LIMITER, ip);
          owner = await authenticatedOwner(env, fetcher, authorization);
          await limitRequests(study ? env.STUDY_USER_LIMITER : env.USER_LIMITER, owner);
        }
        const imageTurn = (path === '/api/chat' || demoChat) && searchParams.get('image') === '1';
        const raw = await readJson(request, study ? 131072 : imageTurn ? CHAT_IMAGE_MAX_LENGTH + 32768 : undefined);
        if (raw?.image !== undefined || imageTurn) {
          if (!imageTurn || raw?.operation !== 'turn' || !isChatImage(raw.image) || typeof raw.text !== 'string' || raw.text.length > 1200) {
            throw new ApiError(400, 'invalid_image', '사진 파일을 다시 선택해 주세요.');
          }
        }
        if (study || studyChat) {
          if (guest && study && raw?.action === 'start') await limitRequests(env.STUDY_START_LIMITER, ip);
          try {
            if (study) {
              const result = guest ? await studyRecords.writeGuest(raw, guest) : await studyRecords.write(raw, owner);
              return json({ code: result.code }, result.status);
            }
            surveyMode = await studyRecords.guestChatMode(guest);
          } catch {
            diagnose('study_storage_unavailable', 503);
            return json({ code: 'study_storage_unavailable' }, 503);
          }
          if (!surveyMode) throw new ApiError(401, 'unauthorized', '참가자 코드로 실험을 다시 시작해주세요.');
          await limitRequests(env.STUDY_CHAT_IP_LIMITER, ip);
          await limitRequests(env.USER_LIMITER, `study:${guest.sessionId}`);
        }
        if (raw?.agentMode !== undefined && (!selectableAgents.includes(raw.agentMode) || (surveyMode && raw.agentMode !== surveyMode))) throw new ApiError(400,'invalid_request','응답 방식을 확인해주세요.');
        if (demoChat && !['full-chat', 'full-chat-feedback-2'].includes(raw?.agentMode)) throw new ApiError(400, 'invalid_request', '시연 추천 방식을 확인해주세요.');
        const chatAgent = surveyMode ?? raw?.agentMode ?? env.CHAT_AGENT;
        const feedbackMode = chatAgent === 'full-chat-feedback-2';
        const ranking = {
          ...withMemory(feedbackRanking(raw?.feedback, raw?.feedbackScope), usesRecipientMemory(chatAgent) ? raw?.memory : null),
          ...(feedbackMode ? { includeBirthdayGiftHistory: true } : {}),
        };
        let llm;
        try { llm = resolveLlm(env, {extract,fetcher}); } catch { throw new ApiError(503,'configuration','LLM 연결 설정을 확인해주세요.'); }
        const fullChat=['full-chat','full-chat-feedback-1','full-chat-feedback-2'].includes(chatAgent);
        if (chatAgent === 'a-router' && env.A_ROUTER_LLM_MODE && !['single','subagents'].includes(env.A_ROUTER_LLM_MODE)) throw new ApiError(503,'configuration','서브 에이전트 모드 설정을 확인해주세요.');
        if (chatAgent === 'a-router' && env.A_ROUTER_LLM_MODE === 'subagents' && llm.provider !== 'openai-compatible') throw new ApiError(503,'configuration','서브 에이전트 모드는 OpenAI 호환 공급자를 사용해주세요.');
        // The item filter keeps its current item in session.item_filter; agents never see that key.
        const carriedItem = raw?.session?.item_filter;
        let imageItem = isImageItem(raw?.session?.image_item) ? raw.session.image_item : null;
        if (raw?.session && (Object.hasOwn(raw.session, 'item_filter') || Object.hasOwn(raw.session, 'image_item'))) {
          const { item_filter, image_item, ...rest } = raw.session;
          raw.session = rest;
        }
        const imageOnly = imageTurn && !raw.text.trim();
        if (imageOnly) raw.text = '사진과 비슷한 선물을 추천해 주세요.';
        const currentTaste = feedbackMode && raw?.operation === 'turn' && !imageTurn ? currentTasteStatement(raw.text) : null;
        let input = inputOf(currentTaste ? { ...raw, text: currentTaste } : raw, shoppingText, fullChat, feedbackMode);
        if (imageTurn) {
          try { imageItem = await identifyImageItem(raw.image, raw.text, llm, request.signal); }
          catch { throw new ApiError(503, 'image_unavailable', '사진 분석에 실패했어요. 다시 시도해 주세요.'); }
          if (!imageItem && imageOnly) throw new ApiError(422, 'image_unclear', '사진에서 상품을 알아보기 어려워요. 상품 이름이나 원하는 선물을 함께 적어 주세요.');
          if (imageItem && !imageOnly && input.operation === 'turn' && !input.checkProductName) {
            input.history = [...input.history.slice(-5), { role: 'assistant', text: `첨부 사진에서 확인한 참고 품목은 ${imageItem}입니다.` }];
          }
        }
        const alternate = feedbackMode && input.operation === 'turn' && requestsDifferentProducts(input.text);
        const requiresModelConfig = fullChat && (llm.provider!=='openai-compatible'||!llm.options.apiKey);
        const unavailableModel = () => new ApiError(503,'configuration','전체 채팅 Agent는 서버의 OpenAI 호환 LLM 설정과 키가 필요합니다.');
        if (!alternate && !input.checkProductName && !input.productExclusionMessage && requiresModelConfig) throw unavailableModel();
        const flowerTurn = input.operation === 'turn' && !input.checkProductName ? flowerAdvice?.(input) : null;
        if (flowerTurn) {
          const { question, message } = flowerTurn;
          const view = {
            question,
            result: { status: 'reference', items: [], message, notice: null },
            comparison: { status: 'no_alternative', alternatives: [], message: '' },
          };
          return json({ ...flowerTurn, view, changes: [], mode: 'rules', agent: chatAgent || 'legacy', llmProvider: null, llmModel: null, catalog: catalogLabel(env) });
        }
        let products;
        try { products = await catalog(env, { apiBase }); } catch { throw new ApiError(503, 'catalog_unavailable', '상품 정보를 불러오지 못했어요. 잠시 후 다시 시도해주세요.'); }
        const exclusionText = currentTaste ?? raw?.text;
        const checkSpecificTaste = feedbackMode && raw?.operation === 'turn' && !imageTurn &&
          !input.productExclusionMessage && !input.routerPatch?.excluded_ingredients &&
          typeof exclusionText === 'string' && hasProductExclusionCommand(exclusionText, input.state, true);
        if (input.checkProductName || checkSpecificTaste) {
          const exclusion = explicitProductExclusions(exclusionText, input.state, products, fullChat, feedbackMode);
          if (exclusion && (input.checkProductName || Object.keys(exclusion.patch).length)) {
            input = { ...input, operation: 'conditions', patch: exclusion.patch, productExclusionMessage: exclusion.message };
          }
          else if (input.checkProductName && requiresModelConfig) throw unavailableModel();
        }
        let item = null, itemFilter = null;
        if (!imageTurn && imageItem && input.operation === 'turn') {
          const detected = currentItem([input.text], [...itemVocabulary(products), { term: imageItem, forms: [imageItem] }], imageItem);
          if (detected !== imageItem) imageItem = null;
        }
        if (imageItem) {
          products = productsForItem(products, imageItem);
        } else if (itemFilterEnabled(env)) {
          if (input.productExclusionMessage && input.patch.preferences) {
            const { excluded_categories, preferences } = input.patch;
            const excludedItems = excludedItemTerms(preferences);
            products = products.filter(product => !excluded_categories.includes(product.category) &&
              !(preferences.includes(LOTION_EXCLUSION) && isLotionProduct(product)) && !excludesNamedItem(product, excludedItems));
          }
          // Without a carried item (older client, reloaded chat) the user's recent messages are read instead.
          const said = input.operation === 'turn' ? [input.text] : [];
          const texts = carriedItem === undefined ? [...(input.history ?? []).filter(m => m.role === 'user').map(m => m.text), ...said] : said;
          item = currentItem(texts, itemVocabulary(products), typeof carriedItem === 'string' ? carriedItem : null);
          ({ products, applied: itemFilter } = narrowByItem(products, item));
        }
        let turn, shown, mode = 'rules';
        if (imageOnly) {
          const issues = input.issues.filter(issue => issue !== FULL_CHAT_RETRY && issue !== REVIEW_RETRY);
          turn = { ...finishSingle(input.state, input.state, issues, products, ranking), agent: chatAgent || 'legacy' };
          mode = 'rules_fast';
        } else if (input.productExclusionMessage) {
          const issues = input.issues.filter(issue => issue !== FULL_CHAT_RETRY && issue !== REVIEW_RETRY);
          turn = finishSingle(input.state, apply(input.state, input.patch), issues, products, ranking);
          turn = { ...turn, message: `${input.productExclusionMessage}\n${turn.message}`, agent: chatAgent || 'legacy' };
          mode = 'rules_fast';
        } else if (alternate) {
          turn = { ...finishSingle(input.state, input.state, input.issues, products, ranking), agent: chatAgent };
          if (!turn.question.key) {
            const alternatives = differentProducts(products, input.state, ranking, shownProducts(raw.session?.shown_product_ids));
            shown = alternatives.shown;
            turn = {
              ...turn, message: alternatives.result.message,
              view: { question: turn.question, result: alternatives.result, comparison: budgetAlternatives(products, engineState(input.state), ranking) },
            };
          }
          mode = 'rules_fast';
        } else if (fullChat) {
          const feedback=chatAgent!=='full-chat';
          turn = await prototypeFullChatTurn(input,products,{env,fetcher,signal:request.signal,ranking,...(feedback?{agentFactory:createFeedbackAgent,maxReviews:Number(chatAgent.slice(-1))}:{})});
          mode = turn.mode;
        } else if (chatAgent === 'a-router') {
          turn = await prototypeRouterTurn(input, products, { extract: llm.extract, ...llm.options, llmMode: env.A_ROUTER_LLM_MODE || 'single', signal: request.signal, ranking });
          mode = turn.mode;
        } else if (input.operation === 'view') turn = finishSingle(input.state, input.state, input.issues, products);
        else if (input.operation === 'conditions') turn = finishSingle(input.state, apply(input.state, input.patch), input.clearIssues === false ? input.issues : [], products);
        else {
          turn = fastRuleTurn(input, products);
          if (turn) mode = 'rules_fast';
          else if (llm.options.apiKey) {
            try { turn = await llm.extract(input, products, llm.options); mode = 'llm'; }
            catch (error) { const failure = geminiFailure(error); diagnose(failure.code,503); return json({ error: failure.error, code: failure.code }, 503); }
          } else turn = singleTurn({ state: input.state, issues: input.issues }, input.text, products);
        }
        if (input.occasionText && input.routerPatch?.occasion === '명절' && turn.session.state.occasion === '명절') {
          turn = { ...turn, message: `선물하는 날을 명절로 설정했어요.\n${turn.message}` };
        }
        if (input.conditionMessage) turn = { ...turn, message: `${input.conditionMessage}\n${turn.message}` };
        if (imageTurn) {
          const photoMessage = imageItem ? `사진 속 품목(${imageItem})을 참고했어요.` : '적어 주신 내용을 바탕으로 골랐어요.';
          turn = { ...turn, message: `${photoMessage}\n${turn.message}` };
        }
        const usedModel = mode === 'llm';
        const view = turn.view ?? recommendationView(turn.session, products, ranking);
        const session = {
          ...turn.session,
          ...(itemFilterEnabled(env) ? { item_filter: item } : {}),
          ...(imageItem ? { image_item: imageItem } : {}),
          ...(shown ? { shown_product_ids: shown } : {}),
        };
        const routing = turn.routing;
        if (feedbackMode && (routing?.route === 'limit' || routing?.feedback?.limitReached)) {
          try {
            onDiagnostic?.({ event: 'recommendation_turn_incomplete', requestId: headers['X-Request-ID'],
              agent: chatAgent, reason: routing.feedback?.limitReached ? 'review_limit' : routing.stopReason,
              actorCalls: routing.feedback?.actorCalls, reviewCalls: routing.feedback?.reviewCalls, toolCalls: routing.toolCalls });
          } catch {}
        }
        const itemFields = itemFilterEnabled(env) ? { itemFilter } : {};
        return json({ ...turn, session, view, ...itemFields, mode, llmProvider: usedModel ? llm.provider : null, llmModel: usedModel ? llm.options.model : null, catalog: catalogLabel(env) });
      } catch (error) {
        if (error instanceof FullChatError) { const code=error.code==='configuration'?'configuration':'agent_unavailable';diagnose(code,503,error.routing);return json({error:'전체 채팅 Agent가 요청을 완료하지 못했어요. 조건은 바뀌지 않았어요. 다시 시도해주세요.',code,routing:error.routing},503); }
        if (error instanceof RouterInterpretationError) { diagnose('interpretation_unavailable',503,error.routing); return json({error:'조건 해석 서비스에 연결하지 못했어요. 조건은 바뀌지 않았어요. 다시 시도해주세요.',code:'interpretation_unavailable',routing:error.routing},503); }
        if (error instanceof ApiError) { if(error.status>=500)diagnose(error.code,error.status); if (error.status === 429) headers['Retry-After'] = '60'; return json({ error: error.message, code: error.code }, error.status); }
        diagnose(['invalid_input','invalid_interpretation','version_conflict'].includes(error?.code)?error.code:'unavailable',503);
        // Keep tokens, input and upstream response bodies out of logs and errors.
        return json({ error: '서버 응답을 처리하지 못했어요. 다시 시도해주세요.', code: 'unavailable' }, 503);
      }
    },
  };
}
export default createApi();
