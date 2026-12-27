'use strict';
// Shows how the TV was started, restarts it (normally or in failsafe mode) and chooses
// the home screen and the app that opens after a cold start.
// Everything that needs root is done by the service of Homebrew Channel.
(function () {
  var VERSION = '1.6.0', HB = 'luna://org.webosbrew.hbchannel.service/';
  // The startup script leaves these traces: it holds the lock while it runs, and only
  // a normal start writes the motd. The failsafe flag alone says nothing about this
  // start, because a failsafe start deletes it after some seconds.
  var PROBE = 'cut -d. -f1 /proc/uptime; [ -e /tmp/webosbrew_startup ] && echo ran; [ -e /tmp/webosbrew_startup.lock ] && echo busy; ' +
    '[ -e /tmp/motd ] && echo normal; ps -ef 2>/dev/null | grep -q "[/]bin/dropbear" && echo ssh; echo "hooks $(ls /var/lib/webosbrew/init.d 2>/dev/null | wc -l)"; ' +
    "ip -4 -o addr show scope global | sed -n 's/.* \\(eth\\|wlan\\)[0-9]* *inet \\([0-9.]*\\).*/ip \\2/p'; " +
    "sed -n 's/^cpu  */cpu /p' /proc/stat; sed -n 's/^\\(MemTotal\\|MemAvailable\\): *\\([0-9]*\\).*/\\1 \\2/p' /proc/meminfo";
  // Everything for the page with all details. Each part is marked, a missing one is left out.
  var APPS = '/media/developer/apps/usr/palm/applications', LS = 'luna-send -n 1 luna://com.webos.service.';
  var DETAILS = 'm() { echo; echo "@@$1"; }; m tv; ' + LS + 'tv.systemproperty/getSystemInfo \'{"keys":["modelName","firmwareVersion","sdkVersion"]}\' </dev/null; ' +
    'm net; ' + LS + 'connectionmanager/getstatus "{}" </dev/null; m wifi; ' + LS + 'wifi/getstatus "{}" </dev/null; ' +
    'm mem; cat /proc/meminfo; m apps; df -k /media/developer | tail -n 1; m temp; cat /sys/class/thermal/thermal_zone0/temp; ' +
    'm mac; cat /sys/class/net/wlan0/address; m lanmac; cat /sys/class/net/eth0/address; m telnet; ps -ef | grep "[/]bin/telnetd"; ' +
    'm hooks; ls /var/lib/webosbrew/init.d; for f in ' + APPS + '/*/appinfo.json; do m app; cat "$f"; done; true';
  // The home screen is changed by the scripts of the Luma app. They mount it over LG's
  // menu and undo that completely; the app to open is one line for Luma's boot script.
  var LUMA = APPS + '/io.github.page437.luma', LH = '/var/lib/luma-home';
  var BOOT = 'm() { echo; echo "@@$1"; }; m luma; [ -f ' + LUMA + '/home.sh ] && echo ja; m fresh; cmp -s ' + LUMA + '/home.sh ' + LH + '/home.sh && echo ja; m early; grep -q start-app ' + LH + '/home.sh && echo ja; ' +
    'm home; grep -q "\\"enabled\\": true" ' + LH + '/state.json && echo luma; m target; cat ' + LH + '/start-app; ' +
    'm last; cat ' + LH + '/input-policy.json || cat /var/lib/eim/lastinput; m log; tail -n 3 ' + LH + '/boot.log; ' +
    'm points; luna-send -n 1 luna://com.webos.applicationManager/listLaunchPoints "{}" </dev/null; true';
  var $ = function (id) { return document.getElementById(id); };
  var MAIN = ['failsafe', 'reboot', 'start', 'free', 'more', 'close'], SUB = ['home', 'target', 'back'], items = MAIN, sel = 1, boot = null, picking = null, wanted = null, state = null, page = false, misses = 0, open = [], busy = false, ticks = null, cpu = null, bornAt = Infinity;

  function luna(method, params, patience) {
    return new Promise(function (resolve, reject) {
      if (!window.PalmServiceBridge) { reject(new Error('Das geht nur auf dem Fernseher.')); return; }
      // Kept until the answer is there, or the browser may throw the line away.
      var bridge = new window.PalmServiceBridge(), done = function () { open = open.filter(function (x) { return x !== bridge; }); }; open.push(bridge);
      var late = setTimeout(function () { done(); reject(new Error('Der Homebrew Channel antwortet nicht.')); }, patience || 8000);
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
      misses = 0; measure(all('cpu')[0]);
      state = {
        ram: parseInt(all('MemTotal')[0], 10) || 0, free: parseInt(all('MemAvailable')[0], 10) || 0,
        root: r[0].root !== false, next: !!r[0].failsafe, sshWanted: !!r[0].sshdEnabled, updates: !!r[0].blockUpdates,
        up: parseInt(out[0], 10) || 0, ssh: has('ssh'), ip: all('ip').join(', '), hooks: parseInt(all('hooks')[0], 10) || 0,
        mode: has('busy') ? 'busy' : has('normal') ? 'normal' : has('ran') ? 'failsafe' : 'unknown'
      };
      // While starting, the flag is only a safety net and not a wish.
      if (wanted === null && state.mode !== 'busy') wanted = state.next;
    }).catch(function (e) { if (!ready() || ++misses > 2) state = { error: e.message }; });
  }

  // The kernel only counts up, so the load is the difference between two looks.
  function measure(line) {
    var n = String(line || '').split(/\s+/).map(Number), now = { all: 0, idle: n[3] + n[4] };
    n.slice(0, 8).forEach(function (x) { now.all += x; });
    if (!(now.all > 0)) return;
    var all = ticks ? now.all - ticks.all : 0;
    if (all > 0) cpu = Math.max(0, Math.min(100, Math.round(100 - 100 * (now.idle - ticks.idle) / all)));
    ticks = now;
  }
  function bar(id, percent, text) {
    $(id).querySelector('b').textContent = text;
    var fill = $(id).querySelector('i'); fill.style.width = (percent || 0) + '%'; fill.className = percent >= 90 ? 'full' : '';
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
    $('load').className = ready() ? '' : 'off';
    if (ready()) {
      var used = state.ram && state.free ? Math.round(100 - 100 * state.free / state.ram) : null;
      bar('cpu', cpu, cpu === null ? 'wird gemessen …' : cpu + ' %');
      bar('ram', used, used === null ? 'nicht lesbar' : used + ' % (' + gb(state.ram - state.free) + ' von ' + gb(state.ram) + ')');
    }
    var sw = $('failsafe').querySelector('b'); sw.textContent = wanted ? 'An' : 'Aus'; sw.className = wanted ? 'on' : '';
    $('reboot').textContent = wanted ? 'Kaltstart, abgesichert' : 'Kaltstart: jetzt neu starten';
    $('hint').textContent = wanted ? 'Abgesichert heißt: Update-Sperre, SSH und Startprogramme bleiben dann aus. Nur zur Fehlersuche.' : '';
    items.forEach(function (id, i) { $(id).className = 'opt' + (i === sel ? ' sel' : ''); });
    if (items === SUB) drawBoot();
  }
  // --- home screen and start app ---
  function json(s) { try { return JSON.parse(String(s || '')); } catch (e) { return {}; } }
  function parts(text) {
    var got = {};
    String(text || '').split('\n@@').slice(1).forEach(function (p) { var cut = p.indexOf('\n'); got[p.slice(0, cut)] = p.slice(cut + 1).trim(); });
    return got;
  }
  function readBoot() {
    return luna('exec', { command: BOOT }).then(function (r) {
      var g = parts(r.stdoutString), last = json(g.last); last = last.lastinput || last;
      var apps = (json(g.points).launchPoints || []).filter(function (a) { return a.id && a.title && a.id !== 'io.github.page437.luma' && a.id !== 'io.github.page437.systemtools'; })
        .map(function (a) { return { id: a.id, title: a.title }; }).sort(function (a, b) { return a.title.toLowerCase() < b.title.toLowerCase() ? -1 : 1; });
      var inputs = [1, 2, 3, 4].map(function (n) { return { id: 'com.webos.app.hdmi' + n, title: 'HDMI ' + n }; });
      boot = { luma: g.luma === 'ja', able: /ja/.test(g.early || ''), fresh: g.fresh === 'ja', home: g.home === 'luma' ? 'luma' : 'lg', target: g.target || '', last: last.physicalLastSourceAppId || last.appId || '',
        list: [{ id: '', title: 'Startbildschirm' }].concat(inputs, apps.filter(function (a) { return !/^com\.webos\.app\.hdmi/.test(a.id); })) };
    });
  }
  function name(id) { var hit = boot.list.filter(function (a) { return a.id === id; })[0]; return hit ? hit.title : id; }
  function drawBoot() {
    var b = boot, on = b && b.home === 'luma';
    $('last').textContent = !b ? 'Einen Moment …' : 'Letzter Eingang, den der Fernseher gespeichert hat: ' + (b.last ? name(b.last) : 'keiner');
    $('after').textContent = !b ? '' : 'Nach dem Kaltstart erscheint: ' + (on ? (b.target ? 'kurz Luma, dann ' + name(b.target) : 'Luma') : (b.last ? name(b.last) : 'das LG-Menü'));
    var stale = on && b.luma && !b.fresh;   // the app was updated, its boot script is still the old one
    $('home').querySelector('b').textContent = !b ? '' : stale ? 'Luma, bitte erneuern' : on ? 'Luma' : 'LG-Menü';
    $('target').querySelector('b').textContent = !b ? '' : !on ? 'nur mit Luma' : !b.able ? 'erst Luma aktualisieren' : name(b.target);
    $('boothint').textContent = !b ? '' : !b.luma ? 'Zum Umschalten muss die App „LUMA Apps Only“ installiert sein.' :
      stale ? 'Luma wurde aktualisiert. Mit OK auf „Startbildschirm“ wird die neue Fassung eingerichtet.' :
      on ? 'Startet der Fernseher abgesichert (Failsafe) oder kommt Luma nicht hoch, erscheint das LG-Menü.' : 'Gilt nach einem Kaltstart. Aus dem Standby (Quick Start+) kommt der Fernseher ohne Kaltstart zurück.';
  }
  function openBoot(open) {
    items = open ? SUB : MAIN; sel = open ? 0 : MAIN.indexOf('start'); $('boot').className = open ? '' : 'off';
    if (open) { boot = null; readBoot().then(draw).catch(function (e) { $('last').textContent = e.message; }); }
    draw();
  }
  // Runs a change, reads the result back from the TV and reports what is really set.
  function change(text, command, good) {
    busy = true; cover(text);
    luna('exec', { command: command }, 45000).catch(function () { return null; }).then(readBoot).then(function () {
      if (!good()) throw new Error('Das hat nicht geklappt. Bitte noch einmal versuchen.');
      busy = false; cover(''); draw();
    }).catch(function (e) { cover(e.message); setTimeout(function () { busy = false; cover(''); draw(); }, 4000); });
  }
  function switchHome() {
    if (!boot || !boot.luma) return;
    var to = boot.home === 'luma' && boot.fresh ? 'lg' : 'luma';
    change(to === 'luma' ? 'Luma wird als Startbildschirm eingerichtet …' : 'Das LG-Menü wird wiederhergestellt …',
      to === 'luma' ? 'cd /tmp && echo y | sh ' + LUMA + '/home.sh enable && sh ' + LH + '/home.sh startup-home on; sync' : 'sh ' + LH + '/home.sh disable; sync',
      function () { return boot.home === to && (to === 'lg' || boot.fresh); });
  }
  function pick(open) {
    if (open && (!boot || boot.home !== 'luma' || !boot.able)) return;
    picking = open ? Math.max(0, boot.list.map(function (a) { return a.id; }).indexOf(boot.target)) : null;
    $('pick').className = open ? '' : 'off'; if (!open) return;
    var box = $('list'); box.innerHTML = '';
    boot.list.forEach(function (a, i) {
      var d = document.createElement('div'); d.textContent = a.title;
      d.addEventListener('mouseover', function () { if (picking !== i) { picking = i; drawPick(); } });
      d.addEventListener('click', function () { picking = i; choose(); }); box.appendChild(d);
    });
    drawPick();
  }
  function drawPick() {
    var box = $('list'), all = box.children;
    for (var i = 0; i < all.length; i++) all[i].className = (boot.list[i].id === boot.target ? 'now ' : '') + (i === picking ? 'sel' : '');
    var d = all[picking], top = d.offsetTop - box.offsetTop;
    if (top < box.scrollTop) box.scrollTop = top; else if (top + 86 > box.scrollTop + box.clientHeight) box.scrollTop = top + 86 - box.clientHeight;
  }
  function choose() {
    var id = boot.list[picking].id; pick(false);
    if (!/^[A-Za-z0-9._-]*$/.test(id)) return;
    change('Wird gespeichert …', id ? 'echo ' + id + ' > ' + LH + '/start-app && sync' : 'rm -f ' + LH + '/start-app && sync', function () { return boot.target === id; });
  }
  // --- free memory ---
  // Closes what the TV keeps in memory behind this app. Never the home screen, an input,
  // AirPlay or this app itself. Clearing the cache would gain nothing: it counts as free.
  var KEEP = /^(airplay|io\.github\.page437\.(luma|systemtools)|com\.webos\.app\.(home|fullhome|livetv|hdmi\d|externalinput.*|screensaver|softwareupdate))$/;
  var RUNNING = 'm() { echo; echo "@@$1"; }; m run; luna-send -n 1 luna://com.webos.applicationManager/running "{}" </dev/null; m mem; cat /proc/meminfo; ' +
    'm points; luna-send -n 1 luna://com.webos.applicationManager/listLaunchPoints "{}" </dev/null; true';
  function readRunning(before) {
    return luna('exec', { command: before + RUNNING }, 30000).then(function (r) {
      var g = parts(r.stdoutString), run = json(g.run).running, names = {};
      if (!run) throw new Error('Die laufenden Apps lassen sich nicht lesen.');
      (json(g.points).launchPoints || []).forEach(function (a) { names[a.id] = a.title; });
      return {
        free: parseInt((/MemAvailable:\s*(\d+)/.exec(g.mem) || [])[1], 10) || 0,
        apps: run.map(function (a) { return a.id; }).filter(function (id) { return /^[A-Za-z0-9._-]+$/.test(id) && !KEEP.test(id); })
          .map(function (id) { return { id: id, title: names[id] || id }; })
      };
    });
  }
  function freeMemory() {
    busy = true; cover('Hintergrund-Apps werden beendet …');
    var done = function (text) { cover(text); setTimeout(function () { busy = false; cover(''); look().then(draw); }, 6000); };
    readRunning('').then(function (old) {
      if (!old.apps.length) { done('Im Hintergrund läuft keine App, die sich beenden lässt.'); return; }
      var close = old.apps.map(function (a) { return "luna-send -n 1 luna://com.webos.applicationManager/closeByAppId '{\"id\":\"" + a.id + "\"}' </dev/null; "; }).join('');
      return readRunning(close + 'sleep 4; ').then(function (now) {
        var left = now.apps.map(function (a) { return a.id; }), mb = Math.round((now.free - old.free) / 1024);
        var gone = old.apps.filter(function (a) { return left.indexOf(a.id) < 0; }).map(function (a) { return a.title; });
        done((gone.length ? 'Beendet: ' + gone.join(', ') : 'Der Fernseher hat keine App beendet.') + '\n' +
          (mb > 0 ? mb + ' MB frei geworden' : 'Der freie Speicher hat sich kaum verändert') + ', jetzt sind ' + Math.round(now.free / 1024) + ' MB frei.');
      });
    }).catch(function (e) { done(e.message); });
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
    if (id === 'failsafe') { if (ready()) { wanted = !wanted; draw(); } } else if (id === 'reboot') reboot(); else if (id === 'start') { if (ready()) openBoot(true); } else if (id === 'free') { if (ready()) freeMemory(); } else if (id === 'home') switchHome(); else if (id === 'target') pick(true); else if (id === 'back') openBoot(false); else if (id === 'more') { if (ready()) turnPage(true); } else quit();
  }

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    if (page) { if (k === 461 || k === 27 || k === 13) { e.preventDefault(); if (!e.repeat) turnPage(false); } return; }
    if (picking !== null) {
      e.preventDefault(); var step = { 37: -1, 39: 1, 38: -4, 40: 4 }[k], to = picking + step;
      if (k === 461 || k === 27) pick(false); else if (k === 13) { if (!e.repeat) choose(); }
      else if (step) { if (to >= 0 && to < boot.list.length) picking = to; else if (step === 4) picking = boot.list.length - 1; drawPick(); }
      return;
    }
    if (k === 461 || k === 27) { e.preventDefault(); if (busy) return; if (items === SUB) openBoot(false); else quit(); return; }
    if (k === 38 || k === 40) { e.preventDefault(); if (busy) return; sel = (sel + (k === 40 ? 1 : items.length - 1)) % items.length; draw(); }
    // The press that opened the app, or a held key, must not restart the TV.
    else if (k === 13) { e.preventDefault(); if (!e.repeat && Date.now() - bornAt > 1000) press(items[sel]); }
    else if ((k === 37 || k === 39) && items[sel] === 'failsafe') { e.preventDefault(); if (!busy && ready()) { wanted = k === 39; draw(); } }
  });
  $('page').addEventListener('click', function () { turnPage(false); });
  [MAIN, SUB].forEach(function (group) { group.forEach(function (id, i) {
    $(id).addEventListener('mouseover', function () { if (sel !== i) { sel = i; draw(); } });
    $(id).addEventListener('click', function () { if (Date.now() - bornAt > 1000) { sel = i; draw(); press(id); } });
  }); });

  $('foot').textContent = 'Version ' + VERSION + ' · created by page437 with assistance from Claude';
  // Counted from the finished page, so a slow start cannot take the opening press for a choice.
  window.addEventListener('load', function () { bornAt = Date.now(); });
  draw(); look().then(draw);
  // The second look soon, it brings the first CPU figure.
  setTimeout(function () { if (!busy) look().then(draw); }, 2000);
  setInterval(function () { if (!busy && !document.hidden) look().then(draw).then(showPage); }, 5000);
}());
