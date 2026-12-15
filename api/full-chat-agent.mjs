import { createAgent } from '../baseline/agents/full-chat/index.mjs';
import { createSession, runTurn as coreTurn } from '../baseline/src/index.mjs';
import { engineState, publicState, finishSingle, singleQuestion } from '../lib/single-gift.mjs';
import { APP_RANKING, recommend, budgetCost } from '../lib/engine.mjs';
import { FRAGRANCE_NOTICE, FRAGRANCE_TAG } from '../lib/fragrance.mjs';
import { optionalOccasionQuestion } from '../baseline/agents/full-chat/capabilities.mjs';
import { FULL_CHAT_RETRY, REVIEW_RETRY } from '../baseline/agents/full-chat/prompts.mjs';
export { FullChatError } from '../baseline/agents/full-chat/index.mjs';

const resend = '이번 요청을 적용하지 못했어요. 다시 보내거나 선물 조건에서 바꿔주세요.';
const retryMessages = new Set([FULL_CHAT_RETRY, REVIEW_RETRY, resend]);
export function fullChatIssues(issues) {
  return issues.filter(issue => !retryMessages.has(issue) && !optionalOccasionQuestion(issue));
}

function userQuestion(question, feedback) {
  if (feedback && retryMessages.has(question)) return resend;
  if (/\boccasion\b/i.test(question) && !/[가-힣]/.test(question)) return '선물하는 상황을 한 가지로 알려주세요.';
  return question.replace(/\boccasion\b/gi, '상황');
}

const conversation={
  greeting:'안녕하세요! 받는 분과 예산을 알려주시면 선물을 함께 골라드릴게요.',
  thanks:'도움이 되었다니 기뻐요. 더 비교하거나 바꾸고 싶은 조건이 있으면 알려주세요.',
  help:'받는 분·예산·취향·제외 조건을 알려주세요. 상품 추천, 추천 이유 설명, 가상 예산 비교를 도와드릴 수 있어요.',
  acknowledge:'네, 이어서 궁금한 점이나 바꾸고 싶은 선물 조건을 알려주세요.',
};
// Treat a stated dislike for toys as an exclusion, including casual phrases such as
// “장난감 같은 거 싫어한다”, even when the model leaves the category unchanged.
const toyExclusion = /(?:장난감|완구|레고)(?:\s*같은\s*(?:것|거|종류))?\s*(?:은|는|도|을|를)?\s*(?:싫어(?!하지|하진|하는 건 아니)|안\s*좋아|좋아하지\s*않|제외(?!하지|할 필요)|빼(?!지 마|지마)|말고)/;
function excludeToys(state) {
  return {
    ...state,
    excluded_categories:[...new Set([...state.excluded_categories, 'toy'])],
    preferences:state.preferences.filter(value => value !== 'category:toy'),
  };
}

export async function prototypeFullChatTurn(input,products,{env,fetcher,signal,decide,agentFactory=createAgent,ranking=APP_RANKING,...limits}={}) {
  const before=input.state;
  const catalog=products.map(p=>({...p,rating_count:p.rating_count??0}));
  const toysExcluded = ranking.includeBirthdayGiftHistory && input.operation === 'turn' && toyExclusion.test(input.text);
  const session={...createSession('prototype-request'),state:engineState(toysExcluded ? excludeToys(before) : before)};
  const request={expectedVersion:0,...(input.operation==='turn'?{kind:'message',text:input.text}:input.operation==='conditions'?{kind:'patch',patch:input.routerPatch??input.patch}:{kind:'view'})};
  const pending=singleQuestion({state:before,issues:input.issues});
  const output=await agentFactory({env,fetcher,decide,ranking,...limits}).runTurn({session,request,products:catalog,pendingQuestion:input.issues[0]??(pending.key?pending.text:''),history:input.history??[],signal});
  const resolved=publicState(output.session.state);
  const state=toysExcluded ? excludeToys(resolved) : resolved;
  let issues=[];
  if(output.kind==='question') {
    const missing=await coreTurn({session:output.session,products:catalog,request:{kind:'view',expectedVersion:output.session.version}});
    if(missing.kind!=='question'||missing.question!==output.question) issues=[userQuestion(output.question, output.routing.agent.startsWith('full-chat-feedback'))];
  }
  if(input.operation==='conditions'&&input.clearIssues===false) issues=input.issues;
  if(output.kind==='conversation') issues=input.issues;
  // A retry notice is not a question about the gift: keeping it out of issues leaves the
  // current recommendation cards on screen while the notice is shown as the message.
  const retryOnly=issues.length===1&&issues[0]===resend;
  if(retryOnly) issues=input.issues;
  const turn=finishSingle(before,state,issues,products,ranking);
  let message=turn.message;
  if(retryOnly) message=resend;
  else if(output.kind==='conversation') message=conversation[output.responseType];
  else if(output.kind==='comparison') {
    const amount=output.evaluatedState.budget.amount_krw;
    const summary=output.result.cards.length?output.result.cards.map(p=>`${p.rank}위 ${p.name} (${p.budget_cost_krw.toLocaleString('ko-KR')}원)`).join(', '):'조건에 맞는 상품이 없습니다.';
    message=`예산을 ${amount.toLocaleString('ko-KR')}원으로 가정해 비교했어요. ${summary}\n현재 예산은 그대로입니다. 적용하려면 예산을 변경해 달라고 알려주세요.`;
  } else if(output.intent==='explain'&&output.result) {
    // Explain the cards the app shows (lib engine), not the agent's internal snapshot ranking, so the
    // explanation never names an item that the display filters (e.g. a scented or nut product).
    const core=engineState(state),shown=recommend(products,core,ranking).items;
    message=shown.length&&core.budget.amount_krw!==null?shown.map((p,i)=>`${i+1}위 ${p.name}: 적용 비용 ${budgetCost(p,core).toLocaleString('ko-KR')}원, 예산 상한 ${core.budget.amount_krw.toLocaleString('ko-KR')}원 이하입니다. 선호 점수 ${p.score}점입니다.`).join('\n')+'\n선호가 같으면 명절에는 선물세트를 우선해요. 그 안에서 예산에 가까운 가격대, 받는 분에게 어울리는 상품군, 리뷰 수를 비교해요.':output.result.message;
  }
  if((output.kind==='comparison'||output.intent==='explain')&&output.result?.notice) message+=`\n${output.result.notice}`;
  if(state.preferences.includes(FRAGRANCE_TAG)) {
    if(!message.includes(FRAGRANCE_NOTICE))message+='\n'+FRAGRANCE_NOTICE;
  } else if(output.limitations?.includes('scent_strength')) message+='\n향 강도 정보가 없어 ‘향이 강한 제품 제외’는 확인·적용하지 못했어요. 나머지 조건으로 조회한 결과이며, 향은 상품 상세 정보에서 확인해 주세요.';
  return {...turn,message,mode:output.routing.llmCalls?'llm':'rules',agent:output.routing.agent,routing:output.routing};
}
