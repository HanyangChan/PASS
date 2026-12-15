import { singleInitial } from '../../lib/single-gift.mjs';
import type { PastChat } from './chatHistory.ts';
import type { Gift } from './domain.ts';
import { sharedCoworkerGift } from './services/sharedMemory.ts';

type Example = {
  key: string;
  title: string;
  at: string;
  recipient: string;
  occasion: string;
  amount: number;
  request: string;
  reply: string;
  preferences: string[];
  recommendations: Gift[];
};

const examples: Example[] = [
  {
    key: 'friend-birthday', title: '친구 생일 선물 고르기', at: '2026-12-10T04:00:00Z',
    recipient: '친구', occasion: '생일', amount: 40000,
    request: '커피를 좋아하는 친구에게 줄 생일 선물 찾아줘. 배송비 포함 4만 원까지 생각해.',
    reply: '친구가 좋아하는 커피를 집에서도 편하게 즐길 수 있도록 예산 안에서 드립백 선물세트를 골랐어요.',
    preferences: ['category:coffee_tea', 'type:coffee'],
    recommendations: [
      { id: 'naver_6040048553', name: '이스티브 스페셜티 드립백 커피 세트', category: '커피·차', icon: 'coffee_tea', price: 28000, description: '드립백 커피 3종', shippingIncluded: true, source: 'engine' },
      { id: 'naver_5481857558', name: '룰리커피 드립백 커피 선물세트', category: '커피·차', icon: 'coffee_tea', price: 29500, description: '드립백 36개입', shippingIncluded: true, source: 'engine' },
    ],
  },
  {
    key: 'coworker-thanks', title: '직장 동료에게 감사 선물', at: '2026-12-08T04:00:00Z',
    recipient: '직장동료', occasion: '감사', amount: 70000,
    request: '문구를 좋아하는 직장 동료에게 감사 선물을 주고 싶어. 배송비 포함 7만 원 이하면 좋겠어.',
    reply: '업무 중 자주 쓸 수 있는 만년필과 다이어리를 골랐어요. 둘 다 배송비를 포함해도 7만 원 이내예요.',
    preferences: ['category:stationery'],
    recommendations: [
      { ...sharedCoworkerGift.snapshot, shippingIncluded: true },
      { id: 'naver_13770089962', name: '오로다 2027 PDS 다이어리', category: '문구', icon: 'stationery', price: 38000, description: '일정을 계획하고 기록하는 다이어리', shippingIncluded: true, source: 'engine' },
    ],
  },
  {
    key: 'parent-holiday', title: '부모님 명절 선물 준비', at: '2026-12-04T04:00:00Z',
    recipient: '부모님', occasion: '명절', amount: 80000,
    request: '부모님 명절에 드릴 실용적인 선물 추천해줘. 배송비까지 8만 원이면 돼.',
    reply: '일상에서 자주 쓰기 좋은 호텔 수건 세트와 보온도시락을 골랐어요. 두 가지 모두 배송비 포함 8만 원 이내예요.',
    preferences: ['practical'],
    recommendations: [
      { id: 'naver_5868246231', name: '코튼클라우드 호텔 수건 10장 세트', category: '생활가전', icon: 'personal_care', price: 43900, description: '코마사 호텔 수건 세트', shippingIncluded: true, source: 'engine' },
      { id: 'naver_7145407812', name: '써모스 일체형 보온도시락', category: '주방용품', icon: 'kitchen', price: 74500, description: '대용량 보온도시락', shippingIncluded: true, source: 'engine' },
    ],
  },
];

const prefix = 'pass-demo-chat:';
export const isDemoChatExample = (id: string) => id.startsWith(prefix);
export const demoChatHistory: PastChat[] = examples.map(example => ({
  id: prefix + example.key,
  at: example.at,
  title: example.title,
  recipients: [example.recipient],
  messages: [
    { role: 'user', text: example.request },
    { role: 'assistant', text: example.reply },
  ],
  feedback: [],
  recommendations: example.recommendations,
  session: {
    state: {
      ...singleInitial(), recipients: [example.recipient], occasion: example.occasion,
      budget: { amount_krw: example.amount, shipping_included: true },
      preferences: example.preferences,
    },
    issues: [],
  },
}));
