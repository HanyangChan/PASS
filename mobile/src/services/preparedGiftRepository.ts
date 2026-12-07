import type { SupabaseClient } from '@supabase/supabase-js';
import type { Gift } from '../domain';

export type PreparedGiftRecord = {
  id: string;
  createdAt: string;
  gift: Pick<Gift, 'id' | 'name' | 'price'>;
};

type PreparedGiftRepository = {
  load(): Promise<PreparedGiftRecord[]>;
  save(record: PreparedGiftRecord): Promise<void>;
};

type Storage = {
  getAllKeys(): Promise<readonly string[]>;
  multiGet(keys: readonly string[]): Promise<readonly (readonly [string, string | null])[]>;
  setItem(key: string, value: string): Promise<void>;
};

const localPrefix = 'pass.prepared-gifts.v1:guest:';

function validRecord(value: unknown): value is PreparedGiftRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as PreparedGiftRecord;
  return typeof record.id === 'string' && record.id.length > 0 &&
    typeof record.createdAt === 'string' && Number.isFinite(Date.parse(record.createdAt)) &&
    typeof record.gift?.id === 'string' && typeof record.gift.name === 'string' &&
    Number.isFinite(record.gift.price) && record.gift.price >= 0;
}

export function mergePreparedGifts(current: PreparedGiftRecord[], incoming: PreparedGiftRecord[]) {
  const distinct = new Map([...current, ...incoming].map(record => [record.id, record]));
  return [...distinct.values()].sort((a, b) =>
    Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id));
}

export function createLocalPreparedGiftRepository(storage: Storage): PreparedGiftRepository {
  return {
    async load() {
      const keys = (await storage.getAllKeys()).filter(key => key.startsWith(localPrefix));
      if (!keys.length) return [];
      const records = (await storage.multiGet(keys)).flatMap(([key, raw]) => {
        if (!raw) return [];
        try {
          const record: unknown = JSON.parse(raw);
          return validRecord(record) && key === localPrefix + record.id ? [record] : [];
        } catch {
          return [];
        }
      });
      return mergePreparedGifts([], records);
    },
    save(record) {
      // Each completion has its own key, so saves from separate tabs cannot overwrite each other.
      return storage.setItem(localPrefix + record.id, JSON.stringify(record));
    },
  };
}

export function createCloudPreparedGiftRepository(client: SupabaseClient, owner: string): PreparedGiftRepository {
  async function assertOwner() {
    const { data, error } = await client.auth.getSession();
    if (error || data?.session?.user.id !== owner) throw new Error('다시 로그인해주세요.');
  }
  return {
    async load() {
      await assertOwner();
      const records: PreparedGiftRecord[] = [];
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const result = await client.from('gift_records').select('gift_key,created_at,snapshot')
          .eq('user_id', owner).eq('kind', 'prepared')
          .order('created_at', { ascending: false }).order('id', { ascending: true }).range(offset, offset + pageSize - 1);
        if (result.error) throw result.error;
        const rows = result.data ?? [];
        for (const row of rows) {
          const record = { id: row.gift_key, createdAt: row.created_at, gift: row.snapshot };
          if (validRecord(record)) records.push(record);
        }
        if (rows.length < pageSize) break;
      }
      return mergePreparedGifts([], records);
    },
    async save(record) {
      await assertOwner();
      const result = await client.from('gift_records').upsert({
        user_id: owner,
        kind: 'prepared',
        gift_key: record.id,
        created_at: record.createdAt,
        snapshot: record.gift,
      }, { onConflict: 'user_id,kind,gift_key', ignoreDuplicates: true });
      if (result.error) throw result.error;
    },
  };
}
