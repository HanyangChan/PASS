export const studyModes = /** @type {const} */ (['a-router', 'full-chat', 'full-chat-feedback-2']);

export function normalizeParticipantCode(value) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z0-9][A-Z0-9-]{2,31}$/.test(code) ? code : null;
}

export function parseStudyAuthorization(value) {
  const match = /^Study ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([0-9a-f]{64})$/.exec(value ?? '');
  return match ? { sessionId: match[1], token: match[2] } : null;
}
