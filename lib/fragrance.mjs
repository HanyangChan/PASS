// Product-name heuristic, not a measurement of scent intensity or ingredient safety.
export const FRAGRANCE_TAG='avoid_fragrance';
export const FRAGRANCE_NOTICE='상품명 기준으로 향수·방향제·디퓨저·향초 등 향 제품을 제외했어요. 실제 향의 강도는 상품 상세 정보에서 확인해 주세요.';
export function isFragranceProduct(product) {
  const name=`${product.name??''} ${product.name_en??''}`;
  if(/무향|향료\s*무첨가|\bunscented\b|\bfragrance[- ]free\b|\bscent[- ]free\b/i.test(name))return false;
  if(/향수|방향제|디퓨저|향초|아로마\s*오일|에센셜\s*오일|인센스|퍼퓸|오\s*드\s*(?:퍼퓸|뚜왈렛|투알레트|코롱)|코롱|\bperfumes?\b|\bcolognes?\b|\beau de (?:parfum|toilette)\b|\bair fresheners?\b|\b(?:reed|aroma|oil) diffusers?\b|\bscented candles?\b|\b(?:essential|fragrance) oils?\b|\bincense\b/i.test(name))return true;
  // Body and hand care sold by a named scent (e.g. "프리지아 바디워시", a perfumery brand) is a scented product too.
  const care=/바디\s*(?:워시|로션|미스트|오일|스크럽|크림)|핸드\s*(?:크림|워시|로션)|샤워\s*(?:젤|겔)|\bbody (?:wash|lotion|mist)\b|\bhand cream\b|\bshower gel\b/i;
  const scent=/산타\s*마리아\s*노벨라|조\s*말론|딥티크|바이레도|이솝|록시땅|프리지아|후리지아|라벤더|로즈|장미|자스민|재스민|머스크|플로럴|시트러스|베르가못|우디|체리\s*블라썸|향기|향\s*좋은|\bfragrance\b|\bscented\b|\bmusk\b|\bfloral\b/i;
  return care.test(name)&&scent.test(name);
}
