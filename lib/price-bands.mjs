// Usual price range for one gift by relationship and occasion (KRW, inclusive). A fixed heuristic,
// not data: it only suggests budgets and flags items that may feel too much for the relationship.
// An unknown relationship ('기타') gets no band, so nothing changes for it.
export const RELATIONS = Object.freeze(['부모님', '연인', '친구', '직장동료', '아이', '기타']);
// Milestones (환갑·칠순·팔순, 결혼기념일, 결혼, 출산) are bigger occasions than a yearly birthday; without
// their own rows a 30만 원 환갑 gift for a father was flagged as "부담스러울 수 있어요".
const PARENT_MILESTONE = [100000, 1000000];
const BANDS = {
  부모님: { 생일: [50000, 200000], 명절: [50000, 150000], 기념일: [50000, 200000], 결혼기념일: [50000, 1000000], 환갑: PARENT_MILESTONE, 칠순: PARENT_MILESTONE, 팔순: PARENT_MILESTONE, default: [30000, 150000] },
  연인: { 생일: [50000, 200000], 기념일: [50000, 300000], 결혼기념일: [50000, 500000], 출산: [100000, 500000], default: [30000, 150000] },
  친구: { 생일: [20000, 50000], 합격: [20000, 50000], 결혼: [50000, 200000], 출산: [30000, 100000], default: [10000, 50000] },
  직장동료: { 생일: [10000, 30000], 명절: [20000, 50000], default: [10000, 30000] },
  아이: { default: [20000, 50000] },
};

export function relationOf(name) {
  const text = String(name ?? '');
  if (/여자\s*친구|남자\s*친구|여친|남친|애인|아내|남편|와이프|연인/.test(text)) return '연인';
  if (/어머니|아버지|엄마|아빠|부모|처가|시댁|장모|장인|시어머니|시아버지|할머니|할아버지/.test(text)) return '부모님';
  if (/친구/.test(text)) return '친구';
  if (/상사|동료|교수|선배|후배|팀장|부장|과장|선생/.test(text)) return '직장동료';
  if (/아들|딸|조카|아이|손주|손자|손녀/.test(text)) return '아이';
  return '기타';
}

// Teachers are stored as 직장동료 (RELATIONS is the person-record contract), but their gifts follow the
// 청탁금지법: a current homeroom or subject teacher may not receive any gift, whatever its price.
export const isTeacher = name => /선생|교사|스승|담임/.test(String(name ?? ''));
export const TEACHER_GIFT_NOTICE = '현재 담임·교과 선생님께는 청탁금지법상 금액과 관계없이 선물을 드릴 수 없어요(학생대표가 공개적으로 드리는 카네이션·꽃은 예외). 졸업 등으로 지금 평가·지도 관계가 없는 선생님께 드릴 때만 아래 추천을 참고해 주세요.';
export function teacherGiftNotice(recipients, occasion) {
  return (Array.isArray(recipients) && recipients.some(isTeacher)) || occasion === '스승의날' ? TEACHER_GIFT_NOTICE : null;
}

// One recipient with a known relationship → { relation, label, min, max }; otherwise null.
// label is how the person was named ("담임선생님"), so a question never calls a teacher a coworker.
export function priceBand(recipients, occasion) {
  if (!Array.isArray(recipients) || recipients.length !== 1) return null;
  const label = String(recipients[0]).trim();
  if (isTeacher(label)) return { relation: '선생님', label, min: 10000, max: 50000 };
  const relation = relationOf(label);
  const table = BANDS[relation];
  if (!table) return null;
  const [min, max] = table[occasion] ?? table.default;
  return { relation, label, min, max };
}
