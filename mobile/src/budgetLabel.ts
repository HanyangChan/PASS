// 50,000 → "5만 원", 5,000 → "5천 원", 35,000 → "3만 5천 원"; never "0.5만 원".
export function budgetLabel(amount: number) {
  const man = Math.floor(amount / 10000), rest = amount % 10000;
  if (rest % 1000) return `${amount.toLocaleString('ko-KR')}원`;
  return [man ? `${man.toLocaleString('ko-KR')}만` : '', rest ? `${rest / 1000}천` : ''].filter(Boolean).join(' ') + ' 원';
}
