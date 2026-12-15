import { CATEGORIES, CATEGORY_NAMES, PREFERENCE_TAGS, PROFILE_TAGS } from './catalog.mjs';
import { ALLERGEN_NAMES } from './allergens.mjs';
import { normalizeConditions } from './condition-compat.mjs';
import { validateState } from './llm.mjs';
import { FRAGRANCE_TAG } from './fragrance.mjs';
import { conflictingItemPreferences, itemExclusionTerm, LOTION_EXCLUSION } from '../baseline/src/vendor/product-exclusions.mjs';

const VALUES = {
  preference: PREFERENCE_TAGS.filter(tag => !PROFILE_TAGS.includes(tag)),
  excluded_category: CATEGORIES,
  allergy: ALLERGEN_NAMES,
  profile: PROFILE_TAGS,
};
export const PRIOR = Object.freeze({
  self_stated: Object.freeze([9, 1]),
  observed_outcome: Object.freeze([4, 1]),
  stated_by_giver: Object.freeze([3, 2]),
  inferred: Object.freeze([3, 7]),
});
export const AVOID_TAGS = Object.freeze([FRAGRANCE_TAG, LOTION_EXCLUSION, 'avoid_wine', 'less_sweet', 'unsweetened']);
export const isAvoidancePreference = value => AVOID_TAGS.includes(value) || Boolean(itemExclusionTerm(value));
export const usesRecipientMemory = agent => agent !== 'full-chat';
export const confidence = ({ alpha, beta }) => alpha / (alpha + beta);
// A remembered taste counts only while the evidence leans its way (confidence above this).
export const RECALL_CONFIDENCE = 0.5;

const active = fact => fact.valid_to == null;
const samePerson = (a, b) => a.person_id === b.person_id && a.user_id === b.user_id;
const profileField = value => value.split(':', 1)[0];
export function validateFact({ kind, value, polarity, source_type }) {
  if (!Object.hasOwn(VALUES, kind) || (!VALUES[kind].includes(value) && !(kind === 'preference' && itemExclusionTerm(value))) ||
      ![1, -1].includes(polarity) || !Object.hasOwn(PRIOR, source_type)) {
    throw new TypeError('Invalid memory fact');
  }
}

export function proposeFacts(before, after) {
  const next = normalizeConditions(after.state ?? after).state;
  if (!Array.isArray(next.recipients) || next.recipients.length !== 1 || !next.recipients[0]?.trim() || after.issues?.length) return [];
  const previous = normalizeConditions(before.state ?? before).state;
  validateState(next);
  const sameRecipient = previous.recipients.length === 1 && previous.recipients[0] === next.recipients[0];
  const proposals = [];
  for (const [field, kind] of [['preferences', 'preference'], ['excluded_categories', 'excluded_category'], ['excluded_ingredients', 'allergy']]) {
    for (const value of next[field]) {
      if (sameRecipient && previous[field].includes(value)) continue;
      const fact = { kind: field === 'preferences' && PROFILE_TAGS.includes(value) ? 'profile' : kind, value, polarity: 1, source_type: 'stated_by_giver' };
      validateFact(fact);
      proposals.push(fact);
    }
  }
  return proposals;
}

// The repository supplies person_id and a fresh id before merging a proposal.
export function mergeFacts(facts, proposals, now) {
  const result = [...facts];
  for (const proposal of proposals) {
    validateFact(proposal);
    const { id, person_id, user_id, kind, value, polarity, source_type } = proposal;
    if (kind === 'allergy' && polarity === -1) continue;
    if (!id || !person_id || !Number.isFinite(Date.parse(now))) throw new TypeError('Invalid memory identity or timestamp');
    const existingId = result.find(fact => fact.id === id);
    if (existingId) {
      if (!samePerson(existingId, proposal) || existingId.kind !== kind || existingId.value !== value || existingId.polarity !== polarity) {
        throw new TypeError('Memory fact ID is already in use');
      }
      continue;
    }
    const matching = result.findIndex(fact => active(fact) && samePerson(fact, proposal)
      && fact.kind === kind && fact.value === value && fact.polarity === polarity);
    if (matching >= 0) {
      const fact = result[matching];
      result[matching] = { ...fact, alpha: fact.alpha + 1 };
      continue;
    }
    const activePreferences = result.filter(fact => active(fact) && samePerson(fact, proposal) &&
      fact.kind === 'preference' && fact.polarity === 1).map(fact => fact.value);
    const withdrawnPreferences = kind === 'preference' && polarity === 1 ? conflictingItemPreferences(value, activePreferences) : [];
    for (const [index, fact] of result.entries()) {
      if (!active(fact) || !samePerson(fact, proposal)) continue;
      const categoryConflict = polarity === 1 && fact.polarity === 1 &&
        ((kind === 'excluded_category' && fact.kind === 'preference' && fact.value === `category:${value}`) ||
          (kind === 'preference' && fact.kind === 'excluded_category' && value === `category:${fact.value}`));
      const itemConflict = fact.kind === 'preference' && fact.polarity === 1 && withdrawnPreferences.includes(fact.value);
      const conflicts = categoryConflict || itemConflict || (fact.kind === kind &&
        (fact.value === value || (kind === 'profile' && profileField(fact.value) === profileField(value))));
      if (!conflicts || kind === 'allergy') continue;
      if (Date.parse(now) < Date.parse(fact.valid_from)) throw new RangeError('Cannot retire a fact before it was recorded');
      result[index] = { ...fact, valid_to: now, superseded_by: id };
    }
    const [alpha, beta] = PRIOR[source_type];
    result.push({ id, person_id, ...(user_id === undefined ? {} : { user_id }), kind, value, polarity, source_type, alpha, beta, valid_from: now, valid_to: null, superseded_by: null });
  }
  return result;
}

