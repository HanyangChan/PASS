import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import eas from '../mobile/eas.json' with { type: 'json' };
import { CATALOG_IMAGE_PATH } from '../lib/catalog-source.mjs';
import { localConfig } from './dev-config.mjs';
import { loadLocalEnv } from './local-env.mjs';
import { createApi } from './worker.mjs';
import { createStudyRecords } from './study-records.mjs';
import { createDemoAccess } from './demo-access.mjs';

const webRoot = fileURLToPath(new URL('../mobile/dist', import.meta.url));
const imageRoot = fileURLToPath(new URL('../supabase/seed/images-kr', import.meta.url));
const productionOrigin = 'https://pass-new.ai.hy.miwork.ai';
const port = Number(process.env.PORT || '3000');
const localOrigin = `http://127.0.0.1:${port}`;
const production = process.env.NODE_ENV === 'production' || Boolean(process.env.MINIAPP_APP_ID);
const localDemo = !production && process.env.PASS_LOCAL_DEMO === '1';
const defaults = eas.build.production.env;
const demoOrigins = new Set([
  localOrigin, `http://localhost:${port}`,
  ...Object.values(networkInterfaces()).flat().filter(address => address?.family === 'IPv4').map(address => `http://${address.address}:${port}`),
]);

const mime = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function startConfig(localSettings) {
  const { MINIAPP_LLM_BASE_URL, MINIAPP_LLM_API_KEY, ...settings } = { ...localSettings, ...process.env };
  const url = settings.SUPABASE_URL?.trim();
  const key = settings.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (Boolean(url) !== Boolean(key)) throw new Error('Supabase URL과 Publishable key를 함께 설정해주세요.');

  // Use the injected URL and key as a pair so the key never goes to a manually configured provider.
  const managedBaseUrl = MINIAPP_LLM_BASE_URL?.trim();
  const managedKey = MINIAPP_LLM_API_KEY?.trim();
  const customLlm = ['LLM_PROVIDER', 'LLM_BASE_URL', 'LLM_API_KEY', 'GEMINI_API_KEY']
    .some(name => settings[name]?.trim());
  if (!customLlm && managedBaseUrl && managedKey) {
    settings.LLM_PROVIDER = 'openai-compatible';
    settings.LLM_BASE_URL = managedBaseUrl;
    settings.LLM_API_KEY = managedKey;
    settings.LLM_MODEL = settings.LLM_MODEL?.trim() || 'gpt-5.6-luna';
    settings.LLM_REASONING_ENABLED ||= 'false';
    console.log(`PASS AI: VibeHub 관리형 모델 (${settings.LLM_MODEL})`);
  } else if (!customLlm) {
    console.warn(localDemo ? 'PASS AI: 시연 추천에 사용할 서버 모델 설정이 필요합니다.'
      : 'PASS AI: VibeHub 관리형 주소 또는 키가 없어 규칙 모드로 실행합니다.');
  }

  return localConfig({
    ...settings,
    SUPABASE_URL: url || defaults.EXPO_PUBLIC_SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: key || defaults.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    ...(localDemo ? { CATALOG_SOURCE: 'web' } : {}),
    APP_ORIGINS: [...new Set([...(production ? [productionOrigin] : demoOrigins), ...(process.env.APP_ORIGINS ?? '').split(',')])].join(','),
    API_PORT: String(port),
  });
}

function rateLimit(maximum) {
  const buckets = new Map();
  const period = 60_000;
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.expires <= now) buckets.delete(key);
    }
  }, period);
  cleanup.unref();

  return {
    async limit({ key }) {
      const now = Date.now();
      let bucket = buckets.get(key);
      if (!bucket || bucket.expires <= now) {
        bucket = { count: 0, expires: now + period };
        buckets.set(key, bucket);
      }
      return { success: ++bucket.count <= maximum };
    },
  };
}

function send(res, status, body, type = 'text/plain; charset=utf-8', head = false) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(head ? undefined : body);
}

