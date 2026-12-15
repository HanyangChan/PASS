import { createAgent } from './index.mjs';
import { createSession } from '../../src/index.mjs';
import { products } from '../../examples/catalog.mjs';
const session=createSession('feedback-demo');session.state={...session.state,recipients:['어머니'],quantity:1,same_product:true,budget:{amount_krw:50000,scope:'per_set',shipping_included:true}};
const actions=[
  {action:'clarify',question:'조건을 다시 구체적으로 알려주세요.'},
  {action:'update_conditions',patch:{budget:{amount_krw:70000}}},
  {action:'update_conditions',patch:{budget:{amount_krw:70000},excluded_categories:['toy']}},
  {action:'respond',type:'result'},
];
const pass={verdict:'pass',issues:[],feedback:''};
const reviews=[pass,{verdict:'revise',issues:['missing_constraint'],feedback:'The user also explicitly excluded toys.'},pass];
const agent=createAgent({maxReviews:2,actor:async()=>actions.shift(),reviewer:async()=>reviews.shift()});
const out=await agent.runTurn({session,products,request:{kind:'message',text:'7만 원까지 괜찮고 장난감은 빼줘. 취향은 잘 모르겠어.',expectedVersion:0}});
console.log(JSON.stringify({demo:'mock actor/reviewer; real core checks',output:out},null,2));
