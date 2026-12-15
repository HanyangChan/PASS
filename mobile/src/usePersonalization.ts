import { useEffect, useMemo, useRef, useState } from 'react';
import { emptyPersonalization, type Personalization, type PersonalizationRepository } from './services/personalization';
import { withSharedMemory } from './services/sharedMemory';

// Changes run one after another on the latest saved data, so a memory write after a chat turn
// and a tap in the recipient panel never overwrite each other.
export function usePersonalization(repository: PersonalizationRepository, includeShared = false) {
  const [data, setData] = useState(emptyPersonalization);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const latest = useRef<Personalization | null>(null);
  const loading = useRef<Promise<Personalization> | null>(null);
  const queue = useRef(Promise.resolve());
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    let mounted = true;
    latest.current = null;
    const pending = repository.load();
    loading.current = pending;
    pending.then(value => { if (mounted) { latest.current = value; setData(value); setReady(true); setError(''); } })
      .catch(() => { if (mounted) setError('받는 사람 기억을 불러오지 못했어요. 다시 시도해주세요.'); });
    return () => { mounted = false; active.current = false; loading.current = null; };
  }, [repository, attempt]);
  function update(change: (old: Personalization) => Personalization) {
    const pending = loading.current;
    const task = queue.current.then(async () => {
      if (!latest.current && pending) await pending;
      if (!active.current || pending !== loading.current) return;
      const old = latest.current;
      if (!old) return;
      const next = change(old);
      if (next === old) return;
      if (active.current) { setBusy(true); setError(''); }
      try {
        await repository.save(next);
        latest.current = next;
        if (active.current) setData(next);
      } finally { if (active.current) setBusy(false); }
    }).catch((failure: Error) => {
      if (active.current) setError(failure.message || '받는 사람 기억을 저장하지 못했어요. 다시 시도해주세요.');
    });
    queue.current = task;
    return task;
  }
  const visible = useMemo(() => includeShared ? withSharedMemory(data) : data, [data, includeShared]);
  return {
    data: visible, ready, busy, error, update,
    current: () => latest.current && includeShared ? withSharedMemory(latest.current) : latest.current,
    retry: () => { setReady(false); setError(''); setAttempt(n => n + 1); },
  };
}
