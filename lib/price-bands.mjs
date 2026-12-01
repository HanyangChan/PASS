// Usual price range for one gift by relationship and occasion (KRW, inclusive). A fixed heuristic,
// not data: it only suggests budgets and flags items that may feel too much for the relationship.
// An unknown relationship ('기타') gets no band, so nothing changes for it.
export const RELATIONS = Object.freeze(['부모님', '연인', '친구', '직장동료', '아이', '기타']);
const BANDS = {
  부모님: { 생일: [50000, 200000], 명절: [50000, 150000], 기념일: [50000, 200000], default: [30000, 150000] },
  연인: { 생일: [50000, 200000], 기념일: [50000, 300000], default: [30000, 150000] },
  친구: { 생일: [20000, 50000], 합격: [20000, 50000], default: [10000, 50000] },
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

// One recipient with a known relationship → { relation, min, max }; otherwise null.
export function priceBand(recipients, occasion) {
  if (!Array.isArray(recipients) || recipients.length !== 1) return null;
  const relation = relationOf(recipients[0]);
  const table = BANDS[relation];
  if (!table) return null;
  const [min, max] = table[occasion] ?? table.default;
  return { relation, min, max };
}
