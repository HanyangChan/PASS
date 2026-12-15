import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';
import { colors } from '../theme';

const startupStyle = `
#pass-startup[hidden], #pass-startup [hidden] { display: none; }
#pass-startup {
  position: fixed; inset: 0; z-index: 10;
  display: grid; place-items: center; padding: 24px;
  background: ${colors.background}; color: ${colors.text};
  font: 16px/1.5 system-ui, sans-serif;
}
#pass-startup:not([hidden]) ~ #root { visibility: hidden; }
#pass-startup section {
  box-sizing: border-box; width: min(100%, 360px); padding: 28px;
  background: ${colors.white}; border-radius: 24px;
}
#pass-startup h1 { margin: 0; font-size: 24px; font-weight: 750; }
#pass-startup p { margin: 10px 0 16px; color: ${colors.muted}; }
#pass-startup .startup-meter { display: flex; align-items: center; gap: 12px; }
#pass-startup progress {
  flex: 1; min-width: 0; height: 8px; appearance: none;
  border: 0; border-radius: 8px; overflow: hidden;
  background: ${colors.tint}; color: ${colors.primary};
}
#pass-startup progress::-webkit-progress-bar { background: ${colors.tint}; }
#pass-startup progress::-webkit-progress-value { background: ${colors.primary}; border-radius: 8px; }
#pass-startup progress::-moz-progress-bar { background: ${colors.primary}; border-radius: 8px; }
#pass-startup .startup-percent {
  min-width: 3.5em; text-align: right; color: ${colors.primary};
  font-weight: 700; font-variant-numeric: tabular-nums;
}
#pass-startup button {
  margin-top: 20px; padding: 8px 14px; border: 1px solid ${colors.border};
  border-radius: 12px; background: ${colors.white}; color: inherit; font: inherit; cursor: pointer;
}
`;

// iOS Safari zooms the page in when a text field under 16px gets focus (the chat input is 14px).
// On touch screens every field is drawn at 16px, so tapping it no longer zooms; pinch zoom stays
// available for people who need it, unlike maximum-scale=1 / user-scalable=no.
export const touchInputStyle = `
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
@media (pointer: coarse) {
  input, textarea, select { font-size: 16px !important; }
  /* Only typed text decides the zoom; hints keep their design size so they stay on one line. */
  input::placeholder, textarea::placeholder { font-size: 14px; }
}
`;

// Runs directly from the HTML so the progress bar can appear before the Expo bundle loads.
const startupScript = `
(() => {
  const key = 'pass:startup-complete';
  try { if (sessionStorage.getItem(key) === '1') return; } catch {}
  const panel = document.getElementById('pass-startup');
  const stage = document.getElementById('pass-startup-stage');
  const bar = document.getElementById('pass-startup-bar');
  const percent = document.getElementById('pass-startup-percent');
  const retry = document.getElementById('pass-startup-retry');
  const steps = new Map([
    ['app', [45, '로그인 상태를 확인하고 있어요.']],
    ['session', [70, '저장된 기록과 화면을 준비하고 있어요.']],
    ['ready', [100, '준비가 끝났어요.']],
  ]);
  panel.hidden = false;
  const slow = setTimeout(() => {
    stage.textContent = '준비가 오래 걸리고 있어요.';
    retry.hidden = false;
  }, 25000);
  retry.addEventListener('click', () => location.reload());
  function hide() {
    clearTimeout(slow);
    window.removeEventListener('pass-startup-progress', onProgress);
    panel.hidden = true;
  }
  function onProgress(event) {
    if (event.detail === 'failed') {
      hide();
      return;
    }
    const step = steps.get(event.detail);
    if (!step || step[0] <= bar.value) return;
    bar.value = step[0];
    percent.textContent = step[0] + '%';
    stage.textContent = step[1];
    if (event.detail === 'ready') {
      clearTimeout(slow);
      retry.hidden = true;
      try { sessionStorage.setItem(key, '1'); } catch {}
      setTimeout(hide, 150);
    }
  }
  window.addEventListener('pass-startup-progress', onProgress);
})();
`;

export default function RootHtml({ children }: PropsWithChildren) {
  return (
    <html lang="ko">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <ScrollViewStyleReset />
        <style>{startupStyle}</style>
        <style>{touchInputStyle}</style>
      </head>
      <body>
        <div id="pass-startup" hidden>
          <section aria-labelledby="pass-startup-title">
            <h1 id="pass-startup-title">PASS 준비 중</h1>
            <p id="pass-startup-stage" role="status">앱을 불러오고 있어요.</p>
            <div className="startup-meter">
              <progress id="pass-startup-bar" aria-labelledby="pass-startup-title" value={10} max={100} />
              <span id="pass-startup-percent" className="startup-percent" aria-hidden="true">10%</span>
            </div>
            <button id="pass-startup-retry" type="button" hidden>다시 불러오기</button>
          </section>
        </div>
        <script dangerouslySetInnerHTML={{ __html: startupScript }} />
        {children}
      </body>
    </html>
  );
}
