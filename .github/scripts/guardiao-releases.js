const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';
const IS_MANUAL = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch';

const VERSION_JSONS = [
  { name: 'App Android', url: 'https://surubim-online.vercel.app/app-version.json', key: 'apkUrl' },
  { name: 'TV Lite', url: 'https://surubim-online.vercel.app/tv-version.json', key: 'apkUrl' },
  { name: 'LG webOS', url: 'https://surubim-online.vercel.app/webos-version.json', key: 'url' }
];

const DIRECT_ASSETS = [
  { name: 'TV Pro APK', url: 'https://github.com/alencarmsophia-dev/surubim-downloads/releases/download/tv-pro-latest/Surubim-TV-Pro.apk', minBytes: 500000 },
  { name: 'Android APK', url: 'https://github.com/alencarmsophia-dev/surubim-downloads/releases/download/android-latest/Surubim.apk', minBytes: 500000 },
  { name: 'TV Lite APK', url: 'https://github.com/alencarmsophia-dev/surubim-downloads/releases/download/tv-latest/Surubim-TV.apk', minBytes: 500000 },
  { name: 'Roku ZIP', url: 'https://github.com/alencarmsophia-dev/surubim-downloads/releases/download/roku-latest/Surubim-Roku.zip', minBytes: 20000 },
  { name: 'Windows ZIP', url: 'https://github.com/alencarmsophia-dev/surubim-downloads/releases/download/windows-latest/Surubim-Windows.zip', minBytes: 500000 }
];

async function sendTelegram(text) {
  if (!BOT_TOKEN || !CHAT_ID) {
    console.log('Telegram ausente:\n' + text);
    return;
  }
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: CHAT_ID, text: text.slice(0, 4000), disable_web_page_preview: true })
  });
}

async function headSize(url) {
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: ctrl.signal });
    const len = parseInt(r.headers.get('content-length') || '0', 10) || 0;
    return { ok: r.ok, status: r.status, len };
  } catch (e) {
    return { ok: false, status: 0, len: 0, err: String(e.message || e) };
  } finally {
    clearTimeout(tm);
  }
}

(async () => {
  const issues = [];
  const okLines = [];

  for (const vj of VERSION_JSONS) {
    try {
      const r = await fetch(vj.url);
      if (!r.ok) { issues.push(`${vj.name}: version JSON HTTP ${r.status}`); continue; }
      const j = await r.json();
      const targetUrl = j[vj.key];
      if (!targetUrl) { issues.push(`${vj.name}: campo ${vj.key} vazio no JSON`); continue; }
      const h = await headSize(targetUrl);
      if (!h.ok) issues.push(`${vj.name}: link de update quebrado (HTTP ${h.status})`);
      else if (h.len > 0 && h.len < 20000) issues.push(`${vj.name}: arquivo de update suspeito (${h.len} bytes)`);
      else okLines.push(`${vj.name}: v${j.versionName || j.name || j.versionCode} (${(h.len/1048576).toFixed(1)} MB)`);
    } catch (e) {
      issues.push(`${vj.name}: erro ao validar JSON (${e.message})`);
    }
  }

  for (const a of DIRECT_ASSETS) {
    const h = await headSize(a.url);
    if (!h.ok) issues.push(`Release ${a.name}: fora do ar (HTTP ${h.status})`);
    else if (h.len > 0 && h.len < a.minBytes) issues.push(`Release ${a.name}: tamanho muito baixo (${h.len} bytes — possivel arquivo corrompido)`);
    else okLines.push(`${a.name}: OK (${(h.len/1048576).toFixed(1)} MB)`);
  }

  const brTime = new Date(Date.now() - 3 * 3600000).toISOString().replace('T', ' ').slice(0, 16) + ' BRT';
  console.log(okLines.join('\n'));
  if (issues.length) {
    console.error(issues.join('\n'));
    await sendTelegram(`📦 GUARDIÃO DE RELEASES — ALERTA (${brTime})\n\n` + issues.map(x => `• ${x}`).join('\n'));
    process.exitCode = 1;
  } else if (IS_MANUAL) {
    await sendTelegram(`✅ GUARDIÃO DE RELEASES (${brTime})\n\n` + okLines.map(x => `• ${x}`).join('\n'));
  }
})();
