import { chatApiUrl, localDemo } from '../runtimeConfig';
import { recordStorage } from './recordStorage';
import { supabaseConfig } from '../auth/client';
import { createGiftRepository } from './giftRepository';
import { createFeedbackRepository } from './feedbackRepository';
import { createHistoryRepository } from '../chatHistory';
import { createProductRepository } from './productRepository';
import { createCalendarRepository } from './calendarRepository';
import { resolveCatalog } from './catalogSource';

// Composition point: screens depend on services, not engine data or storage drivers.
export const giftRepository = createGiftRepository(recordStorage);
export const feedbackRepository = createFeedbackRepository(recordStorage);
// The choice belongs to this device and is scoped to the signed-in account or guest.
const feedbackPreferenceKey = (owner?: string) => `pass.feedback-enabled.v1:${owner ?? 'guest'}`;
export const feedbackPreference = {
  async load(owner?: string) {
    return (await recordStorage.getItem(feedbackPreferenceKey(owner))) !== 'off';
  },
  save(owner: string | undefined, enabled: boolean) {
    return recordStorage.setItem(feedbackPreferenceKey(owner), enabled ? 'on' : 'off');
  },
};

export const historyRepository = createHistoryRepository(recordStorage);
export const productRepository = supabaseConfig
  ? createProductRepository({
    url: supabaseConfig.url, key: supabaseConfig.key, storage: recordStorage,
    source: () => localDemo ? Promise.resolve({ source: 'web', apiBase: chatApiUrl }) : resolveCatalog({ chatApiUrl, fallback: process.env.EXPO_PUBLIC_CATALOG_SOURCE }),
    // A static require keeps the JSON in the main bundle: Metro cannot serve lazy chunks from outside mobile/.
    webItems: async () => require('../../../supabase/seed/products-kr.json'),
  })
  : null;
export const calendarRepository = createCalendarRepository(recordStorage);