async function fileInfo(path) {
  try {
    const info = await stat(path);
    return info.isFile() ? info : null;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

async function staticFile(req, res, path, cache, configPath = '/pass-web-config.js') {
  const info = await fileInfo(path);
  if (!info) return false;
  const extension = extname(path).toLowerCase();
  const type = mime[extension] || 'application/octet-stream';
  if (extension === '.html') {
    const html = await readFile(path, 'utf8');
    const page = html.replace(/<head(?:\s[^>]*)?>/i, `$&<script src="${configPath}"></script>`);
    send(res, 200, page, type, req.method === 'HEAD');
    return true;
  }

  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': info.size,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') res.end();
  else await pipeline(createReadStream(path), res);
  return true;
}

const { env } = startConfig(localDemo ? await loadLocalEnv() : {});
env.IP_LIMITER = rateLimit(120);
env.USER_LIMITER = rateLimit(30);
env.DEMO_START_LIMITER = rateLimit(40);
env.STUDY_USER_LIMITER = rateLimit(90);
env.STUDY_IP_LIMITER = rateLimit(360);
env.STUDY_START_LIMITER = rateLimit(40);
// Participants on one shared network can each complete multiple chat turns in the same minute.
env.STUDY_CHAT_IP_LIMITER = rateLimit(180);
const studyDatabaseUrl = process.env.PASS_DB_DATABASE_URL?.trim();
const studyPool = studyDatabaseUrl ? new pg.Pool({
  connectionString: studyDatabaseUrl,
  max: 5,
  connectionTimeoutMillis: 3000,
  statement_timeout: 4000,
}) : null;
const studyRecords = studyPool ? createStudyRecords(studyPool) : null;
const reportStudyDatabaseError = error => console.warn('PASS 실험 기록 DB 연결 실패', error.code || error.name);
if (studyRecords) {
  studyPool.on('error', reportStudyDatabaseError);
  void studyRecords.prepare().then(() => console.log('PASS 실험 기록 DB 준비 완료'), reportStudyDatabaseError);
}
const worker = createApi({
  catalogBase: '/',
  onDiagnostic: event => console.warn(JSON.stringify(event)),
  studyRecords,
  demoAccess: createDemoAccess({ localDemo, modelKey: env.LLM_API_KEY, secure: production }),
});
const publicConfig = {
  supabaseUrl: env.SUPABASE_URL,
  supabaseKey: env.SUPABASE_PUBLISHABLE_KEY,
};

const server = createServer(async (req, res) => {
  const url = new URL(production ? productionOrigin : localOrigin);
  try {
    const target = new URL(req.url, url);
    url.pathname = target.pathname;
    url.search = target.search;
    const path = url.pathname;
    const demoOrigin = production ? productionOrigin : `http://${req.headers.host}`;
    if (req.method === 'GET' && path === '/healthz') {
      send(res, 200, '{"ok":true}', 'application/json; charset=utf-8');
      return;
    }
    if (path === '/health' || path.startsWith('/api/')) {
      if (path.startsWith('/api/demo/') &&
          ((!production && !demoOrigins.has(demoOrigin)) || req.headers.origin !== demoOrigin)) {
        send(res, 403, '{"code":"origin_denied"}', 'application/json; charset=utf-8');
        return;
      }
      const controller = new AbortController();
      const onClose = () => controller.abort();
      res.once('close', onClose);
      try {
        const headers = new Headers(req.headers);
        headers.set('CF-Connecting-IP', req.socket.remoteAddress || 'unknown');
        const body = ['GET', 'HEAD'].includes(req.method) ? {} : { body: Readable.toWeb(req), duplex: 'half' };
        const response = await worker.fetch(new Request(url, { method: req.method, headers, signal: controller.signal, ...body }), env);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        if (response.body) await pipeline(Readable.fromWeb(response.body), res);
        else res.end();
      } finally {
        res.removeListener('close', onClose);
      }
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      send(res, 404, '요청한 페이지를 찾을 수 없어요.');
      return;
    }
    if (localDemo && /^\/demo\/?$/.test(path)) {
      res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    if (path === '/pass-web-config.js' || path === '/demo/pass-web-config.js') {
      const hostedDemo = path.startsWith('/demo/');
      const config = { ...publicConfig, ...(localDemo || hostedDemo ? { localDemo: true, demoInviteRequired: hostedDemo } : {}) };
      send(res, 200, `globalThis.PASS_WEB_CONFIG = ${JSON.stringify(config)};`, mime['.js'], req.method === 'HEAD');
      return;
    }
    const image = path.match(CATALOG_IMAGE_PATH);
    if (image && await staticFile(req, res, resolve(imageRoot, image[1]), 'public, max-age=3600')) return;

    const decoded = decodeURIComponent(path).replace(/\/+$/, '');
    const hostedDemo = decoded === '/demo' || decoded.startsWith('/demo/');
    const file = resolve(webRoot, `.${decoded === '/demo' ? '/demo/index.html' : decoded || '/index.html'}`);
    if (file.startsWith(webRoot + sep) && !decoded.split('/').some(part => part.startsWith('.'))) {
      const cache = /^\/(?:demo\/)?_expo\/static\//.test(decoded) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
      const configPath = hostedDemo ? '/demo/pass-web-config.js' : '/pass-web-config.js';
      if (await staticFile(req, res, file, cache, configPath)) return;
      if (decoded && !extname(file) && await staticFile(req, res, `${file}.html`, cache, configPath)) return;
    }
    send(res, 404, '요청한 페이지를 찾을 수 없어요.', undefined, req.method === 'HEAD');
  } catch (error) {
    if (res.destroyed) return;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (error instanceof URIError) {
      send(res, 400, '주소 형식을 확인해주세요.', undefined, req.method === 'HEAD');
      return;
    }
    console.error('PASS 요청 처리 실패', error.code || error.name);
    send(res, 503, '잠시 후 다시 시도해주세요.', undefined, req.method === 'HEAD');
  }
});

server.on('error', error => {
  console.error('PASS 시작 실패', error.code || error.name);
  process.exitCode = 1;
});
server.listen(port, '0.0.0.0', () => console.log(`PASS가 포트 ${port}에서 실행 중입니다.`));
