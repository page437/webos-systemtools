'use strict';
// Shows how the TV was started and restarts it, normally or in failsafe mode.
// Everything that needs root is done by the service of Homebrew Channel.
(function () {
  var VERSION = '1.0.0', HB = 'luna://org.webosbrew.hbchannel.service/';
  // The startup script leaves these traces: it holds the lock while it runs, and only
  // a normal start writes the motd. The failsafe flag alone says nothing about this
  // start, because a failsafe start deletes it after some seconds.
  var PROBE = 'cut -d. -f1 /proc/uptime; [ -e /tmp/webosbrew_startup ] && echo ran; [ -e /tmp/webosbrew_startup.lock ] && echo busy; ' +
    '[ -e /tmp/motd ] && echo normal; ps -ef 2>/dev/null | grep -q "[/]bin/dropbear" && echo ssh; echo "hooks $(ls /var/lib/webosbrew/init.d 2>/dev/null | wc -l)"; ' +
    "ip -4 -o addr show scope global | sed -n 's/.* \\(eth\\|wlan\\)[0-9]* *inet \\([0-9.]*\\).*/ip \\2/p'";
  var $ = function (id) { return document.getElementById(id); };
  var items = ['failsafe', 'reboot', 'close'], sel = 1, wanted = null, state = null, busy = false, bornAt = Date.now();

  function luna(method, params) {
    return new Promise(function (resolve, reject) {
      if (!window.PalmServiceBridge) { reject(new Error('Das geht nur auf dem Fernseher.')); return; }
      var bridge = new window.PalmServiceBridge(), late = setTimeout(function () { reject(new Error('Der Homebrew Channel antwortet nicht.')); }, 8000);
      bridge.onservicecallback = function (msg) {
        clearTimeout(late);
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
      state = {
        root: r[0].root !== false, next: !!r[0].failsafe, sshWanted: !!r[0].sshdEnabled, updates: !!r[0].blockUpdates,
        up: parseInt(out[0], 10) || 0, ssh: has('ssh'), ip: all('ip').join(', '), hooks: parseInt(all('hooks')[0], 10) || 0,
        mode: has('busy') ? 'busy' : has('normal') ? 'normal' : has('ran') ? 'failsafe' : 'unknown'
      };
      // While starting, the flag is only a safety net and not a wish.
      if (wanted === null && state.mode !== 'busy') wanted = state.next;
    }).catch(function (e) { state = { error: e.message }; });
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
      ['Nächster Start', state.mode === 'busy' ? 'noch offen' : state.next ? 'abgesichert' : 'normal'], ['Update-Sperre', !state.updates ? 'aus' : state.mode === 'normal' ? 'aktiv' : 'eingeschaltet, noch nicht aktiv'],
      ['IP-Adresse', state.ip || 'kein Netzwerk'], ['Startprogramme', !state.hooks ? 'keine' : state.mode === 'normal' ? state.hooks + ' gestartet' : state.mode === 'busy' ? 'starten gerade' : state.hooks + ', nicht gestartet']
    ].forEach(function (f) { var li = document.createElement('li'), b = document.createElement('b'); li.textContent = f[0] + ': '; b.textContent = f[1]; li.appendChild(b); facts.appendChild(li); });
    var sw = $('failsafe').querySelector('b'); sw.textContent = wanted ? 'An' : 'Aus'; sw.className = wanted ? 'on' : '';
    $('reboot').textContent = wanted ? 'Jetzt abgesichert neu starten' : 'Jetzt normal neu starten';
    $('hint').textContent = wanted ? 'Abgesichert heißt: Update-Sperre, SSH und Startprogramme bleiben beim nächsten Start aus. Nur zur Fehlersuche.' : '';
    items.forEach(function (id, i) { $(id).className = 'opt' + (i === sel ? ' sel' : ''); });
  }
  function ready() { return !!state && !state.error && state.root; }

  function cover(text) { $('cover').textContent = text; $('cover').className = text ? '' : 'off'; }
  function reboot() {
    if (busy || !ready()) return;
    busy = true; var fail = !!wanted;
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
    if (id === 'failsafe') { if (ready()) { wanted = !wanted; draw(); } } else if (id === 'reboot') reboot(); else quit();
  }

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    if (k === 461 || k === 27) { e.preventDefault(); if (!busy) quit(); return; }
    if (k === 38 || k === 40) { e.preventDefault(); sel = (sel + (k === 40 ? 1 : items.length - 1)) % items.length; draw(); }
    // The press that opened the app, or a held key, must not restart the TV.
    else if (k === 13) { e.preventDefault(); if (!e.repeat && Date.now() - bornAt > 1000) press(items[sel]); }
    else if ((k === 37 || k === 39) && items[sel] === 'failsafe') { e.preventDefault(); if (!busy && ready()) { wanted = k === 39; draw(); } }
  });
  items.forEach(function (id, i) {
    $(id).addEventListener('mouseover', function () { if (sel !== i) { sel = i; draw(); } });
    $(id).addEventListener('click', function () { if (Date.now() - bornAt > 1000) { sel = i; draw(); press(id); } });
  });

  $('foot').textContent = 'Version ' + VERSION + ' · created with claude.ai by page437';
  draw(); look().then(draw);
  setInterval(function () { if (!busy && !document.hidden) look().then(draw); }, 5000);
}());
