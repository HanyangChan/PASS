import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {singleInitial,singleTurn,singleQuestion,engineState,fastRuleTurn} from '../lib/single-gift.mjs';
import {validateRequest,llmTurn} from '../lib/llm.mjs';
const products=JSON.parse(readFileSync(new URL('./fixtures/food-demo.json',import.meta.url)));
const body=()=>({state:singleInitial(),issues:[],history:[],text:'어머니께 드릴 덜 단 선물, 배송비 포함 5만원까지'});
test('public session and questions have no quantity, same-product or budget scope',()=>{const state=singleInitial();assert.ok(!('quantity' in state));assert.ok(!('same_product' in state));assert.ok(!('scope' in state.budget));const r=singleTurn({state,issues:[]},'부모님 5만 원 상품값',products);assert.equal(r.question.key,null);assert.ok(!/세트|같은 상품/.test(r.message));});
test('old quantity wording never multiplies a single-gift budget or reappears in state',()=>{const r=singleTurn({state:singleInitial(),issues:[]},'손녀 네 세트 서로 다른 상품 상품값 총 10만 원',products);assert.equal(engineState(r.session.state).quantity,1);assert.equal(r.question.key,null);assert.ok(!r.changes.some(c=>c.field==='quantity'||c.field==='same_product'));});
test('LLM request validation rejects extra quantity, invalid date and oversized prompt',()=>{for(const mutate of [b=>b.state.quantity=4,b=>b.state.delivery_by='2026-02-30',b=>b.text='x'.repeat(1201)]){const b=body();mutate(b);assert.throws(()=>validateRequest(b));}});
test('Gemini structured output is validated and recommendation message is deterministic',async()=>{let sent,sentUrl,sentHeaders;const state={...singleInitial(),recipients:['어머니'],preferences:['less_sweet'],budget:{amount_krw:50000,shipping_included:true}};const r=await llmTurn(body(),products,{apiKey:'fake-test-key',fetcher:async(url,req)=>{sentUrl=url;sentHeaders=req.headers;sent=JSON.parse(req.body);return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({state,question:null})}]}}]});}});assert.equal(sentUrl,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent');assert.equal(sentHeaders['x-goog-api-key'],'fake-test-key');assert.equal(sent.generationConfig.responseMimeType,'application/json');assert.equal(r.session.state.budget.amount_krw,50000);assert.equal(r.question.key,null);assert.ok(!JSON.stringify(sent.generationConfig.responseJsonSchema).includes('quantity'));});
test('blocked and empty Gemini responses do not mutate current conditions',async()=>{const b=body(),saved=structuredClone(b);for(const data of [{promptFeedback:{blockReason:'SAFETY'}},{candidates:[{content:{parts:[]}}]}])await assert.rejects(()=>llmTurn(b,products,{apiKey:'test',fetcher:async()=>Response.json(data)}));assert.deepEqual(b,saved);});
test('model cannot silently drop a previously reported allergen',async()=>{const b=body();b.state.excluded_ingredients=['땅콩'];const output={...singleInitial(),recipients:['어머니'],budget:{amount_krw:50000,shipping_included:true}};const r=await llmTurn(b,products,{apiKey:'test',fetcher:async()=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify({state:output,question:null})}]}}]})});assert.deepEqual(r.session.state.excluded_ingredients,['땅콩']);assert.match(r.message,/성분/);});
test('current quick replies use the deterministic fast path',()=>{const input={...body(),text:'부모님',source:'quick_reply'};const r=fastRuleTurn(input,products);assert.deepEqual(r.session.state.recipients,['부모님']);assert.equal(r.question.key,'amount');});
test('short yes and no replies resolve the pending shipping question without an LLM',()=>{for(const [text,expected] of [['네',true],['아니',false]]){const input={...body(),text,source:'typed',state:{...singleInitial(),recipients:['동창'],budget:{amount_krw:50000,shipping_included:null}}};const r=fastRuleTurn(input,products);assert.equal(r.session.state.budget.shipping_included,expected);assert.equal(r.question.key,null);}});
test('free-form messages fall through to Gemini',()=>{const input={...body(),text:'동창에게 줄 덜 단 차 선물로 바꿔줘',source:'typed'};assert.equal(fastRuleTurn(input,products),null);});
test('Gemini shipping clarification uses fast replies and clears only the resolved question',()=>{
 const input={...body(),state:{...singleInitial(),recipients:['친구'],budget:{amount_krw:50000,shipping_included:null}},issues:['예산 5만 원에 배송비가 포함되나요?'],text:'아니',source:'typed'};
 assert.equal(singleQuestion({state:input.state,issues:input.issues}).key,'shipping');
 const r=fastRuleTurn(input,products);assert.equal(r.session.state.budget.shipping_included,false);assert.deepEqual(r.session.issues,[]);
 assert.equal(fastRuleTurn({...input,issues:['알레르기 성분을 알려주세요.']},products),null);
});
test('Gemini schema uses catalog categories and allergen names',async()=>{let schema;await llmTurn(body(),products,{apiKey:'k',fetcher:async(url,req)=>{schema=JSON.parse(req.body).generationConfig.responseJsonSchema;return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({state:singleInitial(),question:null})}]}}]});}});const s=schema.properties.state.properties;assert.ok(s.excluded_categories.items.enum.includes('coffee_tea'));assert.ok(!s.excluded_categories.items.enum.includes('hangwa'));assert.ok(s.excluded_ingredients.items.enum.includes('견과류'));assert.ok(s.preferences.items.enum.includes('category:jewelry'));});

test('a rephrased budget question keeps amount buttons and an amount resolves it',()=>{
 const clarification='예산은 얼마까지 생각하시나요?';
 const state={...singleInitial(),recipients:['부모님'],occasion:'명절'};
 const session={state,issues:[clarification]};
 // Parents at a holiday: the usual range (lib/price-bands.mjs) becomes the hint and the buttons.
 assert.deepEqual(singleQuestion(session),{key:'amount',text:`${clarification} 부모님 명절 선물은 보통 5만 원~15만 원 정도예요.`,choices:['5만 원','10만 원','15만 원']});
 const turn=fastRuleTurn({...session,text:'10만 원',source:'quick_reply'},products);
 assert.equal(turn.session.state.budget.amount_krw,100000);
 assert.deepEqual(turn.session.issues,[]);
 assert.equal(turn.question.key,'shipping');
 assert.equal(singleQuestion({state,issues:['알레르기 성분을 알려주세요.',clarification]}).key,'issue');
});
