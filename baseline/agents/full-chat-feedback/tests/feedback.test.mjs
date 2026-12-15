import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent, validReview } from '../index.mjs';
import { createSession } from '../../../src/index.mjs';
import { products } from '../../../examples/catalog.mjs';
const ready=()=>({...createSession('feedback'),state:{...createSession('feedback').state,recipients:['어머니'],quantity:1,same_product:true,budget:{amount_krw:50000,shipping_included:true,scope:'per_set'}}});
const run=(agent,extra={})=>agent.runTurn({session:ready(),products,request:{kind:'message',text:'조건을 수정해주세요',expectedVersion:0},...extra});
const pass={verdict:'pass',issues:[],feedback:''};
const revise=(issue,feedback)=>({verdict:'revise',issues:[issue],feedback});
const seq=actions=>async()=>{assert.ok(actions.length);return actions.shift();};
const finish={action:'respond',type:'result'};

test('review can reject an invented scent-category mapping and complete with a transparent limitation',async()=>{
 const session=ready();session.state.excluded_categories=['food','snack','coffee_tea','health'];
 const out=await run(createAgent({maxReviews:2,
   actor:seq([{action:'update_conditions',patch:{excluded_categories:[...session.state.excluded_categories,'beauty','decor']}},{action:'search_products'},{...finish,limitations:['scent_strength']}]),
   reviewer:seq([revise('unsupported_change','Scent strength is unavailable. Preserve categories, search and report the limitation.'),pass,pass]),
 }),{session,request:{kind:'message',text:'어',expectedVersion:0},pendingQuestion:'향이 강한 제품도 제외하고 추천할까요?'});
 assert.deepEqual(out.session,session);assert.deepEqual(out.limitations,['scent_strength']);assert.equal(out.routing.feedback.revisions,1);assert.equal(out.routing.stopReason,'complete');
});

test('an erroneous reviewer pass cannot approve a result before any current-turn tool',async()=>{
 const out=await run(createAgent({maxReviews:2,actor:seq([{...finish,limitations:['scent_strength']},{action:'search_products'},{...finish,limitations:['scent_strength']}]),reviewer:async()=>pass}));
 assert.equal(out.kind,'recommendation');assert.equal(out.routing.stopReason,'complete');
 assert.equal(out.routing.feedback.reviews[0].verdict,'revise');
 assert.deepEqual(out.routing.feedback.reviews[0].issues,['premature_finish']);
 assert.equal(out.routing.feedback.revisions,1);
});

test('a final unreviewed revision still cannot commit invented scent category exclusions',async()=>{
 const patch={action:'update_conditions',patch:{excluded_categories:['beauty','decor']}};
 const out=await run(createAgent({maxReviews:2,actor:seq([patch,patch,patch,{action:'search_products'},{...finish,limitations:['scent_strength']}]),reviewer:async()=>pass}),{request:{kind:'message',text:'향 강한 건 빼줘',expectedVersion:0}});
 assert.deepEqual(out.session,ready());assert.equal(out.routing.toolCalls,1);
 assert.equal(out.routing.feedback.revisions,2);assert.equal(out.routing.stopReason,'complete');
});

test('a search cannot be rejected as a repeated question or a premature response',async()=>{
 const out=await run(createAgent({actor:seq([{action:'search_products'},finish]),reviewer:seq([{verdict:'revise',issues:['unnecessary_question','premature_finish'],feedback:'Proceed with search_products.'},pass])}));
 assert.equal(out.routing.stopReason,'complete');assert.equal(out.routing.feedback.revisions,0);
});

test('ownership feedback returns to actor before executing unsupported patch',async()=>{
 const actor=seq([{action:'update_conditions',patch:{preferences:['type:coffee','category:coffee_tea']}},{action:'clarify',question:'받는 분의 취향인가요?'}]);
 const out=await run(createAgent({actor,reviewer:async()=>revise('ownership','Clarify the owner of this preference.')}));
 assert.equal(out.kind,'question');assert.deepEqual(out.session,ready());assert.equal(out.routing.llmCalls,3);assert.equal(out.routing.toolCalls,0);assert.equal(out.routing.feedback.revisions,1);
});

test('completion feedback repairs acknowledge after tools and preserves valid staged changes',async()=>{
 const seen=[];
 const actions=[{action:'update_conditions',patch:{budget:{amount_krw:70000}}},{action:'respond',type:'acknowledge'},finish];
 const out=await run(createAgent({actor:async input=>{seen.push(input);return actions.shift();},reviewer:seq([pass,revise('premature_finish','Use respond type=result for the existing tool observation.')])}));
 assert.equal(out.session.state.budget.amount_krw,70000);assert.equal(out.routing.llmCalls,5);assert.equal(out.routing.feedback.reviewCalls,2);assert.equal(out.routing.feedback.actorCalls,3);assert.ok(seen[2].validationFeedback);assert.equal(out.result.cards[0].id,'premium');
});

