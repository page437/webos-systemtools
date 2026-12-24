// Runs the app in Chromium with a pretended Homebrew Channel. Nothing is restarted.
//   NODE_PATH=<node_modules with playwright> CHROME=<chromium> npm test [-- <dir for pictures>]
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2], wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (what, good, seen) => { if (!good) bad++; console.log((good ? 'ok      ' : 'FALSCH  ') + what + (good ? '' : ' ' + JSON.stringify(seen))); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  const open = async (tv) => {
    const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
    p.on('pageerror', (e) => ok('Browserfehler ' + e.message, false));
    await p.addInitScript((tv) => {
      window.tv = tv; window.calls = []; window.webOSSystem = { close: () => calls.push(['close']) };
      // The press that opened the app arrives right after loading.
      addEventListener('load', () => { const e = new Event('keydown'); e.keyCode = 13; document.dispatchEvent(e); setTimeout(() => { window.first = calls.length; }, 100); });
      window.PalmServiceBridge = function () {
        this.call = (uri, body) => {
          const m = uri.split('/').pop(), q = JSON.parse(body); if (m !== 'getConfiguration' && !/uptime|@@/.test(q.command)) calls.push([m, q]);
          let r = { returnValue: true };
          if (tv.dead) r = { returnValue: false, errorText: 'Dienst fehlt' };
          else if (m === 'getConfiguration') r = { returnValue: true, root: tv.root !== false, failsafe: !!tv.failsafe, sshdEnabled: true, blockUpdates: true };
          else if (m === 'setConfiguration' && !tv.stuck) tv.failsafe = q.failsafe;
          else if (m === 'exec') r.stdoutString = /@@/.test(q.command) ? tv.details : tv.probe;
          setTimeout(() => this.onservicecallback(JSON.stringify(r)), 20);
        };
      };
    }, tv);
    await p.goto('file://' + path.join(__dirname, '../app/index.html')); await wait(200);
    p.t = (s) => p.$eval(s, (x) => x.textContent); p.calls = () => p.evaluate(() => calls);
    return p;
  };
  const NORMAL = '141\nran\nnormal\nssh\nhooks 3\nip 192.0.2.7\n', SAFE = '400\nran\nhooks 3\n';
  await Promise.all([
    (async () => {
      const p = await open({ probe: NORMAL });
      ok('normal: Anzeige', /^Normal gestartet/.test(await p.t('#state h2')) && /Aus/.test(await p.t('#failsafe b')) && /2 Minuten.*192\.0\.2\.7.*3 gestartet/.test(await p.t('#facts')), await p.t('#info'));
      const first = await p.evaluate(() => first); ok('OK direkt nach dem Öffnen tut nichts', first === 0, first);
      if (out) await p.screenshot({ path: out + '/normal.png' });
      await wait(1100); await p.keyboard.press('Enter'); await wait(300);
      ok('normal neu starten', JSON.stringify(await p.calls()) === '[["setConfiguration",{"failsafe":false}],["exec",{"command":"sync"}],["reboot",{}]]', await p.calls());
      await p.keyboard.press('Enter'); await wait(100); ok('nur einmal', (await p.calls()).length === 3, await p.calls());
    })(),
    (async () => {
      const p = await open({ probe: NORMAL }); await wait(1100);
      await p.keyboard.press('ArrowUp'); await p.keyboard.press('Enter');
      ok('abgesichert ausgewählt, noch nichts geändert', /abgesichert/.test(await p.t('#reboot')) && (await p.calls()).length === 0, await p.calls());
      if (out) await p.screenshot({ path: out + '/abgesichert.png' });
      await wait(5200); ok('Auswahl bleibt beim Auffrischen', await p.t('#failsafe b') === 'An');
      await p.keyboard.press('ArrowLeft'); ok('Links: aus', await p.t('#failsafe b') === 'Aus'); await p.keyboard.press('ArrowRight');
      await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await wait(300);
      const c = await p.calls(); ok('abgesichert neu starten', c[0][1].failsafe === true && c[2][0] === 'reboot', c);
    })(),
    (async () => {
      const p = await open({ probe: SAFE }); ok('abgesicherter Start erkannt, obwohl der Schalter aus ist', /^Abgesichert/.test(await p.t('#state h2')) && /läuft aber nicht.*kein Netzwerk.*3, nicht gestartet/.test(await p.t('#facts')), await p.t('#info'));
      if (out) await p.screenshot({ path: out + '/failsafe.png' });
      await wait(1000); await p.click('#close'); ok('Schließen ändert nichts', JSON.stringify(await p.calls()) === '[["close"]]', await p.calls());
    })(),
    (async () => {
      const p = await open({ probe: '20\nran\nbusy\nnormal\n', failsafe: true });
      ok('startet noch: Hinweis, Schalter nicht vorbelegt', /startet noch/.test(await p.t('#state h2')) && await p.t('#failsafe b') === 'Aus', await p.t('#info'));
    })(),
    (async () => {
      const p = await open({ probe: NORMAL, failsafe: true }); ok('nächster Start schon abgesichert', await p.t('#failsafe b') === 'An' && /Start: abgesichert/.test(await p.t('#facts')), await p.t('#facts'));
    })(),
    (async () => {
      const app = (id, title) => '\n@@app\n' + JSON.stringify({ id, title, version: '1.2.3' }, null, 1);
      const details = '\n@@tv\n{"modelName":"TEST55","sdkVersion":"6.5.3","firmwareVersion":"03.1"}\n\n@@net\n{"isInternetConnectionAvailable":true,"wired":{"state":"disconnected"},"wifi":{"state":"connected","ssid":"<b>Heim</b>","ipAddress":"192.0.2.7","gateway":"192.0.2.1"}}\n\n@@wifi\n{"networkInfo":{"signalBars":1,"signalLevel":49}}\n\n@@mem\nMemTotal: 1096864 kB\nMemAvailable: 370500 kB\n\n@@apps\n/dev/x 2136284 1791932 327968 85% /mnt\n\n@@temp\n51000\n\n@@telnet\nx\n\n@@hooks\n50-eins\nzwei\ndrei\n' + app('org.webosbrew.hbchannel', 'Homebrew Channel') + '\n@@app\nkaputt{' + Array.from({ length: 15 }, (_, i) => app('a' + i, 'App ' + i)).join('');
      const p = await open({ probe: NORMAL, details }); await wait(1100); await p.click('#more'); await wait(300); const t = await p.t('#groups');
      ok('alle Infos', ['TEST55', '51 °C', '<b>Heim</b>', 'schwach (49 von 100)', '0,3 GB von 2,0 GB', 'root@192.0.2.7', 'eins', 'App 14'].every((x) => t.includes(x)), t);
      ok('alles passt auf den Bildschirm', await p.$$eval('.group', (g) => g.every((x) => { const r = x.getBoundingClientRect(); return r.right <= 1920 && r.bottom <= 1040 && r.left >= 0; }) && g.length === 5));
      if (out) await p.screenshot({ path: out + '/infos.png' });
      const many = await open({ probe: NORMAL, details: details + Array.from({ length: 30 }, (_, i) => app('b' + i, 'Weitere ' + i)).join('') }); await wait(1100); await many.click('#more'); await wait(300);
      ok('viele Apps: gekürzt und im Bild', /und 26 weitere/.test(await many.t('#groups')) && await many.$$eval('.group', (g) => g.every((x) => x.getBoundingClientRect().bottom <= 1040 && x.getBoundingClientRect().right <= 1920)), await many.t('#groups'));
      await p.keyboard.press('Enter'); await wait(100); ok('OK schließt nur die Infos', await p.$eval('#page', (x) => x.className === 'off') && (await p.calls()).length === 0, await p.calls());
    })(),
    (async () => {
      const p = await open({ dead: true }); await wait(1100); await p.keyboard.press('Enter'); await wait(200);
      ok('ohne Homebrew Channel: Meldung, kein Neustart', /Keine Verbindung/.test(await p.t('#state h2')) && /Dienst fehlt[^]*nicht neu gestartet/.test(await p.t('#cover')) && !(await p.calls()).some((c) => c[0] === 'reboot'), await p.calls());
      const q = await open({ probe: NORMAL, root: false }); await wait(1100); await q.keyboard.press('Enter'); await wait(200);
      ok('ohne Root: Meldung, kein Neustart', /Kein Root/.test(await q.t('#state h2')) && /Root-Zugriff/.test(await q.t('#cover')) && (await q.calls()).length === 0, await q.calls());
    })(),
    (async () => {
      const p = await open({ probe: NORMAL }); await p.evaluate(() => { tv.dead = true; }); await wait(5300);
      ok('ein Aussetzer ändert die Anzeige nicht', /^Normal/.test(await p.t('#state h2')), await p.t('#state h2'));
      await p.evaluate(() => { tv.dead = false; }); await p.keyboard.press('Enter'); await wait(300); ok('danach geht der Neustart', (await p.calls()).some((c) => c[0] === 'reboot'), await p.calls());
    })(),
    (async () => {
      const p = await open({ probe: NORMAL, stuck: true }); await wait(1100); await p.click('#failsafe'); await p.click('#reboot'); await wait(300);
      ok('nicht gespeichert: kein Neustart', !(await p.calls()).some((c) => c[0] === 'reboot') && /nicht speichern/.test(await p.t('#cover')), await p.calls());
      await p.keyboard.press('Escape'); await wait(5400); ok('danach wieder bedienbar', await p.$eval('#cover', (x) => x.className === 'off'));
    })()
  ]);
  await b.close(); console.log('Falsch: ' + bad); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log(e); process.exit(1); });
