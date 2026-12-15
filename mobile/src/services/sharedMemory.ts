import type { Gift } from '../domain.ts';
import { activeFacts, personNamed, type MemoryFact, type Personalization } from './personalization.ts';

const sharedPrefix = 'pass-shared:';
export const isSharedMemoryId = (id: string) => id.startsWith(sharedPrefix);
const createdAt = '2026-11-20T00:00:00.000Z';
const defaults = [
  { key: 'friend', name: '친구', value: 'category:coffee_tea' },
  { key: 'coworker', name: '직장동료', value: 'category:stationery' },
] as const;

export const sharedCoworkerGift = {
  recipient: '직장 동료',
  occasion: '감사',
  givenOn: '2026-11-20',
  snapshot: {
    id: 'naver_13643659288', name: '라미 사파리 만년필', category: '문구', icon: 'stationery',
    price: 62400, description: '필기용 만년필', source: 'engine',
  } satisfies Gift,
};

// Shared defaults are a read-only projection. Repository saves receive personal rows only.
export function withSharedMemory(data: Personalization): Personalization {
  const persons = [...data.persons], facts = [...data.facts], giftEvents = [...data.giftEvents];
  for (const item of defaults) {
    const existing = personNamed(data, item.name);
    const person = existing ?? {
      id: sharedPrefix + item.key, name: item.name, relation: item.name, created_at: createdAt,
    };
    if (!existing) persons.push(person);
    const category = item.value.slice('category:'.length);
    const personal = activeFacts(data, person.id);
    const hasPersonalCondition = personal.some(fact => fact.value === item.value ||
      (fact.kind === 'excluded_category' && fact.value === category) ||
      (category === 'coffee_tea' && ['type:coffee', 'type:tea'].includes(fact.value)));
    if (!hasPersonalCondition) {
      const fact: MemoryFact = {
        id: sharedPrefix + item.key + ':taste', person_id: person.id, kind: 'preference', value: item.value,
        polarity: 1, source_type: 'inferred', alpha: 3, beta: 2, valid_from: createdAt, valid_to: null, superseded_by: null,
      };
      facts.push(fact);
    }
    if (item.key === 'coworker' && !data.giftEvents.some(event =>
      event.person_id === person.id && event.snapshot.id === sharedCoworkerGift.snapshot.id)) {
      giftEvents.push({
        id: sharedPrefix + 'coworker:gift', person_id: person.id, occasion: sharedCoworkerGift.occasion,
        product_id: 'engine:' + sharedCoworkerGift.snapshot.id, snapshot: sharedCoworkerGift.snapshot,
        given_on: sharedCoworkerGift.givenOn, outcome: 'unknown', outcome_at: null,
      });
    }
  }
  return { persons, facts, giftEvents };
}