export function applyOutcome(facts, giftEvent) {
  const { id, person_id, user_id, snapshot, outcome, outcome_at } = giftEvent;
  if (outcome === 'unknown') return facts;
  if (outcome !== 'liked' && outcome !== 'disliked') throw new TypeError('Invalid gift outcome');
  const category = snapshot?.category;
  const key = Object.entries(CATEGORY_NAMES).find(([, label]) => label === category)?.[0] ?? category;
  const value = normalizeConditions({ preferences: [`category:${key}`], excluded_categories: [], excluded_ingredients: [] }).state.preferences[0];
  if (!VALUES.preference.includes(value)) return facts;
  if (!id || !person_id || !Number.isFinite(Date.parse(outcome_at))) throw new TypeError('Invalid gift outcome identity or timestamp');
  const polarity = outcome === 'liked' ? 1 : -1;
  const index = facts.findIndex(fact => active(fact) && samePerson(fact, giftEvent) && fact.kind === 'preference' && fact.value === value);
  if (index < 0) return mergeFacts(facts, [{ id, person_id, user_id, kind: 'preference', value, polarity, source_type: 'observed_outcome' }], outcome_at);
  const fact = facts[index];
  // Alpha supports the stored polarity. Beta counts evidence against it.
  const field = fact.polarity === polarity ? 'alpha' : 'beta';
  return facts.with(index, { ...fact, [field]: fact[field] + 1 });
}

export function factsToConditions(facts, conditions = {}) {
  const current = normalizeConditions({ preferences: [], excluded_categories: [], excluded_ingredients: [], ...conditions }).state;
  const preferences = new Set(current.preferences), excluded_categories = new Set(current.excluded_categories);
  const excluded_ingredients = new Set(current.excluded_ingredients);
  const relevant = facts.filter(active);
  if (relevant.some(fact => !samePerson(fact, relevant[0]))) throw new TypeError('Expected memory for one recipient');
  for (const fact of relevant) {
    validateFact(fact);
    if (fact.polarity !== 1) continue;
    if (fact.kind === 'allergy') excluded_ingredients.add(fact.value);
    if (fact.kind === 'excluded_category') excluded_categories.add(fact.value);
    // Category tastes are soft ranking signals (memory context → rankProducts), never request filters.
    // Avoidance flags are stored as preferences but are constraints, so they always apply.
    if (fact.kind === 'preference' && isAvoidancePreference(fact.value)) preferences.add(fact.value);
    if (fact.kind === 'profile' && !current.preferences.some(tag => PROFILE_TAGS.includes(tag) && profileField(tag) === profileField(fact.value))) preferences.add(fact.value);
  }
  return { preferences: [...preferences], excluded_categories: [...excluded_categories], excluded_ingredients: [...excluded_ingredients] };
}

// The memory a chat request may carry: remembered tastes with their confidence and products given
// within the past year. Anything else is rejected; constraints travel as conditions instead.
export const MEMORY_LIMITS = Object.freeze({ facts: 60, given: 50 });
export function validateMemoryContext(memory) {
  if (memory === undefined || memory === null) return null;
  const { facts, given, ...rest } = memory;
  if (Object.keys(rest).length || !Array.isArray(facts) || !Array.isArray(given) ||
      facts.length > MEMORY_LIMITS.facts || given.length > MEMORY_LIMITS.given ||
      given.some(id => typeof id !== 'string' || !id || id.length > 200)) throw new TypeError('Invalid memory');
  for (const fact of facts) {
    if (!fact || fact.kind !== 'preference' || Object.keys(fact).length !== 5 ||
        typeof fact.confidence !== 'number' || !(fact.confidence >= 0 && fact.confidence <= 1)) throw new TypeError('Invalid memory');
    validateFact(fact);
    if (itemExclusionTerm(fact.value)) throw new TypeError('Item exclusions must travel as conditions');
  }
  return { facts: facts.map(({ kind, value, polarity, source_type, confidence }) => ({ kind, value, polarity, source_type, confidence })), given: [...given] };
}
