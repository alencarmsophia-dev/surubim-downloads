const fs = require('fs');
const path = require('path');

const STATE_FILE = process.env.STATE_FILE || '.sentinela-state/state.json';
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';

const ENDPOINTS = [
  { name: 'Home Web', url: 'https://surubim-online.vercel.app/', type: 'html' },
  { name: 'Web Player', url: 'https://surubim-online.vercel.app/player/', type: 'html' },
  { name: 'Tutoriais', url: 'https://surubim-online.vercel.app/tutoriais/', type: 'html' },
  { name: 'Manifest PWA', url: 'https://surubim-online.vercel.app/manifest.webmanifest', type: 'json' },
  { name: 'Service Worker', url: 'https://surubim-online.vercel.app/sw.js', type: 'text' },
  { name: 'API Esportes', url: 'https://surubim-online.vercel.app/api/esportes', type: 'esportes' },
  { name: 'Versao App Android', url: 'https://surubim-online.vercel.app/app-version.json', type: 'json' },
  { name: 'Versao TV Lite', url: 'https://surubim-online.vercel.app/tv-version.json', type: 'json' },
  { name: 'Versao LG webOS', url: 'https://surubim-online.vercel.app/webos-version.json', type: 'json' },
  { name: 'Download TV Pro APK', url: 'https://github.com/alencarmsophia-dev/surubim-downloads/releases/download/tv-pro-latest/Surubim-TV-Pro.apk', type: 'head' },
  { name: 'Download Android APK', url: 'https://github.com/alencarmsophia-dev/surubim-downloads/releases/download/android-latest/Surubim.apk', type: 'head' },
  { name: 'Download TV Lite APK', url: 'https://github.com/alencarmsophia-dev/surubim-downloads/releases/download/tv-latest/Surubim-TV.apk', type: 'head' },
  { name: 'Download Roku ZIP', url: 'https://github.com/alencarmsophia-dev/surubim-downloads/releases/download/roku-latest/Surubim-Roku.zip', type: 'head' },
  { name: 'Download Windows ZIP', url: 'https://github.com/alencarmsophia-dev/surubim-downloads/releases/download/windows-latest/Surubim-Windows.zip', type: 'head' }
];

async function checkEndpoint(ep) {
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(ep.url, {
      method: ep.type === 'head' ? 'HEAD' : 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Surubim-Sentinela/1.0' }
    });
    const ms = Date.now() - t0;
    if (!res.ok) {
      return { name: ep.name, url: ep.url, ok: false, status: res.status, ms, error: `HTTP ${res.status}` };
    }
    if (ep.type === 'json' || ep.type === 'esportes') {
      const txt = await res.text();
      const data = JSON.parse(txt);
      if (ep.type === 'esportes' && !Array.isArray(data.matches) && !Array.isArray(data.leagues)) {
        return { name: ep.name, url: ep.url, ok: false, status: res.status, ms, error: 'JSON sem matches/leagues' };
      }
    }
    return { name: ep.name, url: ep.url, ok: true, status: res.status, ms, error: '' };
  } catch (err) {
    const ms = Date.now() - t0;
    return { name: ep.name, url: ep.url, ok: false, status: 0, ms, error: err.name === 'AbortError' ? 'Timeout 15s' : String(err.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

async function sendTelegram(text) {
  if (!BOT_TOKEN || !CHAT_ID) {
    console.log('Telegram secrets ausentes; pulando envio.\n' + text);
    return;
  }
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: CHAT_ID,
      text,
      disable_web_page_preview: true
    })
  });
  if (!res.ok) {
    console.error('Falha ao enviar Telegram:', res.status, await res.text());
  }
}

function readPrevState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    }
  } catch (_) {}
  return { status: 'ok', lastAlertAt: 0, failedNames: [] };
}

function writeState(st) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(st, null, 2));
}

(async () => {
  const results = await Promise.all(ENDPOINTS.map(checkEndpoint));
  const fails = results.filter(r => !r.ok);
  const slow = results.filter(r => r.ok && r.ms > 4000);
  const prev = readPrevState();
  const now = Date.now();
  const brTime = new Date(now - 3 * 3600000).toISOString().replace('T', ' ').slice(0, 16) + ' BRT';

  let summary = `### SURUBIM Sentinela 24h (${brTime})\n\n| Serviço | Status | Latência |\n|---|---|---|\n`;
  for (const r of results) {
    summary += `| ${r.name} | ${r.ok ? 'OK (' + r.status + ')' : 'FALHA: ' + r.error} | ${r.ms} ms |\n`;
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  }
  console.log(summary);

  const failKey = fails.map(f => f.name).sort().join(',');
  const prevKey = Array.isArray(prev.failedNames) ? prev.failedNames.slice().sort().join(',') : '';

  if (fails.length > 0) {
    const cooldownPassed = (now - (prev.lastAlertAt || 0)) >= 2 * 3600000;
    if (prev.status !== 'fail' || failKey !== prevKey || cooldownPassed) {
      const lines = fails.map(f => `• ${f.name}: ${f.error} (${f.ms}ms)`).join('\n');
      await sendTelegram(`🚨 SURUBIM SENTINELA — FALHA (${brTime})\n\n${lines}\n\nPainel: https://github.com/${process.env.GITHUB_REPOSITORY}/actions`);
      writeState({ status: 'fail', lastAlertAt: now, failedNames: fails.map(f => f.name) });
    } else {
      console.log('Falha continua igual dentro do cooldown de 2h; sem spam no Telegram.');
      writeState({ status: 'fail', lastAlertAt: prev.lastAlertAt, failedNames: fails.map(f => f.name) });
    }
    process.exitCode = 1;
  } else {
    if (prev.status === 'fail') {
      await sendTelegram(`✅ SURUBIM SENTINELA — NORMALIZADO (${brTime})\n\nTodos os ${results.length} serviços e links de download voltaram ao normal.`);
    } else if (slow.length > 0 && (now - (prev.lastAlertAt || 0)) >= 4 * 3600000) {
      const slowTxt = slow.map(s => `• ${s.name}: ${s.ms}ms`).join('\n');
      await sendTelegram(`⚠️ SURUBIM SENTINELA — LENTIDÃO (${brTime})\n\n${slowTxt}`);
      writeState({ status: 'ok', lastAlertAt: now, failedNames: [] });
      return;
    }
    writeState({ status: 'ok', lastAlertAt: 0, failedNames: [] });
  }
})();
