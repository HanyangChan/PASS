import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../worker.mjs';
import { singleInitial } from '../../lib/single-gift.mjs';
import { products } from '../../baseline/examples/catalog.mjs';
import { birthdayGiftHistory } from '../../lib/birthday-gift-history.mjs';
const env={CHAT_AGENT:'full-chat',LLM_PROVIDER:'openai-compatible',LLM_API_KEY:'synthetic-secret',SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',IP_LIMITER:{limit:async()=>({success:true})},USER_LIMITER:{limit:async()=>({success:true})}};
const session=()=>({state:{...singleInitial(),recipients:['어머니'],budget:{amount_krw:50000,shipping_included:true}},issues:[]});
const request=body=>new Request('https://test/api/chat',{method:'POST',headers:{Authorization:'Bearer synthetic.jwt','Content-Type':'application/json'},body:JSON.stringify({operation:'turn',session:session(),text:'추천해줘',history:[],...body})});
function fixture({ actor, review, demoAccess } = {}) {
 let calls=0;
 const api=createApi({catalog:async()=>products,demoAccess,fetcher:async(url,options)=>{
  if(String(url).includes('/auth/v1/user'))return Response.json({id:'owner',role:'authenticated'});
  calls++;
  const messages=JSON.parse(options.body).messages,context=JSON.parse(messages[1].content);
  const prompt=messages[0].content;
  const result=prompt.includes('action reviewer')
   ? review?.(context,prompt) ?? {verdict:'pass',issues:[],feedback:''}
   : actor?.(context,prompt) ?? (context.observations.length ? {action:'respond',type:'result'} : {action:'search_products'});
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]});
 }});
 return {api,calls:()=>calls};
}
test('request agentMode selects the actual agent without changing the server default',async()=>{
 const f=fixture();
 for(const [mode,expectedCalls] of [['a-router',0],['full-chat',2],['full-chat-feedback-2',4]]) {
  const before=f.calls();const response=await f.api.fetch(request({agentMode:mode}),env);const data=await response.json();
  assert.equal(response.status,200);assert.equal(data.agent,mode);assert.equal(data.routing.agent,mode);assert.equal(f.calls()-before,expectedCalls);assert.deepEqual(data.session,session());
 }
 const fallback=await (await f.api.fetch(request({}),env)).json();assert.equal(fallback.agent,'full-chat');assert.equal(env.CHAT_AGENT,'full-chat');
});
test('unrecognized request modes fail before any model call',async()=>{
 const f=fixture();
 for(const agentMode of ['langgraph-advisors','legacy','full-chat-feedback-1','invalid',null,{},1]) {
  const response=await f.api.fetch(request({agentMode}),env);assert.equal(response.status,400);assert.equal((await response.json()).code,'invalid_request');
 }
 assert.equal(f.calls(),0);
});
test('local demo chat uses the same B and C agents with its own session', async () => {
 const f = fixture({ demoAccess: { session: req => req.headers.get('cookie') === 'demo=signed' ? 'browser-session' : null } });
 const demoRequest = (agentMode, cookie) => new Request('https://test/api/demo/chat', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
  body: JSON.stringify({ operation: 'turn', session: session(), text: '추천해줘', history: [], agentMode }),
 });
 assert.equal((await fixture().api.fetch(demoRequest('full-chat', 'demo=signed'), env)).status, 404);
 assert.equal((await f.api.fetch(demoRequest('full-chat'), env)).status, 401);
 assert.equal((await f.api.fetch(demoRequest('a-router', 'demo=signed'), env)).status, 400);
 assert.equal((await f.api.fetch(demoRequest('full-chat', 'demo=signed'), { ...env, LLM_API_KEY: '' })).status, 503);
 assert.equal(f.calls(), 0);
 for (const [mode, calls] of [['full-chat', 2], ['full-chat-feedback-2', 4]]) {
  const before = f.calls();
  const response = await f.api.fetch(demoRequest(mode, 'demo=signed'), env);
  assert.equal(response.status, 200);
  const turn = await response.json();
  assert.equal(turn.agent, mode);
  assert.equal(turn.mode, 'llm');
  assert.equal(f.calls() - before, calls);
 }
});
test('condition edits and view hydration honor selection and mode stays isolated per request',async()=>{
 const f=fixture();
 const responses=await Promise.all(['a-router','full-chat-feedback-2'].map(agentMode=>f.api.fetch(request({agentMode,operation:'conditions',patch:{budget:{amount_krw:70000}}}),env)));
 const data=await Promise.all(responses.map(r=>r.json()));assert.deepEqual(data.map(d=>d.agent),['a-router','full-chat-feedback-2']);assert.ok(data.every(d=>d.session.state.budget.amount_krw===70000));assert.equal(f.calls(),0);
 const view=await (await f.api.fetch(request({operation:'view',agentMode:'a-router'}),env)).json();assert.equal(view.agent,'a-router');
});


test('birthday is captured before the recipient and survives follow-ups in the survey rules mode',async()=>{
 const patches={'친구에게':{recipients:['친구']},'3만원 배송비 포함':{budget:{amount_krw:30000,shipping_included:true}}};
 const f=fixture({actor(context) {
  const patch=patches[context.text];
  if (patch && !context.observations.length) return {action:'update_conditions',patch};
 }});
 for(const agentMode of ['a-router']) {
  let current={state:singleInitial(),issues:[]};
  for(const text of ['생일 선물을 주려고해',...Object.keys(patches)]) {
   const previousCalls=f.calls();
   const response=await f.api.fetch(request({agentMode,session:current,text}),env);
   const data=await response.json();
   assert.equal(response.status,200,agentMode);
   assert.equal(data.agent,agentMode);
   assert.equal(data.session.state.occasion,'생일',`${agentMode}: ${text}`);
   if(text==='생일 선물을 주려고해') assert.equal(f.calls(),previousCalls);
   current=data.session;
  }
  assert.deepEqual(current.state.recipients,['친구']);
  assert.equal(current.state.budget.amount_krw,30000);
  assert.equal(current.state.budget.shipping_included,true);
 }
});

