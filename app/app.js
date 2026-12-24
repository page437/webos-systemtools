'use strict';
// Shows how the TV was started and restarts it, normally or in failsafe mode.
// Everything that needs root is done by the service of Homebrew Channel.
(function () {
  var VERSION = '1.1.2', HB = 'luna://org.webosbrew.hbchannel.service/';
  // The startup script leaves these traces: it holds the lock while it runs, and only
  // a normal start writes the motd. The failsafe flag alone says nothing about this
  // start, because a failsafe start deletes it after some seconds.
  var PROBE = 'cut -d. -f1 /proc/uptime; [ -e /tmp/webosbrew_startup ] && echo ran; [ -e /tmp/webosbrew_startup.lock ] && echo busy; ' +
    '[ -e /tmp/motd ] && echo normal; ps -ef 2>/dev/null | grep -q "[/]bin/dropbear" && echo ssh; echo "hooks $(ls /var/lib/webosbrew/init.d 2>/dev/null | wc -l)"; ' +
    "ip -4 -o addr show scope global | sed -n 's/.* \\(eth\\|wlan\\)[0-9]* *inet \\([0-9.]*\\).*/ip \\2/p'";
  // Everything for the page with all details. Each part is marked, a missing one is left out.
  var APPS = '/media/developer/apps/usr/palm/applications', LS = 'luna-send -n 1 luna://com.webos.service.';
  var DETAILS = 'm() { echo; echo "@@$1"; }; m tv; ' + LS + 'tv.systemproperty/getSystemInfo \'{"keys":["modelName","firmwareVersion","sdkVersion"]}\' </dev/null; ' +
    'm net; ' + LS + 'connectionmanager/getstatus "{}" </dev/null; m wifi; ' + LS + 'wifi/getstatus "{}" </dev/null; ' +
    'm mem; cat /proc/meminfo; m apps; df -k /media/developer | tail -n 1; m temp; cat /sys/class/thermal/thermal_zone0/temp; ' +
    'm mac; cat /sys/class/net/wlan0/address; m lanmac; cat /sys/class/net/eth0/address; m telnet; ps -ef | grep "[/]bin/telnetd"; ' +
    'm hooks; ls /var/lib/webosbrew/init.d; for f in ' + APPS + '/*/appinfo.json; do m app; cat "$f"; done; true';
  var $ = function (id) { return document.getElementById(id); };
  var items = ['failsafe', 'reboot', 'more', 'close'], sel = 1, wanted = null, state = null, page = false, misses = 0, open = [], busy = false, bornAt = Date.now();

  function luna(method, params) {
    return new Promise(function (resolve, reject) {
      if (!window.PalmServiceBridge) { reject(new Error('Das geht nur auf dem Fernseher.')); return; }
      // Kept until the answer is there, or the browser may throw the line away.
      var bridge = new window.PalmServiceBridge(), done = function () { open = open.filter(function (x) { return x !== bridge; }); }; open.push(bridge);
      var late = setTimeout(function () { done(); reject(new Error('Der Homebrew Channel antwortet nicht.')); }, 8000);
      bridge.onservicecallback = function (msg) {
        clearTimeout(late); done();
        var r = {}; try { r = JSON.parse(msg); } catch (e) { /* treated as failure */ }
        if (r.returnValue === false || r.errorCode) reject(new Error(r.errorText || 'Der Homebrew Channel meldet einen Fehler.')); else resolve(r);
      };
      bridge.call(HB + method, JSON.stringify(params || {}));
    });
  }

  function look() {
    return Promise.all([luna('getConfiguration'), luna('exec', { command: PROBE })]).then(function (r) {
      var out = String(r[1].stdoutString || '').split('\n'), has = function (x) { return out.indexOf(x) >= 0; };
      var all = function (x) { return out.filter(function (l) { return l.indexOf(x + ' ') === 0; }).map(function (l) { return l.slice(x.length + 1).trim(); }); };
      misses = 0;
      state = {
        root: r[0].root !== false, next: !!r[0].failsafe, sshWanted: !!r[0].sshdEnabled, updates: !!r[0].blockUpdates,
        up: parseInt(out[0], 10) || 0, ssh: has('ssh'), ip: all('ip').join(', '), hooks: parseInt(all('hooks')[0], 10) || 0,
        mode: has('busy') ? 'busy' : has('normal') ? 'normal' : has('ran') ? 'failsafe' : 'unknown'
      };
      // While starting, the flag is only a safety net and not a wish.
      if (wanted === null && state.mode !== 'busy') wanted = state.next;
    }).catch(function (e) { if (!ready() || ++misses > 2) state = { error: e.message }; });
  }

  function since(s) {
    var m = Math.floor(s / 60), h = Math.floor(m / 60);
    return m < 1 ? 'weniger als 1 Minute' : h < 1 ? m + (m === 1 ? ' Minute' : ' Minuten') : h + ' Std. ' + m % 60 + ' Min.';
  }
  var WORDS = {
    normal: ['good', 'Normal gestartet', 'Der abgesicherte Modus ist aus. Alles läuft wie gewohnt.'],
    failsafe: ['warn', 'Abgesichert gestartet (Failsafe)', 'SSH, Update-Sperre und Startprogramme fehlen. Ein normaler Neustart behebt das meistens.'],
    busy: ['warn', 'Der Fernseher startet noch', 'Bitte kurz warten. Ausschalten in dieser Zeit führt beim nächsten Mal in den abgesicherten Modus.'],
    unknown: ['', 'Startart nicht erkennbar', 'Das Startprogramm des Homebrew Channels ist nicht gelaufen.']
  };

  function draw() {
    var w = !state ? ['', 'Einen Moment …', ''] : state.error ? ['bad', 'Keine Verbindung zum Homebrew Channel', state.error] : !state.root ? ['bad', 'Kein Root-Zugriff', 'Ohne Root kann diese App den Fernseher nicht neu starten.'] : WORDS[state.mode];
    $('state').className = w[0]; $('state').querySelector('h2').textContent = w[1]; $('state').querySelector('p').textContent = w[2];
    var facts = $('facts'); facts.innerHTML = '';
    if (ready()) [['Eingeschaltet seit', since(state.up)], ['SSH', state.ssh ? 'läuft' : state.sshWanted ? 'eingeschaltet, läuft aber nicht' : 'aus'],
      ['Nächster Start', state.mode === 'busy' ? 'noch offen' : state.next ? 'abgesichert' : 'normal'], ['Update-Sperre', !state.updates ? 'aus' : state.mode === 'normal' ? 'aktiv' : 'noch nicht aktiv'],
      ['IP-Adresse', state.ip || 'kein Netzwerk'], ['Startprogramme', !state.hooks ? 'keine' : state.mode === 'normal' ? state.hooks + ' gestartet' : state.mode === 'busy' ? 'starten gerade' : state.hooks + ', nicht gestartet']
    ].forEach(function (f) { var li = document.createElement('li'), b = document.createElement('b'); li.textContent = f[0] + ': '; b.textContent = f[1]; li.appendChild(b); facts.appendChild(li); });
    var sw = $('failsafe').querySelector('b'); sw.textContent = wanted ? 'An' : 'Aus'; sw.className = wanted ? 'on' : '';
    $('reboot').textContent = wanted ? 'Jetzt abgesichert neu starten' : 'Jetzt normal neu starten';
    $('hint').textContent = wanted ? 'Abgesichert heißt: Update-Sperre, SSH und Startprogramme bleiben dann aus. Nur zur Fehlersuche.' : '';
    items.forEach(function (id, i) { $(id).className = 'opt' + (i === sel ? ' sel' : ''); });
  }
  function gb(kb) { return (kb / 1048576).toFixed(1).replace('.', ',') + ' GB'; }
  function details(text) {
    var got = {}, apps = [], json = function (s) { try { return JSON.parse(String(s || '').replace(/^\uFEFF/, '')); } catch (e) { return {}; } };
    String(text || '').split('\n@@').slice(1).forEach(function (p) {
      var cut = p.indexOf('\n'), name = p.slice(0, cut), body = p.slice(cut + 1).trim();
      if (name === 'app') { var a = json(body); if (a.id) apps.push(a); } else got[name] = body;
    });
    var tv = json(got.tv), net = json(got.net), wifi = json(got.wifi).networkInfo || {}, mem = {}, disk = (got.apps || '').split(/\s+/);
    (got.mem || '').split('\n').forEach(function (l) { var x = l.split(/[:\s]+/); mem[x[0]] = +x[1]; });
    var cable = net.wired && net.wired.state === 'connected', line = (cable ? net.wired : net.wifi) || {}, on = line.state === 'connected';
    var hb = apps.filter(function (a) { return a.id === 'org.webosbrew.hbchannel'; })[0], temp = parseInt(got.temp, 10);
    var bars = wifi.signalBars, hooks = (got.hooks || '').split(/\s+/).filter(Boolean);
    return [
      ['Fernseher', [['Modell', tv.modelName], ['webOS', tv.sdkVersion], ['Firmware', tv.firmwareVersion], ['Homebrew Channel', hb && hb.version], ['Temperatur im Gerät', temp > 0 && Math.round(temp > 1000 ? temp / 1000 : temp) + ' °C']]],
      ['Netzwerk', [['Verbindung', !on ? 'keine' : cable ? 'Kabel' : 'WLAN „' + (line.ssid || '') + '“'], ['WLAN-Empfang', on && !cable && bars !== undefined && (bars <= 1 ? 'schwach' : bars === 2 ? 'mittel' : 'gut') + (wifi.signalLevel ? ' (' + wifi.signalLevel + ' von 100)' : '')],
        ['IP-Adresse', on && line.ipAddress], ['Router', on && line.gateway], ['Internet', net.isInternetConnectionAvailable ? 'erreichbar' : 'nicht erreichbar'], ['Geräte-Adresse (MAC)', cable ? got.lanmac : got.mac]]],
      ['Speicher', [['Für Apps frei', disk.length > 3 && gb(+disk[3]) + ' von ' + gb(+disk[1])], ['Arbeitsspeicher frei', mem.MemAvailable && gb(mem.MemAvailable) + ' von ' + gb(mem.MemTotal)]]],
      ['Start und Zugang', [['Gestartet', { normal: 'normal', failsafe: 'abgesichert', busy: 'startet noch' }[state.mode] || 'unbekannt'], ['Eingeschaltet seit', since(state.up)], ['SSH', state.ssh ? 'läuft (root@' + (state.ip.split(',')[0] || '…') + ')' : 'läuft nicht'], ['Telnet', got.telnet ? 'läuft' : 'läuft nicht'], ['Update-Sperre', state.updates && state.mode === 'normal' ? 'aktiv' : 'nicht aktiv']]
        .concat(hooks.map(function (h, i) { return [i ? '' : 'Startprogramme', h.replace(/^\d+-/, '')]; }))],
      ['Installierte Apps', apps.map(function (a) { return [a.title || a.id, a.version]; }).sort(function (a, b) { return a[0].toLowerCase() < b[0].toLowerCase() ? -1 : 1; })]
    ].map(function (g) {
      // One column holds 21 lines.
      if (g[1].length > 21) g[1] = g[1].slice(0, 20).concat([['… und ' + (g[1].length - 20) + ' weitere', ' ']]);
      return g;
    });
  }
  function showPage() {
    if (!page) return;
    luna('exec', { command: DETAILS }).then(function (r) {
      if (!page) return;
      var box = $('groups'); box.innerHTML = '';
      details(r.stdoutString).forEach(function (g) {
        var lines = g[1].filter(function (l) { return l[1]; }); if (!lines.length) return;
        var d = document.createElement('div'), h = document.createElement('h2'); d.className = 'group'; h.textContent = g[0]; d.appendChild(h);
        lines.forEach(function (l) { var x = document.createElement('div'), s = document.createElement('span'), b = document.createElement('b'); s.textContent = l[0]; b.textContent = l[1]; x.appendChild(s); x.appendChild(b); d.appendChild(x); });
        box.appendChild(d);
      });
    }).catch(function (e) { $('groups').textContent = e.message; });
  }
  function turnPage(open) { page = open; $('page').className = open ? '' : 'off'; if (open) { $('groups').textContent = 'Einen Moment …'; showPage(); } }
  function ready() { return !!state && !state.error && state.root; }

  function cover(text) { $('cover').textContent = text; $('cover').className = text ? '' : 'off'; }
  function reboot() {
    if (busy) return;
    busy = true; var fail = !!wanted;
    if (state && state.root === false) { sorry('Dafür braucht die App Root-Zugriff.'); return; }
    cover('Der Fernseher startet jetzt ' + (fail ? 'abgesichert' : 'normal') + ' neu.\nDanach bitte zwei Minuten eingeschaltet lassen.');
    // The choice must be on the disk before the power goes.
    luna('setConfiguration', { failsafe: fail })
      .then(function () { return luna('exec', { command: 'sync' }); })
      .then(function () { return luna('getConfiguration'); })
      .then(function (c) { if (!!c.failsafe !== fail) throw new Error('Die Einstellung ließ sich nicht speichern.'); })
      .then(function () {
        luna('reboot').catch(function () { /* the TV may be gone before it answers */ });
        setTimeout(function () { sorry('Der Neustart hat nicht geklappt.'); }, 30000);
      }).catch(function (e) { sorry(e.message); });
  }
  function sorry(text) {
    cover(text + '\nEs wurde nicht neu gestartet.');
    setTimeout(function () { busy = false; cover(''); look().then(draw); }, 5000);
  }
  function quit() { if (window.webOSSystem && window.webOSSystem.close) window.webOSSystem.close(); window.close(); }
  function press(id) {
    if (busy) return;
    if (id === 'failsafe') { if (ready()) { wanted = !wanted; draw(); } } else if (id === 'reboot') reboot(); else if (id === 'more') { if (ready()) turnPage(true); } else quit();
  }

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    if (page) { if (k === 461 || k === 27 || k === 13) { e.preventDefault(); if (!e.repeat) turnPage(false); } return; }
    if (k === 461 || k === 27) { e.preventDefault(); if (!busy) quit(); return; }
    if (k === 38 || k === 40) { e.preventDefault(); sel = (sel + (k === 40 ? 1 : items.length - 1)) % items.length; draw(); }
    // The press that opened the app, or a held key, must not restart the TV.
    else if (k === 13) { e.preventDefault(); if (!e.repeat && Date.now() - bornAt > 1000) press(items[sel]); }
    else if ((k === 37 || k === 39) && items[sel] === 'failsafe') { e.preventDefault(); if (!busy && ready()) { wanted = k === 39; draw(); } }
  });
  $('page').addEventListener('click', function () { turnPage(false); });
  items.forEach(function (id, i) {
    $(id).addEventListener('mouseover', function () { if (sel !== i) { sel = i; draw(); } });
    $(id).addEventListener('click', function () { if (Date.now() - bornAt > 1000) { sel = i; draw(); press(id); } });
  });

  $('foot').textContent = 'Version ' + VERSION + ' · created by page437 with claude.ai';
  draw(); look().then(draw);
  setInterval(function () { if (!busy && !document.hidden) look().then(draw).then(showPage); }, 5000);
}());
