import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../worker.mjs';
import { singleInitial } from '../../lib/single-gift.mjs';
import { products } from '../../baseline/examples/catalog.mjs';
const env={CHAT_AGENT:'full-chat',LLM_PROVIDER:'openai-compatible',LLM_API_KEY:'synthetic-secret',SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',IP_LIMITER:{limit:async()=>({success:true})},USER_LIMITER:{limit:async()=>({success:true})}};
const session=()=>({state:{...singleInitial(),recipients:['어머니'],budget:{amount_krw:50000,shipping_included:true}},issues:[]});
const request=body=>new Request('https://test/api/chat',{method:'POST',headers:{Authorization:'Bearer synthetic.jwt','Content-Type':'application/json'},body:JSON.stringify({operation:'turn',session:session(),text:'추천해줘',history:[],...body})});
function fixture(patches = {}) {
 let calls=0;
 const api=createApi({catalog:async()=>products,fetcher:async(url,options)=>{
  if(String(url).includes('/auth/v1/user'))return Response.json({id:'owner',role:'authenticated'});
  calls++;
  const messages=JSON.parse(options.body).messages,context=JSON.parse(messages[1].content);
  const patch=patches[context.text];
  const result=messages[0].content.includes('action reviewer')?{verdict:'pass',issues:[],feedback:''}
    :context.observations.length?{action:'respond',type:'result'}
    :patch?{action:'update_conditions',patch}:{action:'search_products'};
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
test('condition edits and view hydration honor selection and mode stays isolated per request',async()=>{
 const f=fixture();
 const responses=await Promise.all(['a-router','full-chat-feedback-2'].map(agentMode=>f.api.fetch(request({agentMode,operation:'conditions',patch:{budget:{amount_krw:70000}}}),env)));
 const data=await Promise.all(responses.map(r=>r.json()));assert.deepEqual(data.map(d=>d.agent),['a-router','full-chat-feedback-2']);assert.ok(data.every(d=>d.session.state.budget.amount_krw===70000));assert.equal(f.calls(),0);
 const view=await (await f.api.fetch(request({operation:'view',agentMode:'a-router'}),env)).json();assert.equal(view.agent,'a-router');
});

test('birthday is captured before the recipient and survives follow-ups in A, B and C',async()=>{
 const patches={'친구에게':{recipients:['친구']},'3만원 배송비 포함':{budget:{amount_krw:30000,shipping_included:true}}};
 const f=fixture(patches);
 for(const agentMode of ['a-router','full-chat','full-chat-feedback-2']) {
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

test('A, B and C capture explicit situations phrased as everyday sentences',async()=>{
 const f=fixture();
 for(const agentMode of ['a-router','full-chat','full-chat-feedback-2']) {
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