test('two-review mode rechecks a rejected revision, not a passing first action',async()=>{
 const actions=[{action:'update_conditions',patch:{delivery_by:'2026-02-30'}},{action:'clarify',question:'유효한 날짜를 알려주세요.'}];
 const out=await run(createAgent({maxReviews:2,actor:seq(actions),reviewer:seq([revise('invalid_value','Clarify an impossible date.'),pass])}));
 assert.equal(out.routing.llmCalls,4);assert.equal(out.routing.feedback.reviews[1].round,2);assert.equal(out.session.state.delivery_by,null);
 const normal=await run(createAgent({maxReviews:2,actor:seq([{action:'search_products'},finish]),reviewer:seq([pass,pass])}));
 assert.equal(normal.routing.llmCalls,4);assert.ok(normal.routing.feedback.reviews.every(r=>r.round===1));
});

test('the second and third prompts use diagnosed failures to recover a compound request', async () => {
 const session = ready();
 session.state.excluded_categories = ['food'];
 const text = '자격시험에합격하셔서７만원까지보고있어.근데예전에는장난감을좋아했는데이제는질색이라빼고, 평소 취향은 잘 모르겠어.'.normalize('NFD');
 const normalized = '자격시험에합격하셔서7만원까지보고있어.근데예전에는장난감을좋아했는데이제는질색이라빼고, 평소 취향은 잘 모르겠어.';
 const broad = { action: 'clarify', question: '어떤 요청인지 더 구체적으로 알려주세요.' };
 const partial = { action: 'update_conditions', patch: { occasion: '합격', budget: { amount_krw: 70000 } } };
 const corrected = { ...partial, patch: { ...partial.patch, excluded_categories: ['food', 'toy'] } };
 const calls = [];
 const responses = [broad, pass, partial, revise('missing_constraint', 'The user also excluded toys. Preserve the food exclusion.'), corrected, finish, pass];
 const agent = createAgent({
   maxReviews: 2,
   env: { LLM_PROVIDER: 'openai-compatible', LLM_BASE_URL: 'https://llm.example/v1', LLM_API_KEY: 'fixture' },
   fetcher: async (_url, options) => {
     const { messages } = JSON.parse(options.body);
     const input = JSON.parse(messages[1].content);
     calls.push({ system: messages[0].content, input });
     assert.equal(input.text, text);
     if (input.attempt === 3) {
       assert.equal(input.requestHints.normalized, normalized);
       assert.ok(input.requestHints.clauseTokens[0].includes('7'));
       assert.deepEqual(input.requestHints.clauseTokens.slice(0, 3).map(tokens => tokens.join('')), [
         '자격시험에합격하셔서7만원까지보고있어',
         '근데예전에는장난감을좋아했는데',
         '이제는질색이라빼고',
       ]);
     } else {
       assert.equal(input.requestHints, undefined);
     }
     assert.ok(responses.length);
     return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(responses.shift()) } }] });
   },
 });
 const out = await run(agent, {
   session,
   request: { kind: 'message', text, expectedVersion: 0 },
 });
 assert.equal(out.kind, 'recommendation');
 assert.equal(out.routing.llmCalls, 7);
 assert.equal(out.routing.feedback.revisions, 2);
 assert.equal(out.routing.toolCalls, 1);
 assert.deepEqual(out.session.state, {
   ...session.state, occasion: '합격', budget: { ...session.state.budget, amount_krw: 70000 },
   excluded_categories: ['food', 'toy'],
 });
 assert.match(calls[0].system, /Attempt 1.*direct interpretation/);
 assert.match(calls[1].system, /First review.*concrete diagnosis/);
 assert.match(calls[2].system, /Attempt 2.*split the request/);
 assert.deepEqual(calls[2].input.previousAction, broad);
 assert.deepEqual(calls[2].input.validationFeedback.issues, ['unnecessary_question']);
 assert.match(calls[3].system, /Second review.*independently reconstruct/);
 assert.deepEqual(calls[3].input.earlierAttempts.map(step => step.action), [broad]);
 assert.match(calls[4].system, /Attempt 3.*reconstruct from evidence/);
 assert.match(calls[4].system, /Use requestHints/);
 assert.deepEqual(calls[4].input.earlierAttempts.map(step => step.action), [broad, partial]);
 assert.match(calls[4].input.validationFeedback.feedback, /excluded toys/);
 assert.equal(calls[4].input.state.budget.amount_krw, 50000);
 assert.match(calls[5].system, /Attempt 1/);
 assert.equal(calls[5].input.earlierAttempts, undefined);
 assert.doesNotMatch(JSON.stringify(out.routing), /excluded toys|어떤 요청인지/);
});

