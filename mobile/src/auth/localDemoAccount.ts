import { randomUUID } from '../randomId';
import { chatApiUrl, demoInviteRequired } from '../runtimeConfig';
import type { AuthUser } from '../services/authService';

async function startDemoSession() {
  const fragment = window.location.hash.slice(1);
  const invite = demoInviteRequired && /^[\w-]{32}$/.test(fragment) ? fragment : undefined;
  const response = await fetch(new URL('/api/demo/session', chatApiUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ invite }),
  });
  if (!response.ok) throw new Error('시연 계정을 열지 못했어요.');
  if (invite && window.location.hash === '#' + invite) {
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }
}

// A read-write transaction serializes creation across tabs in the same browser and origin.
async function openLocalDemoAccount(): Promise<AuthUser> {
  await startDemoSession();
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('pass-local-demo', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('identity');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<AuthUser>((resolve, reject) => {
      const transaction = db.transaction('identity', 'readwrite');
      const identity = transaction.objectStore('identity');
      const request = identity.get('account');
      let id: string;
      request.onsuccess = () => {
        id = typeof request.result === 'string' ? request.result : randomUUID();
        if (id !== request.result) identity.put(id, 'account');
      };
      transaction.oncomplete = () => resolve({ id, isDemo: true });
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

let account: Promise<AuthUser> | undefined;
export function restoreLocalDemoAccount() {
  account ??= openLocalDemoAccount().catch(error => {
    account = undefined;
    throw error;
  });
  return account;
}
