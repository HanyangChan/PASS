import {initial,apply,differences,recommend} from './engine.mjs';
import {conversationTurn,nextQuestion} from './conversation.mjs';
import {holidayAliases,normalizeGiftOccasion} from './condition-compat.mjs';
import {extractableOccasionSource} from './occasions.mjs';
import {priceBand,teacherGiftNotice} from './price-bands.mjs';
export function publicState(s){const {quantity,same_product,budget,...rest}=s;const {scope,...cost}=budget;return {...rest,occasion:normalizeGiftOccasion(rest.occasion),budget:cost};}
export const singleInitial=()=>publicState(initial());
export const engineState=s=>({...s,quantity:1,same_product:true,budget:{...s.budget,scope:'per_set'}});
export const giftOccasions=Object.freeze(['명절','생일','합격','기념일','수험']);
const occasionReplyPattern=new RegExp(`^(?:선물하는 날은\\s*)?(${[...giftOccasions,...holidayAliases].join('|')}|${extractableOccasionSource()})(?:\\s*(?:선물(?:로)?(?:\\s*(?:추천(?:해\\s*줘|해주세요)?|골라줘))?|이라(?:서)?요?|이(?:에요|야|요)|입니다|으로|로|요))?[.!]*$`);
export const occasionReply=text=>normalizeGiftOccasion(occasionReplyPattern.exec(text.trim())?.[1]??null);
const shippingClarification=q=>/^(?:예산(?:\s*[\d,만천 원]+)?에?\s*)?배송비(?:도|가|를|는)?\s*포함(?:할까요|되나요|인가요|하나요|할까|해요|하실 건가요)\s*[?？.]?$/.test(q.trim());
const budgetAmountClarification = text => /^(?:(?:선물\s*하나(?:에|의)?\s*)?예산(?:은|이|을)?\s*)?(?:최대\s*)?얼마(?:까지|로|를|가|나)?\s*(?:(?:생각|예상|계획)(?:하고\s*계세요|하시나요|하세요|하셨나요|하셨어요)|쓰고\s*싶으세요|쓰실\s*건가요|쓸까요|정할까요|인가요|예요|에요|로\s*할까요|정도인가요)\s*[?？.]?$/.test(text.trim());
function normalizedSession(session){return {...session,issues:session.issues.filter(q=>!shippingClarification(q))};}
export function singleQuestion(session) {
 const question=nextQuestion({...normalizedSession(session),state:engineState(session.state)});
 const needsAmount = question.key==='amount' || (question.key==='issue' &&
  session.state.budget.amount_krw===null && budgetAmountClarification(question.text));
 if(!needsAmount)return question;
 // A known relationship suggests its usual range; otherwise the generic choices stay.
 const band=priceBand(session.state.recipients,normalizeGiftOccasion(session.state.occasion));
 if(!band)return {...question,key:'amount',choices:['5만 원','10만 원','20만 원']};
 const won=n=>`${n/10000}만 원`,mid=Math.round((band.min+band.max)/20000)*10000;
 const usual=band.relation==='선생님'?'졸업한 선생님께는':`${band.label}${session.state.occasion?` ${normalizeGiftOccasion(session.state.occasion)}`:''} 선물은`;
 return {...question,key:'amount',text:`${question.text} ${usual} 보통 ${won(band.min)}~${won(band.max)} 정도예요.`,choices:[...new Set([won(band.min),won(mid),won(band.max)])]};
}
export function finishSingle(before,state,issues,products,ranking){const question=singleQuestion({state,issues});const changes=differences(before,state);const summary=[state.recipients.join('·'),state.occasion,state.budget.amount_krw?`선물 하나 예산 ${state.budget.amount_krw.toLocaleString('ko-KR')}원 이하`:null,state.budget.shipping_included===null?null:state.budget.shipping_included?'배송비 포함':'배송비 별도'].filter(Boolean).join(' · ');return {session:{state,issues},changes,question,message:[changes.length?`이렇게 이해했어요: ${summary}.`:null,question.key?question.text:recommend(products,engineState(state),ranking).message,teacherGiftNotice(state.recipients,normalizeGiftOccasion(state.occasion))].filter(Boolean).join('\n')};}
export function singleTurn(session,text,products){const occasion=occasionReply(text);if(occasion)return finishSingle(session.state,{...session.state,occasion},session.issues,products);const turn=conversationTurn({...session,state:engineState(session.state)},text,products);const state=publicState(turn.session.state);const issues=turn.session.issues.filter(q=>!q.includes('한 세트 이상')&&
 !(state.budget.amount_krw!==null&&budgetAmountClarification(q)));return finishSingle(session.state,state,issues,products);}
const cleanReply=text=>text.trim().replace(/[.!?]+$/,'').replace(/\s+/g,' ');
export function explicitShippingReply(text) {
 const reply=cleanReply(text);
 if (/^배송비\s*포함(?:해\s*(?:줘|주세요)|요)?$/.test(reply)) return true;
 if (/^(?:상품\s*값만|배송비\s*(?:별도|제외|따로))(?:요)?$/.test(reply)) return false;
 return null;
}
const yesReplies=new Set(['네','예','응','그래','좋아','좋아요','포함해줘','포함']);
const noReplies=new Set(['아니','아니요','아뇨','빼줘','제외','별도']);
export function fastRuleTurn(input,products){
 const session=normalizedSession({state:input.state,issues:input.issues});
 const question=singleQuestion(session);const reply=cleanReply(input.text);
 if(input.source==='quick_reply'&&question.choices.includes(input.text.trim()))return singleTurn(session,input.text.trim(),products);
 if(question.key==='shipping'&&(yesReplies.has(reply)||noReplies.has(reply))){
  return singleTurn(session,yesReplies.has(reply)?'배송비 포함':'상품값만',products);
 }
 return null;
}
