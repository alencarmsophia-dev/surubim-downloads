const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';
const GH_PAT = process.env.GH_PAT_READ || '';
const OWNER = 'alencarmsophia-dev';

const PRIVATE_REPOS = [
  'surubim-online',
  'surubim-tv-pro',
  'surubim-app',
  'surubim-webos',
  'surubim-tizen'
];

async function fetchJson(url, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Surubim-Relator/1.0', ...headers }, signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function sendTelegram(text) {
  if (!BOT_TOKEN || !CHAT_ID) {
    console.log('Telegram secrets ausentes; imprimindo relatorio:\n' + text);
    return;
  }
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: CHAT_ID, text, disable_web_page_preview: true })
  });
}

(async () => {
  const brDate = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const [appV, tvV, webosV, esp, rels] = await Promise.all([
    fetchJson('https://surubim-online.vercel.app/app-version.json'),
    fetchJson('https://surubim-online.vercel.app/tv-version.json'),
    fetchJson('https://surubim-online.vercel.app/webos-version.json'),
    fetchJson('https://surubim-online.vercel.app/api/esportes'),
    fetchJson(`https://api.github.com/repos/${OWNER}/surubim-downloads/releases?per_page=8`)
  ]);

  const lines = [`📊 SURUBIM — Boletim Diário (${brDate})`, ''];
  lines.push('🌐 Site & APIs:');
  lines.push(`• App Mobile: ${appV ? 'v' + (appV.versionName || appV.versionCode) : 'indisponível'}`);
  lines.push(`• TV Lite: ${tvV ? 'v' + (tvV.versionName || tvV.versionCode) : 'indisponível'}`);
  lines.push(`• LG webOS: ${webosV ? 'v' + (webosV.name || webosV.versionCode) : 'indisponível'}`);
  const mCount = esp && Array.isArray(esp.matches) ? esp.matches.length : -1;
  lines.push(`• Esportes API: ${mCount >= 0 ? mCount + ' jogos hoje' : 'indisponível'}`);

  if (Array.isArray(rels) && rels.length) {
    lines.push('', '📦 Releases Públicas:');
    for (const r of rels.slice(0, 5)) {
      const dt = (r.published_at || '').slice(0, 10);
      lines.push(`• ${r.tag_name} (${dt})`);
    }
  }

  if (GH_PAT) {
    lines.push('', '🛠️ Últimos Builds (Privados):');
    for (const repo of PRIVATE_REPOS) {
      const data = await fetchJson(`https://api.github.com/repos/${OWNER}/${repo}/actions/runs?per_page=1`, {
        Authorization: `Bearer ${GH_PAT}`
      });
      const run = data && Array.isArray(data.workflow_runs) && data.workflow_runs[0];
      if (!run) {
        lines.push(`• ${repo}: sem runs`);
      } else {
        const ic = run.conclusion === 'success' ? '✅' : (run.conclusion === 'failure' ? '❌' : '⏳');
        lines.push(`• ${ic} ${repo} (${run.head_branch}): ${run.conclusion || run.status}`);
      }
    }
  }

  const msg = lines.join('\n');
  console.log(msg);
  await sendTelegram(msg);
})();
