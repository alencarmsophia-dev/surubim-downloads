const fs = require('fs');
const { chromium } = require('playwright-core');

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';
const IS_MANUAL = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch';
const CHROME_PATH = process.env.CHROME_PATH || '/usr/bin/google-chrome';

const TARGETS = [
  { name: 'Home Desktop', url: 'https://surubim-online.vercel.app/', viewport: { width: 1366, height: 768 } },
  { name: 'Home Mobile', url: 'https://surubim-online.vercel.app/', viewport: { width: 390, height: 844 } },
  { name: 'Player Desktop', url: 'https://surubim-online.vercel.app/player/', viewport: { width: 1366, height: 768 } },
  { name: 'Player Mobile', url: 'https://surubim-online.vercel.app/player/', viewport: { width: 390, height: 844 } },
  { name: 'Tutoriais Mobile', url: 'https://surubim-online.vercel.app/tutoriais/', viewport: { width: 390, height: 844 } }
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

(async () => {
  const browser = await chromium.launch({
    executablePath: fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });

  const bugs = [];
  const summaryRows = [];

  for (const t of TARGETS) {
    const ctx = await browser.newContext({ viewport: t.viewport });
    const page = await ctx.newPage();
    const pageBugs = [];

    page.on('pageerror', (err) => {
      pageBugs.push(`JS Crash: ${String(err.message || err).slice(0, 140)}`);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (!/favicon|401|net::ERR_ABORTED/i.test(txt)) {
          pageBugs.push(`Console Error: ${txt.slice(0, 140)}`);
        }
      }
    });
    page.on('response', (res) => {
      const u = res.url();
      if (u.startsWith('https://surubim-online.vercel.app/') && res.status() >= 400 && !/\/api\/(sync|login|pkg|refresh)/.test(u)) {
        pageBugs.push(`HTTP ${res.status()} em ${u.replace('https://surubim-online.vercel.app', '')}`);
      }
    });

    try {
      const resp = await page.goto(t.url, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(2200);
      if (!resp || resp.status() >= 400) {
        pageBugs.push(`Pagina retornou HTTP ${resp ? resp.status() : '0'}`);
      }
      const metrics = await page.evaluate(() => {
        const textLen = (document.body && document.body.innerText || '').trim().length;
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const brokenImgs = Array.from(document.querySelectorAll('img')).filter(im => im.complete && im.naturalWidth === 0 && im.offsetParent !== null).length;
        return { textLen, overflow, brokenImgs };
      });
      if (metrics.textLen < 40) pageBugs.push(`Possivel tela branca (texto=${metrics.textLen} chars)`);
      if (metrics.overflow > 6) pageBugs.push(`Layout estourado (+${metrics.overflow}px horizontal)`);
      if (metrics.brokenImgs > 0) pageBugs.push(`${metrics.brokenImgs} imagem(ns) visivel(is) quebrada(s)`);
    } catch (e) {
      pageBugs.push(`Falha ao abrir pagina: ${String(e.message || e).slice(0, 140)}`);
    } finally {
      await ctx.close();
    }

    const uniq = Array.from(new Set(pageBugs));
    summaryRows.push(`| ${t.name} | ${uniq.length ? '❌ ' + uniq.length + ' bug(s)' : '✅ OK'} |`);
    if (uniq.length) {
      bugs.push({ target: t.name, list: uniq.slice(0, 4) });
    }
  }

  await browser.close();

  const brTime = new Date(Date.now() - 3 * 3600000).toISOString().replace('T', ' ').slice(0, 16) + ' BRT';
  const md = `### Agente Caçador de Bugs E2E (${brTime})\n\n| Tela | Resultado |\n|---|---|\n${summaryRows.join('\n')}\n`;
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);

  if (bugs.length > 0) {
    const lines = [`🐛 CAÇADOR DE BUGS E2E — ${bugs.length} tela(s) com problema (${brTime})`, ''];
    for (const b of bugs) {
      lines.push(`📍 ${b.target}:`);
      for (const item of b.list) lines.push(`  • ${item}`);
    }
    lines.push('', `Log: https://github.com/${process.env.GITHUB_REPOSITORY}/actions`);
    await sendTelegram(lines.join('\n'));
    process.exitCode = 1;
  } else if (IS_MANUAL) {
    await sendTelegram(`✅ CAÇADOR DE BUGS E2E (${brTime})\n\nTodas as ${TARGETS.length} telas (Desktop e Mobile) abriram sem erros de JS, sem HTTP quebrado e sem overflow.`);
  }
})();
