// QA 2026-12-15 (꼼꼼하게): follow-ups failed with "이번 요청을 적용하지 못했어요" although each
// executed change had passed review. These cases replay the routing seen on the deployed server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent, FEEDBACK_GUIDE } from '../index.mjs';
import { createAgent as createB } from '../../full-chat/index.mjs';
import { REVIEW_RETRY } from '../../full-chat/prompts.mjs';
import { createSession } from '../../../src/index.mjs';
import { products } from '../../../examples/catalog.mjs';

const ready=()=>({...createSession('qa'),state:{...createSession('qa').state,recipients:['어머니'],quantity:1,same_product:true,budget:{amount_krw:50000,shipping_included:true,scope:'per_set'}}});
const run=(agent,text,extra={})=>agent.runTurn({session:ready(),products,request:{kind:'message',text,expectedVersion:0},...extra});
const pass={verdict:'pass',issues:[],feedback:''};
const revise=(issue,feedback='Fix it.')=>({verdict:'revise',issues:[issue],feedback});
const seq=actions=>async()=>{assert.ok(actions.length,'no more scripted model replies');return actions.shift();};
const finish={action:'respond',type:'result'};

test('review budget exhausted after an approved update: the staged result is kept, not discarded', async () => {
  // Deployed routing for "술 관련된 건 빼고 좀 더 실용적인 걸로": u1r u2p u1r s2p r1r(missing_constraint) → limit.
  const update={action:'update_conditions',patch:{excluded_categories:['liquor'],preferences:['practical']}};
  const out=await run(createAgent({maxReviews:2,maxCalls:6,
    actor:seq([update,update,{action:'search_products'},finish,{action:'clarify',question:'실용적인 선물의 예시를 알려주세요.'}]),
    reviewer:seq([revise('unsupported_change'),pass,pass,revise('missing_constraint')]),
  }),'술 관련된 건 빼고 좀 더 실용적인 걸로 보여줘');
  assert.equal(out.kind,'recommendation');
  assert.notEqual(out.question,REVIEW_RETRY);
  assert.deepEqual(out.session.state.excluded_categories,['liquor']);
  assert.deepEqual(out.session.state.preferences,['practical']);
  assert.equal(out.routing.feedback.limitReached,true,'the limit is still recorded for diagnostics');
});

test('review budget exhausted before any tool ran: nothing is committed and the retry notice stays', async () => {
  const out=await run(createAgent({maxReviews:2,maxCalls:2,
    actor:seq([{action:'clarify',question:'어떤 선물을 원하시나요?'}]),reviewer:seq([revise('unnecessary_question')]),
  }),'아무거나');
  assert.equal(out.kind,'question');assert.equal(out.question,REVIEW_RETRY);assert.deepEqual(out.session,ready());
});

test('a why-question is answered by the explanation tool without a reviewer loop', async () => {
  // Deployed routing: e1r(wrong_tool) s2r(wrong_tool) → clarify "어떤 추천 결과의 1순위를 말씀하시나요?"
  const out=await run(createAgent({maxReviews:2,
    actor:seq([{action:'explain_recommendation'},finish]),reviewer:async()=>revise('wrong_tool'),
  }),'1순위는 왜 추천한 거야?');
  assert.equal(out.kind,'recommendation');assert.equal(out.intent,'explain');
  assert.equal(out.routing.feedback.reviewCalls,0,'server-verified action, no review needed');
});

test('repeating the explanation (or any executed action) finishes with the staged result in C only', async () => {
  // Deployed routing: e1p e1p → stop no_progress → "이번 요청을 적용하지 못했어요".
  const twice=()=>seq([{action:'explain_recommendation'},{action:'explain_recommendation'}]);
  const c=await run(createAgent({actor:twice(),reviewer:async()=>pass}),'추천 이유를 설명해 주세요 이거 왜 골랐어');
  assert.equal(c.kind,'recommendation');assert.equal(c.routing.stopReason,'repeated_action');
  const b=await run(createB({decide:twice()}),'추천 이유를 설명해 주세요 이거 왜 골랐어');
  assert.equal(b.routing.stopReason,'no_progress','빠르게 (B) keeps its original behaviour');
});

test('an out-of-contract patch goes back to the actor instead of failing the turn with 503', async () => {
  // Deployed: "팀원들 … 10명한테 … 개당 만원" and "부모님 결혼 30주년 … 두 분이 같이" → invalid_input → 503.
  const seen=[];
  const actor=async context=>{seen.push(context);return [
    {action:'update_conditions',patch:{recipients:['팀원'],budget:{amount_krw:10000,scope:'per_set'},quantity:10,same_product:true}},
    finish,
  ][seen.length-1];};
  const unnamed=ready();unnamed.state.recipients=[];
  const out=await run(createAgent({actor,reviewer:async()=>pass}),'팀원들 10명한테 돌릴 거라 개당 만원 정도로',{session:unnamed});
  assert.equal(out.kind,'recommendation');
  assert.deepEqual(out.session.state.recipients,['팀원']);
  assert.equal(out.session.state.budget.amount_krw,10000);
  assert.equal(out.session.state.quantity,1,'still one gift: quantity/scope from the model are dropped');

  const bad={action:'update_conditions',patch:{recipients:['부모님'],preferences:['for_couple']}};
  const contexts=[];
  const out2=await run(createAgent({actor:async context=>{contexts.push(context);return contexts.length===1?bad:contexts.length===2?{action:'update_conditions',patch:{recipients:['부모님']}}:finish;},reviewer:async()=>pass}),'부모님 결혼 30주년이라 두 분이 같이 쓰실 수 있는 걸로',{session:unnamed});
  assert.equal(out2.kind,'recommendation');
  assert.match(contexts[1].capabilityFeedback,/Unsupported value\(s\): for_couple/);
});

test('C actor guidance covers the wording that failed in QA; B prompt is not changed', () => {
  for (const phrase of ['N만원대','더 저렴한 걸로','개당 만원','선물 포장','1순위는 왜 추천했어','향수는 말고','시어머니']) assert.ok(FEEDBACK_GUIDE.includes(phrase), phrase);
});
