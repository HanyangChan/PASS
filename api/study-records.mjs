import { createHash } from 'node:crypto';
import { normalizeParticipantCode, studyModes } from '../lib/study.mjs';

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const boundedText = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !value.includes('\0');
const productId = value => boundedText(value, 200);
const invalid = { status: 400, code: 'invalid_study_request' };
const conflict = { status: 409, code: 'study_session_conflict' };
const ok = { status: 200, code: 'ok' };
const hashToken = token => createHash('sha256').update(token).digest('hex');

const schema = `
  CREATE TABLE IF NOT EXISTS public.pass_study_sessions (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL,
    participant_code text NOT NULL,
    agent_mode text NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz
  );
  ALTER TABLE public.pass_study_sessions ADD COLUMN IF NOT EXISTS guest_token_hash text;
  CREATE INDEX IF NOT EXISTS pass_study_sessions_participant_idx
    ON public.pass_study_sessions (participant_code, started_at);
  CREATE TABLE IF NOT EXISTS public.pass_study_events (
    session_id uuid NOT NULL REFERENCES public.pass_study_sessions(id) ON DELETE CASCADE,
    event_id uuid NOT NULL,
    kind text NOT NULL,
    payload jsonb NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (session_id, event_id)
  );
`;

function eventPayload(event) {
  if (!event || !uuid(event.id)) return null;
  if (event.kind === 'chat_reset') return {};
  if (event.kind === 'product_opened' || event.kind === 'product_selected') {
    if (!productId(event.productId) || (event.turnId !== null && !uuid(event.turnId))) return null;
    return { product_id: event.productId, turn_id: event.turnId };
  }
  if (event.kind !== 'chat_turn' || !['typed', 'quick_reply', 'conditions'].includes(event.source) ||
      !['ok', 'failed', 'cancelled'].includes(event.outcome) || !Number.isInteger(event.responseMs) ||
      event.responseMs < 0 || event.responseMs > 600000 || !boundedText(event.userText, 2000)) return null;
  const base = { source: event.source, outcome: event.outcome, response_ms: event.responseMs, user_text: event.userText };
  if (event.outcome !== 'ok') return base;
  if (!boundedText(event.assistantText, 16000) || !['local', 'rules', 'rules_fast', 'llm'].includes(event.mode) ||
      !Array.isArray(event.productIds) || event.productIds.length > 50 || !event.productIds.every(productId)) return null;
  return { ...base, assistant_text: event.assistantText, mode: event.mode, displayed_product_ids: event.productIds };
}

export function createStudyRecords(pool) {
  let schemaReady;
  function prepare() {
    schemaReady ??= (async () => {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(21721031)');
        await db.query(schema);
        await db.query('COMMIT');
      } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        db.release();
      }
    })().catch(error => { schemaReady = undefined; throw error; });
    return schemaReady;
  }

  async function write(raw, owner, guestTokenHash = null) {
    if (!raw || !uuid(raw.sessionId)) return invalid;
    const session = raw.sessionId;
    if (raw.action === 'start') {
      const code = normalizeParticipantCode(raw.participantCode);
      if (!code || !studyModes.includes(raw.agentMode)) return invalid;
      await prepare();
      const result = await pool.query(`INSERT INTO public.pass_study_sessions AS sessions
        (id, owner_id, participant_code, agent_mode, guest_token_hash) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id
        WHERE sessions.owner_id = EXCLUDED.owner_id AND sessions.participant_code = EXCLUDED.participant_code
          AND sessions.agent_mode = EXCLUDED.agent_mode AND sessions.ended_at IS NULL
          AND sessions.guest_token_hash IS NOT DISTINCT FROM EXCLUDED.guest_token_hash RETURNING id`,
      [session, owner, code, raw.agentMode, guestTokenHash]);
      return result.rowCount ? ok : conflict;
    }
    if (raw.action === 'end') {
      await prepare();
      const result = await pool.query(`UPDATE public.pass_study_sessions SET ended_at = COALESCE(ended_at, now())
        WHERE id = $1 AND owner_id = $2 AND guest_token_hash IS NOT DISTINCT FROM $3 RETURNING id`,
      [session, owner, guestTokenHash]);
      return result.rowCount ? ok : conflict;
    }
    const payload = raw.action === 'event' ? eventPayload(raw.event) : null;
    if (!payload) return invalid;
    await prepare();
    const result = await pool.query(`WITH owned_session AS (
        SELECT id, ended_at FROM public.pass_study_sessions
        WHERE id = $1 AND owner_id = $2 AND guest_token_hash IS NOT DISTINCT FROM $6 FOR UPDATE
      ), written AS (
        INSERT INTO public.pass_study_events (session_id, event_id, kind, payload)
        SELECT id, $3, $4, $5::jsonb FROM owned_session WHERE ended_at IS NULL
        ON CONFLICT (session_id, event_id) DO UPDATE SET event_id = EXCLUDED.event_id
        WHERE pass_study_events.kind = EXCLUDED.kind AND pass_study_events.payload = EXCLUDED.payload
        RETURNING event_id
      ) SELECT event_id FROM written UNION ALL
        SELECT events.event_id FROM owned_session s JOIN public.pass_study_events events ON s.id = events.session_id
        WHERE s.ended_at IS NOT NULL AND events.event_id = $3 AND events.kind = $4 AND events.payload = $5::jsonb`,
    [session, owner, raw.event.id, raw.event.kind, JSON.stringify(payload), guestTokenHash]);
    return result.rowCount ? ok : conflict;
  }

  async function writeGuest(raw, { sessionId, token }) {
    if (raw?.sessionId !== sessionId) return invalid;
    return write(raw, sessionId, hashToken(token));
  }

  async function guestChatMode({ sessionId, token }) {
    await prepare();
    const { rows } = await pool.query(`SELECT agent_mode FROM public.pass_study_sessions
      WHERE id = $1 AND guest_token_hash = $2 AND ended_at IS NULL
        AND started_at >= now() - interval '24 hours'`, [sessionId, hashToken(token)]);
    return rows[0]?.agent_mode ?? null;
  }

  return { prepare, write, writeGuest, guestChatMode };
}
