/* Empório Café · camada de aplicativo
   Abas, botão Voltar do aparelho, pedido em tela cheia, instalação e funcionamento sem internet.
   É uma camada por cima do site: não muda o cardápio nem o pedido. Ela conversa com o site só pela página
   (cliques, o evento "resize" e a troca de idioma em <html lang>). Sem este arquivo o site continua funcionando. */
(function () {
  'use strict';
  var W = window, D = document, H = D.documentElement;
  if (!H.classList.contains('app')) return;
  var $ = function (s, r) { return (r || D).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || D).querySelectorAll(s)); };
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* modo privado */ } }
  };

  /* ---------- textos (acompanham o botão PT · EN do site) ---------- */
  var TX = {
    pt: {
      tHome: 'Início', tMenu: 'Cardápio', tOrder: 'Pedido', tStore: 'Loja', nav: 'Navegação do aplicativo',
      orderN: 'Pedido, {n} {w}', item: 'item', items: 'itens', close: 'Fechar',
      instH: 'Instale o aplicativo', instP: 'O cardápio abre direto da tela inicial do celular, mesmo sem internet.', instPd: 'O cardápio abre direto do computador, em uma janela própria, mesmo sem internet.', instB: 'Instalar',
      barT: 'Instale o aplicativo', barS: 'Peça mais rápido na próxima vez.', barX: 'Fechar aviso',
      insT: 'Instalar o aplicativo', insOk: 'Entendi', ver: 'Versão {v}',
      iosIntro: 'No iPhone ou iPad, a instalação é feita pelo botão Compartilhar:',
      ios1: 'Toque em <b>Compartilhar</b> {share}. Se o botão não aparecer, toque antes em <b>•••</b> (o menu do navegador).',
      ios2: 'Role a lista e toque em <b>Adicionar à Tela de Início</b> {plus}.',
      ios3: 'Toque em <b>Adicionar</b>. O ícone do Empório Café aparece na tela inicial.',
      andIntro: 'No Android, a instalação é feita pelo menu do navegador:',
      and1: 'Toque no menu {dots} do navegador.',
      and2: 'Toque em <b>Instalar aplicativo</b> ou <b>Adicionar à tela inicial</b>.',
      and3: 'Confirme em <b>Instalar</b>. O ícone do Empório Café aparece na tela inicial.',
      deskIntro: 'No computador, a instalação é feita pela barra de endereço:',
      desk1: 'Clique no ícone de instalar {inst}, no fim da barra de endereço.',
      desk2: 'Confirme em <b>Instalar</b>. O Empório Café abre em uma janela própria.',
      macIntro: 'No Safari do Mac, a instalação é feita pelo menu Arquivo:',
      mac1: 'No menu <b>Arquivo</b>, clique em <b>Adicionar ao Dock</b>.',
      mac2: 'Confirme em <b>Adicionar</b>. O Empório Café abre em uma janela própria.',
      inapp: 'Esta página foi aberta dentro de outro aplicativo (Instagram, Facebook ou WhatsApp). Para instalar, toque no menu {dots} e escolha <b>Abrir no navegador</b>. Depois, toque em Instalar de novo.',
      installed: 'Aplicativo instalado', offline: 'Sem internet. O cardápio continua disponível.', online: 'Conexão restabelecida.'
    },
    en: {
      tHome: 'Home', tMenu: 'Menu', tOrder: 'Order', tStore: 'Store', nav: 'App navigation',
      orderN: 'Order, {n} {w}', item: 'item', items: 'items', close: 'Close',
      instH: 'Install the app', instP: 'The menu opens straight from your home screen, even offline.', instPd: 'The menu opens straight from your computer, in its own window, even offline.', instB: 'Install',
      barT: 'Install the app', barS: 'Order faster next time.', barX: 'Dismiss',
      insT: 'Install the app', insOk: 'Got it', ver: 'Version {v}',
      iosIntro: 'On iPhone or iPad, you install it with the Share button:',
      ios1: 'Tap <b>Share</b> {share}. If you do not see it, tap <b>•••</b> (the browser menu) first.',
      ios2: 'Scroll the list and tap <b>Add to Home Screen</b> {plus}.',
      ios3: 'Tap <b>Add</b>. The Empório Café icon appears on your home screen.',
      andIntro: 'On Android, you install it from the browser menu:',
      and1: 'Tap the browser menu {dots}.',
      and2: 'Tap <b>Install app</b> or <b>Add to Home screen</b>.',
      and3: 'Confirm with <b>Install</b>. The Empório Café icon appears on your home screen.',
      deskIntro: 'On a computer, you install it from the address bar:',
      desk1: 'Click the install icon {inst} at the end of the address bar.',
      desk2: 'Confirm with <b>Install</b>. Empório Café opens in its own window.',
      macIntro: 'In Safari on a Mac, you install it from the File menu:',
      mac1: 'In the <b>File</b> menu, click <b>Add to Dock</b>.',
      mac2: 'Confirm with <b>Add</b>. Empório Café opens in its own window.',
      inapp: 'This page was opened inside another app (Instagram, Facebook or WhatsApp). To install, tap the menu {dots} and choose <b>Open in browser</b>. Then tap Install again.',
      installed: 'App installed', offline: 'No internet. The menu is still available.', online: 'Back online.'
    }
  };
  var ICO = {
    share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3"/><path d="M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>',
    dots: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5.5v.01M12 12v.01M12 18.5v.01" stroke-width="2.6"/></svg>',
    inst: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 7v6"/><path d="M9.5 10.5L12 13l2.5-2.5"/><path d="M8 20h8"/></svg>'
  };
  var lang = function () { return /^en/i.test(H.lang || '') ? 'en' : 'pt'; };
  var tx = function (k, v) {
    var s = TX[lang()][k]; if (s == null) s = TX.pt[k]; if (s == null) return k;
    if (v) for (var a in v) s = s.split('{' + a + '}').join(v[a]);
    return s;
  };
  var rich = function (k) { return tx(k, ICO); };

  /* ---------- onde o app está rodando ---------- */
  var ua = navigator.userAgent || '';
  var NATIVE = !!(W.Capacitor && W.Capacitor.isNativePlatform && W.Capacitor.isNativePlatform());
  var isStandalone = function () {
    return NATIVE || (W.matchMedia && W.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  };
  var IOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var ANDROID = /Android/i.test(ua);
  /* aberto dentro de outro aplicativo: lá não existe "adicionar à tela inicial". No iPhone, navegador de verdade
     (Safari, Chrome, Firefox, Edge) sempre se identifica com "Safari/"; as telas embutidas dos aplicativos, não */
  var INAPP = /(Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|MicroMessenger|Snapchat|TikTok|musical_ly|Pinterest|Barcelona|LinkedInApp|Twitter)/i.test(ua) ||
    (IOS && !/Safari\//.test(ua)) || (ANDROID && /; wv\)/.test(ua) && !NATIVE);
  var MACSAFARI = !IOS && /Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua);
  var FFDESK = !IOS && !ANDROID && /Firefox\//.test(ua);          /* no computador, o Firefox não instala aplicativos */
  if (NATIVE) H.classList.add('native');
  var markStandalone = function () { H.classList.toggle('standalone', isStandalone()); };
  markStandalone();
  try { W.matchMedia('(display-mode: standalone)').addEventListener('change', markStandalone); } catch (e) { /* navegador antigo */ }

  var phoneMq = W.matchMedia ? W.matchMedia('(max-width: 999px)') : { matches: true };
  var phone = function () { return phoneMq.matches; };
  var rmq = W.matchMedia ? W.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  /* ---------- aviso curto (usa o mesmo balão do site) ---------- */
  var toastT = 0;
  function toast(s) {
    var e = $('#toast'), l = $('#live'); if (!e) return;
    e.textContent = s; e.classList.add('on'); clearTimeout(toastT);
    toastT = setTimeout(function () { e.classList.remove('on'); }, 2600);
    if (l) l.textContent = s;
  }

  /* ====================================================================
     Cor da barra de status: no início quem manda é o palco do site;
     nas outras abas e com o pedido aberto, o app assume com uma segunda meta.
     ==================================================================== */
  var siteTheme = $('meta[name="theme-color"]'), appTheme = null;
  if (siteTheme) {
    appTheme = D.createElement('meta'); appTheme.name = 'theme-color'; appTheme.content = '#ffffff'; appTheme.media = 'not all';
    siteTheme.parentNode.insertBefore(appTheme, siteTheme.nextSibling);
  }
  function theme(color) {
    if (!siteTheme || !appTheme) return;
    if (color) { appTheme.content = color; appTheme.removeAttribute('media'); siteTheme.media = 'not all'; }
    else { siteTheme.removeAttribute('media'); appTheme.media = 'not all'; }
  }
  var TAB_THEME = { home: null, menu: '#ffffff', store: '#16100b' };
  /* o início fora da tela: fora do leitor de tela e do Tab (o palco do site marca alguns filhos como visíveis);
     com o pedido em tela cheia por cima, o início também sai, para o palco parar de desenhar por trás */
  var parked = false, settleN = 0, fullY = 0;
  function park() {
    var mz = $('#mz'); if (!mz) return;
    var d = topDialog(), full = phone() && tab === 'home' && !!d && d.id === 'dOrder' && W.innerWidth < 700;
    var was = H.classList.contains('eca-full'), off = phone() && (tab !== 'home' || full);
    if (full && !was) fullY = W.scrollY || 0;            /* sem o início a página encolhe: a posição volta ao fechar */
    H.classList.toggle('eca-full', full);
    try { mz.inert = off; } catch (e) { /* navegador antigo */ }
    if (was && !full && tab === 'home') jump(fullY);
    if (parked && !off) settle();
    parked = off;
    if (was !== full) { W.dispatchEvent(new Event('resize')); W.dispatchEvent(new Event('scroll')); }
  }
  /* ao voltar ao início, o palco ainda está na posição de quando saiu e voltaria a animação de trás para frente:
     ele fica escondido até chegar à posição certa (no máximo meio segundo) */
  function settle() {
    var ms = W.__moState, stage = $('#topo'), pin = $('#mz .mo-pin');
    if (typeof ms !== 'function' || !stage || !pin || !W.requestAnimationFrame) return;
    try { if (ms().st) return; } catch (e) { return; }
    var n = ++settleN, t0 = Date.now();
    H.classList.add('eca-settle');
    (function f() {
      if (n !== settleN) return;
      var tgt = 0, p = 0;
      try {
        var top0 = stage.getBoundingClientRect().top + W.scrollY, span = Math.max(1, stage.offsetHeight - (pin.offsetHeight || W.innerHeight));
        tgt = Math.min(1, Math.max(0, (W.scrollY - top0) / span)); p = +ms().p || 0;
      } catch (e) { p = tgt; }
      if (Math.abs(p - tgt) < 0.01 || Date.now() - t0 > 500 || tab !== 'home') H.classList.remove('eca-settle');
      else W.requestAnimationFrame(f);
    })();
  }
  function syncTheme() {
    park();
    var d = topDialog();
    if (d && d.id === 'dOrder' && W.innerWidth < 700) theme('#ffffff');   /* pedido em tela cheia */
    else if (d && phone()) theme('#16100b');                              /* folha sobre a página escurecida */
    else theme(phone() ? TAB_THEME[tab] : null);
    bars();
  }

  /* ---------- app Android: o sistema não lê a meta de cor; o app diz se os ícones das barras ficam claros ou escuros ---------- */
  var SB = NATIVE && W.Capacitor.Plugins ? W.Capacitor.Plugins.SystemBars : null, barsKey = '', probe = null;
  function isDark(c) {
    var m = /^#([0-9a-f]{6})$/i.exec(String(c || '').trim()); if (!m) return false;
    var n = parseInt(m[1], 16);
    return 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255) < 128;
  }
  /* a tela vai de ponta a ponta (por baixo das barras do sistema)? só então a cor de trás é a da página */
  function edgeToEdge() {
    if (!probe) { probe = D.createElement('i'); probe.className = 'eca-probe'; probe.setAttribute('aria-hidden', 'true'); (D.body || H).appendChild(probe); }
    var c = getComputedStyle(probe);
    return (parseFloat(c.paddingTop) || 0) + (parseFloat(c.paddingBottom) || 0) > 0;
  }
  function bars() {
    if (!SB || !SB.setStyle || !D.body) return;
    var top = 'LIGHT', bottom = 'LIGHT';                         /* LIGHT = ícones escuros, para fundo claro */
    if (edgeToEdge()) {
      var d = topDialog(), full = d && d.id === 'dOrder' && W.innerWidth < 700;
      var m = siteTheme && siteTheme.media === 'not all' ? appTheme : siteTheme;
      top = full ? 'LIGHT' : d ? 'DARK' : isDark(m && m.content) ? 'DARK' : 'LIGHT';
      bottom = d ? 'LIGHT' : phone() ? 'DARK' : 'LIGHT';         /* a barra de abas é escura */
    }
    if (top + bottom === barsKey) return; barsKey = top + bottom;
    try { SB.setStyle({ style: top, bar: 'StatusBar' }); SB.setStyle({ style: bottom, bar: 'NavigationBar' }); } catch (e) { /* aparelho sem esse recurso */ }
  }

  /* ====================================================================
     Abas: Início · Cardápio · Pedido · Loja
     ==================================================================== */
  var TABS = ['home', 'menu', 'store'];
  var tab = 'home', pos = { home: 0, menu: 0, store: 0 };
  var ANCHOR = { topo: 'home', mz: 'home', mdS: 'home', mkS: 'home', cardapio: 'menu', cats: 'menu', como: 'store', visite: 'store', duvidas: 'store', instalar: 'store' };
  var tabOfId = function (id) {
    if (!id) return null;
    if (ANCHOR[id]) return ANCHOR[id];
    if (/^cat\d+$/.test(id)) return 'menu';
    var el = D.getElementById(id); if (!el) return null;
    if (el.closest('#mz')) return 'home';
    if (el.closest('.shell,.bar')) return 'menu';
    if (el.closest('main,footer')) return 'store';
    return null;
  };
  function jump(y) {
    try { W.scrollTo({ left: 0, top: y, behavior: 'instant' }); }
    catch (e) { var o = H.style.scrollBehavior; H.style.scrollBehavior = 'auto'; W.scrollTo(0, y); H.style.scrollBehavior = o; }
  }
  /* leva até um ponto da tela: direto ao trocar de aba, deslizando quando já está nela */
  function reveal(el, smooth) {
    try { el.scrollIntoView({ block: 'start', behavior: smooth && !rmq.matches ? 'smooth' : 'instant' }); }
    catch (e) { var o = H.style.scrollBehavior; H.style.scrollBehavior = 'auto'; el.scrollIntoView(true); H.style.scrollBehavior = o; }
  }
  function paintTabs() {
    $$('.tab[data-tab]').forEach(function (b) {
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  /* mostra a tela da aba; "y" é a rolagem a restaurar (número) ou um elemento para onde ir */
  function show(name, y) {
    if (TABS.indexOf(name) < 0) name = 'home';
    var same = name === tab && H.dataset.tab === name;
    if (!same) {
      pos[tab] = W.scrollY || 0;
      var a = D.activeElement;
      tab = name; H.dataset.tab = name; paintTabs();
      /* o foco não pode ficar em um elemento de uma tela que saiu */
      if (a && a !== D.body && !a.closest('.tabs') && a.offsetParent === null && a.blur) a.blur();
    }
    if (phone()) {
      var top = typeof y === 'number' ? y : same ? null : pos[name];
      if (top != null) jump(top);
      /* o site mede a barra fixa e o palco no "resize": é assim que cada tela se acerta ao aparecer */
      W.dispatchEvent(new Event('resize'));
      if (y && typeof y === 'object' && y.scrollIntoView) reveal(y, same);
      W.dispatchEvent(new Event('scroll'));
    }
    syncTheme();
  }

  /* ---------- histórico: o botão Voltar do aparelho fecha folhas, volta etapas e volta para o início ---------- */
  var hist = { ok: true, pendingBack: 0, queue: [], then: null };
  var st = function () { var s = null; try { s = history.state; } catch (e) { /* sem acesso */ } return s && s.eca ? s : null; };
  function hPush(o) { try { o.eca = 1; history.pushState(o, ''); } catch (e) { hist.ok = false; } }
  function hReplace(o) { try { o.eca = 1; history.replaceState(o, ''); } catch (e) { hist.ok = false; } }
  function hBack(n) { if (!hist.ok) return; hist.pendingBack++; try { history.go(-(n || 1)); } catch (e) { hist.pendingBack--; } }
  /* faz algo só depois que um "voltar" pedido pelo app terminar */
  function afterBack(fn) { if (hist.pendingBack > 0) hist.queue.push(fn); else fn(); }
  /* o que ficou esperando roda um de cada vez: se um deles pedir outro "voltar", o resto espera de novo */
  function flush() { while (hist.queue.length && hist.pendingBack === 0) hist.queue.shift()(); }

  /* a rolagem é do app (cada aba guarda a sua): no celular o navegador não mexe nela ao voltar no histórico.
     Como ele também deixa de devolver a posição depois de recarregar, o app guarda e devolve */
  var POS = 'eca-pos';
  function ownScroll() { try { history.scrollRestoration = phone() ? 'manual' : 'auto'; } catch (e) { /* navegador antigo */ } }
  function savePos() {
    if (!phone()) return;
    pos[tab] = W.scrollY || 0;
    try { sessionStorage.setItem(POS, JSON.stringify({ tab: tab, pos: pos })); } catch (e) { /* modo privado */ }
  }
  W.addEventListener('pagehide', savePos);
  D.addEventListener('visibilitychange', function () { if (D.hidden) savePos(); });

  function go(name, y) {
    if (TABS.indexOf(name) < 0) return;
    if (!phone()) { show(name, y); return; }
    afterBack(function () {
      if (name === tab) { show(name, y == null ? 0 : y); return; }
      var s = st() || { tab: tab, d: 0 }, base = s.base || s.tab;
      if (!hist.ok) { show(name, y); return; }
      if ((s.d || 0) === 0) { hPush({ tab: name, d: 1, base: s.tab }); show(name, y); }
      else if (name === base && !s.dlg) { hist.then = function () { show(name, y); }; hBack(); }
      else { hReplace({ tab: name, d: s.d, base: base }); show(name, y); }
    });
  }

  /* ---------- folhas (item, pedido, créditos, instalar) entram no histórico ---------- */
  var dialogs = [], opened = [], closingByPop = false;
  /* a folha de cima é a que abriu por último */
  function topDialog() {
    var i;
    for (i = opened.length - 1; i >= 0; i--) if (opened[i].open) return opened[i];
    for (i = dialogs.length - 1; i >= 0; i--) if (dialogs[i].open) return dialogs[i];
    return null;
  }
  function onOpen(d) {
    opened = opened.filter(function (x) { return x !== d && x.open; }); opened.push(d);
    syncTheme();
    if (!hist.ok) return;
    afterBack(function () {
      if (!d.open) return;
      var s = st() || { tab: tab, d: 0 };
      if (s.dlg === d.id) return;
      hPush({ tab: tab, d: (s.d || 0) + 1, base: s.base || s.tab, dlg: d.id, under: s.dlg || '' });
    });
  }
  function onClose(d) {
    opened = opened.filter(function (x) { return x !== d && x.open; });
    syncTheme();
    if (closingByPop || !hist.ok) return;
    var s = st();
    if (s && s.dlg === d.id) hBack((s.step || 0) + 1);       /* saem a entrada da folha e as das etapas */
  }
  function wire(d) {
    if (!d || d.__eca) return; d.__eca = 1; dialogs.push(d);
    var sm = d.showModal;
    d.showModal = function () { var was = d.open; var r = sm.apply(d, arguments); if (!was) onOpen(d); return r; };
    d.addEventListener('close', function () { onClose(d); });
  }
  /* etapa do pedido na tela: 0 pedido, 1 dados, 2 conferência, 3 enviado (lida do indicador de etapas do site) */
  function orderStep() {
    var d = $('#dOrder'); if (!d || !d.open) return -1;
    var li = $$('#oSteps li', d);
    for (var i = 0; i < li.length; i++) if (li[i].classList.contains('on')) return i;
    return li.length ? 3 : 0;
  }
  /* cada etapa que a pessoa avança (com um toque) ganha a sua entrada no histórico. Assim o Voltar do aparelho
     volta uma etapa por vez sem o app criar entradas na hora do Voltar: o Chrome trata isso como armadilha e,
     no Voltar seguinte, pula o app inteiro */
  function orderSync() {
    if (!hist.ok) return;
    afterBack(function () {
      var s = st(), now = orderStep();
      if (!s || s.dlg !== 'dOrder' || now < 0) return;
      var cur = s.step || 0;
      if (now === 3) now = 0;                                  /* pedido enviado: o Voltar só fecha a folha */
      if (now > cur) for (var i = cur + 1; i <= now; i++) hPush({ tab: s.tab, d: s.d + i - cur, base: s.base, dlg: 'dOrder', under: '', step: i });
      else if (now < cur) hBack(cur - now);
    });
  }
  /* no pedido, "voltar" volta uma etapa (o mesmo que tocar em Voltar na tela) */
  function orderStepBack() {
    var d = $('#dOrder'); if (!d || !d.open) return false;
    var b = $('#oFoot [data-act="toCart"], #oFoot .bk[data-act="toCk"]', d);
    if (!b) return false;
    b.click(); return true;
  }
  /* app Android: o botão Voltar do aparelho chega por aqui */
  if (NATIVE) {
    var AP = W.Capacitor.Plugins ? W.Capacitor.Plugins.App : null;
    if (AP && AP.addListener) AP.addListener('backButton', function (e) {
      var d = topDialog(), s = st();
      /* folha aberta sem etapa no histórico: volta uma etapa do pedido ou fecha */
      if (d && (!s || s.dlg !== d.id)) { if (!(d.id === 'dOrder' && orderStep() < 3 && orderStepBack())) d.close(); return; }
      if ((e && e.canGoBack) || (s && s.d > 0)) { history.back(); return; }
      /* no início não há para onde voltar: o app vai para o fundo, com o pedido guardado */
      try { if (AP.minimizeApp) AP.minimizeApp(); else if (AP.exitApp) AP.exitApp(); } catch (x) { /* fica aberto */ }
    });
  }
  W.addEventListener('popstate', function () {
    var mine = hist.pendingBack > 0;
    if (mine) hist.pendingBack--;
    var s = st(), d = topDialog();
    if (d && (!s || s.dlg !== d.id)) { closingByPop = true; try { d.close(); } finally { closingByPop = false; } }
    else if (d && d.id === 'dOrder') {
      /* a tela acompanha a etapa desta entrada (o mesmo que tocar em Voltar na folha); nada entra no histórico aqui */
      var want = s.step || 0, now = orderStep(), n = 3;
      if (now === 3) now = 0;
      if (now < want) hBack(want - now);                       /* "avançar" do navegador: a tela não pula etapas sozinha */
      else while (n-- && orderStep() < 3 && orderStep() > want && orderStepBack()) { /* uma etapa por vez */ }
    }
    if (s && s.tab && s.tab !== tab && !topDialog()) show(s.tab);
    if (hist.then) { var f = hist.then; hist.then = null; f(); }
    flush();
    syncTheme();
  });
  /* um endereço com #atalho chegou com o app já aberto (atalho do ícone, link do WhatsApp): a entrada que o
     navegador criou sai do histórico e quem troca de tela é o app */
  W.addEventListener('hashchange', function () {
    if (!phone() || !location.hash || !hist.ok) return;
    var id = ''; try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { /* endereço com % solto */ }
    var t = tabOfId(id);
    if (!t && id !== 'pedido') return;
    var el = D.getElementById(id), top0 = id === 'topo' || id === 'cardapio' || id === 'como';
    hBack();
    afterBack(function () {
      var d = topDialog();
      if (id === 'pedido') { var o = $('.tab[data-tab="order"]'); if (!d && o) o.click(); return; }
      if (d) d.close();
      afterBack(function () { go(t, top0 || !el ? 0 : el); });
    });
  });

  /* ---------- cliques: abas, âncoras do site e atalhos de dentro do pedido ---------- */
  D.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var tb = t.closest('.tab[data-tab]');
    if (tb) { if (tb.dataset.tab !== 'order') go(tb.dataset.tab); return; }
    if (!phone()) return;
    var g = t.closest('[data-go]');
    if (g) { if (tab !== 'menu') go('menu', D.getElementById(g.dataset.go) || pos.menu); return; }   /* já abre na categoria; o site confirma a posição logo depois */
    var a = t.closest('a[href^="#"]');
    if (a) {
      var id = ''; try { id = decodeURIComponent(a.getAttribute('href').slice(1)); } catch (x) { /* endereço com % solto */ }
      var tg = tabOfId(id);
      if (tg) {
        e.preventDefault();
        var el = D.getElementById(id), first = id === 'topo' || id === 'cardapio' || id === 'como';
        go(tg, first || !el ? 0 : el);
        /* "Pular para o cardápio": o foco vai junto, senão fica no link por cima da busca */
        if (a.classList.contains('skip') && el) afterBack(function () {
          if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
          try { el.focus({ preventScroll: true }); } catch (x) { el.focus(); }
        });
      }
      return;
    }
    /* "Ver cardápio", "Adicionar mais itens" e "Fazer novo pedido" fecham a folha e levam ao cardápio */
    var c = t.closest('#dOrder [data-act="close"]');
    if (c && !c.classList.contains('x')) {
      /* espera a folha fechar de verdade (e o "voltar" dela terminar); quem já está no cardápio fica onde estava */
      var od = $('#dOrder'), done = false;
      var fin = function () {
        if (done) return; done = true; od.removeEventListener('close', fin);
        afterBack(function () { if (tab !== 'menu') go('menu'); });
      };
      od.addEventListener('close', fin);
      setTimeout(function () { if (!done && od.open) { done = true; od.removeEventListener('close', fin); } else if (!done) fin(); }, 400);
    }
  }, true);

  /* ---------- contador de itens na aba Pedido (lê a barra "Ver pedido" do site) ---------- */
  function badge() {
    var fab = $('#fab'), c = $('#fabC'), n = $('#tabN'), b = $('.tab[data-tab="order"]'); if (!n || !b) return;
    var q = fab && !fab.hidden && c ? parseInt(c.textContent, 10) || 0 : 0, was = parseInt(n.textContent, 10) || 0;
    n.textContent = q > 99 ? '99+' : String(q); n.hidden = q < 1;
    if (q > 0) b.setAttribute('aria-label', tx('orderN', { n: q, w: tx(q === 1 ? 'item' : 'items') })); else b.removeAttribute('aria-label');
    if (q > was && !rmq.matches) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
  }

  /* ---------- idioma ---------- */
  function texts() {
    $$('[data-at]').forEach(function (e) { var k = e.dataset.at; if (k === 'instP' && !phone()) k = 'instPd'; e.textContent = tx(k, k === 'ver' ? { v: e.dataset.v || '' } : null); });
    $$('[data-ata]').forEach(function (e) { e.dataset.ata.split(',').forEach(function (p) { var a = p.split(':'); e.setAttribute(a[0], tx(a[1])); }); });
    badge();
    if ($('#dInst[open]')) fillInstall();
  }

  /* ====================================================================
     Instalação
     ==================================================================== */
  var deferred = null, SNOOZE = 'eca-inst', DAY = 864e5;
  /* só se oferece o que dá para instalar: a prévia em arquivo único não tem manifest */
  var canOffer = function () { return !isStandalone() && !FFDESK && !!$('link[rel="manifest"]'); };
  function fillInstall() {
    var b = $('#inB'); if (!b) return;
    var kind = INAPP ? 'inapp' : IOS ? 'ios' : ANDROID ? 'and' : MACSAFARI ? 'mac' : 'desk';
    if (kind === 'inapp') { b.innerHTML = '<p class="note">' + rich('inapp') + '</p>'; return; }
    var n = kind === 'desk' || kind === 'mac' ? 2 : 3, h = '<p>' + tx(kind + 'Intro') + '</p><ol class="ins">';
    for (var i = 1; i <= n; i++) h += '<li><span>' + rich(kind + i) + '</span></li>';
    b.innerHTML = h + '</ol>';
  }
  function install() {
    if (deferred) {
      var p = deferred; deferred = null;
      try {
        var r = p.prompt();
        if (r && r.catch) r.catch(function () { openInstall(); });
        bar(false);                                             /* a pergunta do navegador já está na tela */
        if (p.userChoice) p.userChoice.then(function (c) {
          if (c && c.outcome === 'dismissed') snooze(14);
          else { var card = $('#instc'); if (card) card.hidden = true; }   /* aceitou: o aparelho está instalando */
        }, function () { });
      } catch (e) { openInstall(); }
      return;
    }
    openInstall();
  }
  function openInstall() { var d = $('#dInst'); if (!d) return; fillInstall(); if (!d.open) d.showModal(); }
  function snooze(days) { store.set(SNOOZE, Date.now() + days * DAY); bar(false); }
  function bar(on) {
    var e = $('#ibar'); if (!e) return;
    if (!on && e.contains(D.activeElement)) { var h = $('.tab[data-tab=home]'); if (h) h.focus(); }
    e.hidden = !on;
    /* com letra maior o aviso cresce: o espaço guardado para ele acompanha a altura de verdade */
    if (on && !e.__ro && W.ResizeObserver) {
      e.__ro = new ResizeObserver(function () { if (e.offsetHeight) H.style.setProperty('--ibh', e.offsetHeight + 'px'); });
      e.__ro.observe(e);
    } H.classList.toggle('has-ibar', !!on);
  }
  function offer() {
    var card = $('#instc'); if (card) card.hidden = !canOffer();
    if (!canOffer()) { bar(false); return; }
    var until = +store.get(SNOOZE) || 0;
    /* o aviso aparece quando o navegador confirma que dá para instalar (Android/computador) ou no iPhone; nunca dentro de outro app */
    bar(Date.now() > until && (!!deferred || (IOS && !INAPP)));
  }
  W.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; offer(); });
  W.addEventListener('appinstalled', function () { deferred = null; store.set(SNOOZE, Date.now() + 3650 * DAY); bar(false); var c = $('#instc'); if (c) c.hidden = true; toast(tx('installed')); });
  D.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-app]'); if (!b) return;
    var a = b.dataset.app;
    if (a === 'install') install();
    else if (a === 'bar-close') snooze(30);
    else if (a === 'inst-close') { var d = $('#dInst'); if (d && d.open) d.close(); }
  });

  /* ====================================================================
     Sem internet: o service worker guarda o app inteiro no aparelho
     ==================================================================== */
  var swUrl = H.dataset.sw, fresh = false, hiddenAt = 0;
  function busy() { return !!topDialog(); }
  function refreshIfStale() { if (fresh && !busy()) { fresh = false; location.reload(); } }
  if (swUrl && !NATIVE && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    var hadCtl = !!navigator.serviceWorker.controller, touched = false;
    /* a pessoa já mexeu na tela desde que o app apareceu? (aí não se recarrega na frente dela) */
    ['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach(function (t) {
      W.addEventListener(t, function () { touched = true; }, { capture: true, passive: true });
    });
    /* pergunta à versão nova qual página ela guarda: se é a que já está na tela, não há o que recarregar */
    var samePage = function (done) {
      var c = navigator.serviceWorker.controller, timer = 0, over = false;
      var end = function (same) { if (over) return; over = true; clearTimeout(timer); navigator.serviceWorker.removeEventListener('message', on); done(same); };
      var on = function (e) { if (e.data && e.data.version) end(!!e.data.page && e.data.page === H.dataset.page); };
      if (!c) { done(false); return; }
      navigator.serviceWorker.addEventListener('message', on);
      timer = setTimeout(function () { end(false); }, 1500);
      try { c.postMessage('version'); } catch (e) { end(false); }
    };
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadCtl) { hadCtl = true; return; }           /* primeira instalação: nada a atualizar */
      samePage(function (same) {
        if (same) return;
        /* versão nova no aparelho: recarrega já se ninguém está olhando ou se a pessoa ainda não mexeu em nada
           (voltou ao app e o cardápio mudou); senão, na próxima vez que o app voltar para a frente */
        fresh = true; if (D.hidden || !touched) refreshIfStale();
      });
    });
    /* versão nova baixada e esperando: pede para ela entrar com a página já carregada (nunca no meio de um
       carregamento). Se a troca não acontecer na hora (o navegador estava ocupado), pede de novo */
    var asks = 0, askT = 0;
    var enter = function (r) {
      clearTimeout(askT);
      askT = setTimeout(function () {
        var w = r.waiting;
        if (!w || !navigator.serviceWorker.controller) return;
        if (D.readyState !== 'complete') { enter(r); return; }
        try { w.postMessage('skip'); } catch (e) { return; }
        if (++asks < 8) enter(r);
      }, asks ? 2500 : 700);
    };
    var watch = function (r, w) {
      if (w) w.addEventListener('statechange', function () { if (w.state === 'installed') { asks = 0; enter(r); } });
    };
    var reg = function () {
      navigator.serviceWorker.register(swUrl, { updateViaCache: 'none' }).then(function (r) {
        watch(r, r.installing);
        r.addEventListener('updatefound', function () { watch(r, r.installing); });
        if (r.waiting) enter(r);
        D.addEventListener('visibilitychange', function () {
          if (D.hidden) { hiddenAt = Date.now(); return; }
          touched = false;
          if (r.waiting) { asks = 0; enter(r); }
          if (Date.now() - hiddenAt > 10 * 60 * 1000) { try { r.update().catch(function () { /* sem rede */ }); } catch (e) { /* sem rede */ } }
          refreshIfStale();
        });
      }).catch(function () { /* sem service worker o app segue pela rede */ });
    };
    if (D.readyState === 'complete') reg(); else W.addEventListener('load', reg);
  }
  W.addEventListener('offline', function () { toast(tx('offline')); });
  W.addEventListener('online', function () { toast(tx('online')); });

  /* ====================================================================
     Início
     ==================================================================== */
  function boot() {
    $$('dialog').forEach(wire);
    paintTabs();
    var fab = $('#fab');
    if (fab && 'MutationObserver' in W) new MutationObserver(badge).observe(fab, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true, characterData: true });
    try { new MutationObserver(texts).observe(H, { attributes: true, attributeFilter: ['lang'] }); } catch (e) { /* sem observador */ }
    texts();

    /* abre na aba pedida pelo endereço (#cardapio, #visite, #pedido) ou guardada no histórico */
    var s = st(), id = '';
    try { id = decodeURIComponent((location.hash || '').slice(1)); } catch (e) { /* endereço com % solto */ }
    var first = (s && s.tab) || tabOfId(id) || 'home', isNew = !s;
    if (!s) hReplace({ tab: first, d: 0, base: first });
    else if (s.dlg) hBack((s.step || 0) + 1);                  /* recarregou com uma folha aberta: as entradas dela saem do histórico */
    H.dataset.tab = first; tab = first; paintTabs();
    ownScroll();
    if (phone()) {
      W.dispatchEvent(new Event('resize'));
      if (isNew) { if (first !== 'home') jump(0); }
      else {
        /* página recarregada: volta para onde a pessoa estava */
        var sv = null; try { sv = JSON.parse(sessionStorage.getItem(POS) || 'null'); } catch (e) { /* sem acesso */ }
        if (sv && sv.pos) TABS.forEach(function (t) { if (typeof sv.pos[t] === 'number') pos[t] = sv.pos[t]; });
        if (sv && sv.tab === first && pos[first] > 0) {
          var moved = false, back = function () { if (!moved) { jump(pos[first]); W.dispatchEvent(new Event('scroll')); } };
          ['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach(function (t) { W.addEventListener(t, function () { moved = true; }, { capture: true, passive: true, once: true }); });
          back(); if (D.readyState !== 'complete') W.addEventListener('load', back);
        }
      }
      /* o #atalho do endereço (#cardapio, #pedido…) vale uma vez e sai: se ficasse, o navegador rolaria de novo até
         ele por conta própria e o #pedido reabriria a cada recarga */
      if (location.hash) {
        try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* sem acesso */ }
        var hel = id && D.getElementById(id), top0 = id === 'topo' || id === 'cardapio' || id === 'como';
        if (isNew && hel && !top0 && tabOfId(id)) { var rv = function () { reveal(hel, false); }; if (D.readyState === 'complete') rv(); else W.addEventListener('load', rv); }
      }
    }
    if (id === 'pedido' && isNew) { var o = $('.tab[data-tab="order"]'); if (o) setTimeout(function () { o.click(); }, 0); }
    try { new MutationObserver(orderSync).observe($('#oSteps'), { childList: true }); } catch (e) { /* sem observador */ }
    syncTheme();
    try { phoneMq.addEventListener('change', function () { ownScroll(); W.dispatchEvent(new Event('resize')); syncTheme(); texts(); }); } catch (e) { /* navegador antigo */ }
    if (SB) {
      /* no início a cor muda com a rolagem do palco: os ícones da barra de status acompanham */
      try { new MutationObserver(bars).observe(siteTheme, { attributes: true, attributeFilter: ['content'] }); } catch (e) { /* sem observador */ }
      W.addEventListener('resize', bars);
    }
    offer();
    H.classList.add('eca-on');
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();

  /* para os testes */
  W.__eca = function () { return { tab: tab, pos: pos, depth: (st() || {}).d || 0, state: st(), standalone: isStandalone(), native: NATIVE, canInstall: !!deferred, pendingBack: hist.pendingBack, dialog: (topDialog() || {}).id || '' }; };
  W.__ecaGo = go;
})();
