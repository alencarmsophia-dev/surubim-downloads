const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';
const IS_MANUAL = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch';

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

async function fetchTimed(url) {
  const t0 = Date.now();
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Surubim-Fiscal-EPG/1.0' } });
    const text = await r.text();
    return { ok: r.ok, status: r.status, ms: Date.now() - t0, text };
  } catch (e) {
    return { ok: false, status: 0, ms: Date.now() - t0, error: String(e.message || e) };
  } finally {
    clearTimeout(tm);
  }
}

(async () => {
  const issues = [];
  const info = [];
  const nowSec = Math.floor(Date.now() / 1000);

  // 1. API Esportes
  const esp = await fetchTimed('https://surubim-online.vercel.app/api/esportes');
  if (!esp.ok) {
    issues.push(`API Esportes falhou: ${esp.error || 'HTTP ' + esp.status}`);
  } else {
    try {
      const j = JSON.parse(esp.text);
      const mCnt = Array.isArray(j.matches) ? j.matches.length : 0;
      const lCnt = Array.isArray(j.leagues) ? j.leagues.length : 0;
      info.push(`Esportes: ${mCnt} jogos hoje, ${lCnt} ligas (${esp.ms}ms)`);
      if (lCnt === 0) issues.push('API Esportes retornou 0 ligas');
      if (esp.ms > 6000) issues.push(`API Esportes muito lenta (${esp.ms}ms)`);
    } catch (_) {
      issues.push('API Esportes retornou JSON inválido');
    }
  }

  // 2. Guia EPG (/epg.json)
  const epg = await fetchTimed('https://surubim-online.vercel.app/epg.json');
  if (!epg.ok) {
    issues.push(`Guia EPG (/epg.json) indisponível: ${epg.error || 'HTTP ' + epg.status}`);
  } else {
    try {
      const j = JSON.parse(epg.text);
      const chs = j && j.channels && typeof j.channels === 'object' ? Object.keys(j.channels) : [];
      let maxEnd = 0;
      let activeNow = 0;
      for (const k of chs) {
        const arr = j.channels[k];
        if (!Array.isArray(arr)) continue;
        for (const p of arr) {
          if (Array.isArray(p) && p.length >= 2) {
            if (p[1] > maxEnd) maxEnd = p[1];
            if (nowSec >= p[0] && nowSec < p[1]) activeNow++;
          }
        }
      }
      const hoursLeft = maxEnd > nowSec ? Math.round((maxEnd - nowSec) / 3600) : 0;
      info.push(`EPG: ${chs.length} canais, ${activeNow} no ar agora, cobertura +${hoursLeft}h`);
      if (chs.length < 10) issues.push(`EPG quase vazio (${chs.length} canais)`);
      if (hoursLeft < 6) issues.push(`EPG vencido ou quase vencendo (restam ${hoursLeft}h de grade)`);
    } catch (_) {
      issues.push('EPG (/epg.json) corrompido (JSON inválido)');
    }
  }

  const brTime = new Date(Date.now() - 3 * 3600000).toISOString().replace('T', ' ').slice(0, 16) + ' BRT';
  console.log(info.join('\n'));
  if (issues.length) {
    console.error('Problemas:', issues);
    await sendTelegram(`⚽ FISCAL ESPORTES & EPG — ALERTA (${brTime})\n\n` + issues.map(x => `• ${x}`).join('\n') + '\n\n' + info.join('\n'));
    process.exitCode = 1;
  } else if (IS_MANUAL) {
    await sendTelegram(`✅ FISCAL ESPORTES & EPG (${brTime})\n\n` + info.map(x => `• ${x}`).join('\n'));
  }
})();