test('a required ambiguity ends with one specific question and leaves the confirmed conditions intact', async () => {
 const ambiguous = { action: 'clarify', question: '말씀하신 내용을 다시 알려주세요.' };
 const specific = { action: 'clarify', question: '알레르기가 있는 받는 분이 두 분 중 누구인가요?' };
 const out = await run(createAgent({
   maxReviews: 2, actor: seq([ambiguous, ambiguous, specific]), reviewer: seq([pass, pass]),
 }), { request: { kind: 'message', text: '어머니 선물인데 두 분 중 한 분만 알레르기가 있어.', expectedVersion: 0 } });
 assert.equal(out.question, specific.question);
 assert.deepEqual(out.session, ready());
 assert.equal(out.routing.toolCalls, 0);
 assert.equal(out.routing.feedback.revisions, 2);
});

test('a third generic question falls back without applying rejected changes', async () => {
 const broad = { action: 'clarify', question: '요청을 다시 알려주세요.' };
 const reject = revise('invalid_value', 'The proposed date does not exist.');
 const out = await run(createAgent({
   maxReviews: 2,
   actor: seq([{ action: 'update_conditions', patch: { delivery_by: '2026-02-30' } }, broad, broad]),
   reviewer: seq([reject, pass]),
 }));
 assert.equal(out.kind, 'question');
 assert.notEqual(out.question, broad.question);
 assert.equal(out.routing.llmCalls, 5);
 assert.deepEqual(out.session, ready());
});

test('a final revision cannot execute a previously rejected mutation by reordering its fields', async () => {
 const patch = { action: 'update_conditions', patch: { preferences: ['category:toy'], budget: { amount_krw: 70000 } } };
 const out = await run(createAgent({
   maxReviews: 2,
   actor: seq([patch, patch, { action: 'update_conditions', patch: { budget: { amount_krw: 70000 }, preferences: ['category:toy'] } }]),
   reviewer: async () => revise('ownership', 'The giver mentioned their own taste.'),
 }));
 assert.equal(out.kind, 'question');
 assert.equal(out.routing.toolCalls, 0);
 assert.deepEqual(out.session, ready());
});

test('shared actual-call budget rolls back rather than executing an unreviewed initial action',async()=>{
 const out=await run(createAgent({maxCalls:1,actor:seq([{action:'update_conditions',patch:{budget:{amount_krw:70000}}}]),reviewer:async()=>{throw Error('unexpected');}}));
 assert.equal(out.routing.llmCalls,1);assert.equal(out.routing.feedback.limitReached,true);assert.deepEqual(out.session,ready());assert.equal(out.kind,'question');
});

test('reviewer failure/malformed output cannot commit a staged patch or expose raw errors',async()=>{
 const actor=seq([{action:'update_conditions',patch:{budget:{amount_krw:70000}}},finish]);
 const reviewer=seq([pass,{verdict:'pass',issues:['private raw data'],feedback:'secret'}]);
 await assert.rejects(run(createAgent({actor,reviewer})),error=>error.routing.llmCalls===4&&!error.message.includes('secret'));
 assert.equal(validReview({verdict:'pass',issues:[],feedback:'unstructured reasoning'}),false);
});

test('whole deadline and caller cancellation include reviewer calls',async()=>{
 await assert.rejects(run(createAgent({timeoutMs:10,actor:async()=>({action:'search_products'}),reviewer:()=>new Promise(()=>{})})),e=>e.code==='timeout'&&e.routing.feedback.reviewCalls===1);
 const c=new AbortController();const pending=run(createAgent({actor:async()=>({action:'search_products'}),reviewer:()=>new Promise(()=>{})}),{signal:c.signal});setTimeout(()=>c.abort(),5);await assert.rejects(pending,e=>e.code==='aborted');
});

test('explicit host operations keep zero model calls',async()=>{
 const out=await run(createAgent({actor:async()=>{throw Error('unexpected');}}),{request:{kind:'patch',expectedVersion:0,patch:{budget:{amount_krw:70000}}}});
 assert.equal(out.session.state.budget.amount_krw,70000);assert.equal(out.routing.llmCalls,0);assert.equal(out.routing.agent,'full-chat-feedback-1');
});

test('multi-round revision still uses the same server date and state checks',async()=>{
 const out=await run(createAgent({maxReviews:2,actor:seq([{action:'update_conditions',patch:{delivery_by:'2026-02-30'}},{action:'update_conditions',patch:{delivery_by:'2026-02-31'}},{action:'clarify',question:'날짜를 확인해주세요.'}]),reviewer:seq([revise('invalid_value','Invalid date.'),revise('invalid_value','Still an invalid date.')])}));
 assert.equal(out.routing.llmCalls,5);assert.equal(out.routing.feedback.revisions,2);assert.deepEqual(out.session,ready());
});