test('The survey rules mode captures explicit situations phrased as everyday sentences',async()=>{
 const f=fixture();
 for(const agentMode of ['a-router']) {
  for(const [text, occasion, recipient] of [
   ['친구가 생일이라 선물을 찾고있어','생일','친구'],
   ['동생이 졸업해서 선물을 찾고 있어','졸업','동생'],
   ['동료가 집들이라 선물을 찾고 있어','집들이','동료'],
   ['부모님께 설 선물을 드리려고 해요','명절','부모님'],
  ]) {
   const response=await f.api.fetch(request({agentMode,session:{state:singleInitial(),issues:[]},text}),env);
   const data=await response.json();
   assert.equal(response.status,200);
   assert.equal(data.agent,agentMode);
   assert.equal(data.session.state.occasion,occasion);
   assert.deepEqual(data.session.state.recipients,[recipient]);
  }
 }
 assert.equal(f.calls(),0);
});

test('B and C receive the full original sentence with instructions to save all the stated conditions', async () => {
 const cases = [
  {text:'친구가 생일이라 선물을 주려고해', recipients:['친구'], patch:{occasion:'생일'}, question:'amount'},
  {text:'친구에게 줄 생일 선물을 찾고 있어', recipients:[], patch:{recipients:['친구'], occasion:'생일'}, question:'amount'},
  {text:'배송비까지 15만 원인데, 생일을 맞은 친구한테 뭔가 챙겨주고 싶어', recipients:[],
   patch:{recipients:['친구'], occasion:'생일', budget:{amount_krw:150000, shipping_included:true}}, question:null},
 ];
 for (const agentMode of ['full-chat', 'full-chat-feedback-2']) {
  for (const {text,recipients,patch,question} of cases) {
   let reviewCount=0;
   const {api,calls}=fixture({
    actor(context,prompt) {
     assert.equal(context.text,text);
     assert.match(prompt,/never as a limit on which fields to read/);
     return context.observations.length ? {action:'respond',type:'result'} : {action:'update_conditions',patch};
    },
    review(context,prompt) {
     reviewCount++;
     assert.equal(context.text,text);
     assert.match(prompt,/when an update omits any new, explicit field/);
    },
   });
   const response=await api.fetch(request({
    agentMode,text,session:{state:{...singleInitial(),recipients},issues:[]},
   }),env);
   assert.equal(response.status,200);
   const data=await response.json();
   assert.ok(calls()>0);
   assert.equal(reviewCount>0,agentMode==='full-chat-feedback-2');
   assert.deepEqual(data.session.state.recipients,['친구']);
   assert.equal(data.session.state.occasion,'생일');
   assert.equal(data.session.state.budget.amount_krw,patch.budget?.amount_krw??null);
   assert.equal(data.view.question.key,question);
   if (agentMode==='full-chat-feedback-2' && !question) {
    assert.ok(data.view.result.items.some(item=>item.id===birthdayGiftHistory.product.id));
   }
  }
 }
});

test('C adds one logged-in birthday history recommendation at the 100,000 won threshold', async () => {
 const {api} = fixture();
 const id = birthdayGiftHistory.product.id;
 const birthday = { ...session().state, recipients: ['친구'], occasion: '생일', budget: { amount_krw: 100000, shipping_included: true } };
 const view = async (agentMode, state, extra = {}) => {
  const response = await api.fetch(request({ operation: 'view', agentMode, session: {state, issues: []}, ...extra }), env);
  assert.equal(response.status, 200);
  return response.json();
 };
 const mode = 'full-chat-feedback-2';
 const result = await view(mode, birthday);
 const items = result.view.result.items;
 assert.equal(items.length, 3);
 assert.equal(items.filter(item => item.id === id).length, 1);
 assert.equal(items.at(-1).total, 129900);
 assert.equal(items.at(-1).birthday_gift_history, true);
 assert.equal(items.at(-1).over_budget, true);
 assert.match(result.view.result.message, /예산을 초과/);
 assert.equal(result.session.state.budget.amount_krw, 100000);

 const withinBudget = await view(mode, {...birthday, budget: {...birthday.budget, amount_krw: 150000}});
 assert.equal(withinBudget.view.result.items.find(item => item.id === id)?.over_budget, undefined);
 assert.ok(withinBudget.view.result.items.some(item => item.id === id));

 const excluded = await view(mode, birthday, {operation: 'turn', text: '장난감 같은 거 싫어한다'});
 assert.ok(excluded.session.state.excluded_categories.includes('toy'));
 assert.ok(excluded.view.result.items.every(item => item.category !== 'toy'));
 assert.ok((await view(mode, excluded.session.state)).view.result.items.every(item => item.id !== id));

 for (const [agent, state] of [
  ['a-router', birthday], ['full-chat', birthday],
  [mode, {...birthday, budget: {...birthday.budget, amount_krw: 99999}}],
  [mode, {...birthday, recipients: ['동료']}],
  [mode, {...birthday, occasion: '집들이'}],
  [mode, {...birthday, excluded_categories: ['toy']}],
 ]) {
  assert.ok((await view(agent, state)).view.result.items.every(item => item.id !== id));
 }

 const guest = await api.fetch(new Request('https://test/api/chat', {
  method: 'POST', headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({operation: 'view', agentMode: mode, session: {state: birthday, issues: []}}),
 }), env);
 assert.equal(guest.status, 401);
});
