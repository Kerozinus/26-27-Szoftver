/*
 * Kincskereső robot – a felület logikája.
 * Fő részek: API-hívások, nézetváltás, bejelentkezés, játék (szerkesztő +
 * futtatás), térképszerkesztő, ranglista.
 */
(function () {
  'use strict';

  // minescript apija
  const MS = window.MineScript;

  //megkeressuk a sel elemeket es tombkent adjuk vissza
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // Közös alkalmazásállapot: az éppen bejelentkezett felhasználó és a szerverről betöltött térképek.
  const state = {
    user: null,
    maps: [],
  };

  // ===========================================================================
  // Általános segédfüggvények
  // ===========================================================================

  // hibatarolo
  class ApiError extends Error {
    constructor(message, status, data) {
      super(message);
      this.status = status;
      this.data = data;
    }
  }

  async function api(path, body) {

    // 
    const opts = { headers: { 'X-Requested-With': 'robotszimulator' }, credentials: 'same-origin' };
  // Csak akkor készül POST és JSON-törzs, ha a hívó body értéket adott át.
    if (body !== undefined) {
      opts.method = 'POST';
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let res;
  // A hálózati hibát felhasználóbarát, saját ApiError hibává alakítjuk.
    try {
  // A válasz megérkezéséig felfüggeszti ezt a függvényt.
  // A fetch hálózati hiba esetén ugrik a catch ágba.
  // Az opts adja meg a HTTP metódust, fejléceket és sütikezelést.
      res = await fetch('api/' + path, opts);
    } catch (e) {
      throw new ApiError('Nem sikerült elérni a szervert. Ellenőrizd a hálózati kapcsolatot!', 0);
    }
  // A válasz tartalma lehet JSON, de hibaoldal esetén a JSON-feldolgozás meghiúsulhat.
    let data = null;
  // Hibás vagy nem JSON válasz esetén data null marad.
  // Ezzel a későbbi hibakezelés is működik akkor, ha a szerver sima szöveget küld.
    try { data = await res.json(); } catch (e) { /* nem JSON válasz */ }
  // A fetch nem dob hibát HTTP 4xx/5xx esetén, ezért a res.ok értéket külön ellenőrizzük.
    if (!res.ok) {
      if (res.status === 401 && state.user) {
        state.user = null;
        showAuth();
      }
  // A szerver saját hibaüzenete előnyt élvez; ha nincs, HTTP-kódos általános üzenetet készít.
  // A hiba mellett a status és data is megmarad a hibapéldányon.
      throw new ApiError((data && data.error) || `Szerverhiba (${res.status}).`, res.status, data);
    }
    return data;
  }

  // DOM-elem készítő segéd: attribútumokat és gyerekeket is fel tud venni.
  // A felület más részein így rövidebb és egységesebb az elemek létrehozása.
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
  // Object.entries tömbbé alakítja az attribútumokat, a for...of pedig páronként kezeli őket.
  // k az attribútumnév, v az értéke.
    for (const [k, v] of Object.entries(attrs)) {
  // Null, undefined és false értékek nem kerülnek HTML attribútumként beállításra.
  // A continue az aktuális párt kihagyja, majd a következőre ugrik.
      if (v === null || v === undefined || v === false) continue;
  // A class külön DOM property, ezért className-ként kell beállítani.
      if (k === 'class') node.className = v;
  // A text attribútumnév saját rövidítés: az elem biztonságos szövegét állítja be.
      else if (k === 'text') node.textContent = v;
  // onClick-szerű kulcs eseményt jelez; a név elejét levágva lesz belőle click esemény.
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
  // A true érték üres attribútumot jelent, például disabled=""; egyébként attribútumértéket ad.
      else node.setAttribute(k, v === true ? '' : v);
    }
  // A flat a beágyazott gyerektömböket egy szintre rendezi.
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
  // Ha már valódi DOM Node, közvetlenül hozzáfűzi; egyéb értéket szöveggé alakít.
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  // Képernyőolvasóknak szánt rövid állapotüzenetet tesz közzé.
  function announce(text) {
    const a = $('#announcer');
    a.textContent = '';
  // Rövid késleltetés után teszi ki a szöveget, hogy az azonos üzenet újbóli bemondása is észlelhető legyen.
    setTimeout(() => { a.textContent = text; }, 30);
  }

  // Ideiglenes felugró üzenetet jelenít meg; kind határozza meg a stílust, ms az időtartamot.
  function toast(text, kind = 'info', ms = 4500) {
  // A hibaüzenet role=alert, a többi role=status szerepet kap a segítő technológiáknak.
    const t = el('div', { class: `toast ${kind}`, role: kind === 'err' ? 'alert' : 'status' }, text);
    $('#toasts').append(t);
    setTimeout(() => t.remove(), ms);
  }

  // Dátumot magyar helyi formára alakít; hiányzó vagy hibás adatnál visszaadja az eredetit.
  function formatDate(s) {
    if (!s) return '';
  // Bejövő dátumformátumban a szóköz helyére T-t tesz, majd UTC jelölést fűz hozzá.
    const d = new Date(String(s).replace(' ', 'T') + 'Z');
    if (isNaN(d)) return s;
    return d.toLocaleString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  // Szöveget letölthető fájlként kínál fel a böngészőnek.
  function download(filename, text) {
  // Blob a fájl tartalmát UTF-8 szövegként csomagolja.
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  // Ideiglenes böngésző URL készül a Blob letöltéséhez.
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
  // A letöltés elindulása után az ideiglenes URL felszabadul.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Fájlnévhez biztonságos karakterekre cseréli az ékezeteket, szóközöket és más jeleket.
  function safeFileName(name) {
  // Unicode normalizálás után az ékezetes betűk diakritikus jeleit eltávolítja.
    return (name || 'nevtelen').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'nevtelen';
  }

  /** Szöveges fájl beolvasása (méret- és bináris-ellenőrzéssel). */
  // Szövegfájlt olvas be Promise-ként, előtte méretet, utána szöveges tartalmat ellenőriz.
  function readTextFile(file, maxBytes) {
  // A fájlbeolvasás Promise alapú, így a hívó await-tel várhat az eredményre.
    return new Promise((resolve, reject) => {
  // Méretkorlát felett elutasítja a Promise-t, és nem olvassa be a fájlt.
      if (file.size > maxBytes) {
        reject(new Error(`A fájl túl nagy (legfeljebb ${Math.round(maxBytes / 1024)} KB lehet).`));
        return;
      }
  // A FileReader aszinkron API; a betöltés és hiba külön eseménykezelőn érkezik.
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('A fájlt nem sikerült beolvasni.'));
      reader.onload = () => {
        const text = String(reader.result);
  // Null karakter vagy helyettesítő karakter bináris/hibás szöveg jele lehet.
        if (/[\u0000�]/.test(text)) {
          reject(new Error('A fájl nem olvasható szövegként (bináris vagy hibás kódolású).'));
          return;
        }
  // Csak az ellenőrzéseken átment UTF-8 tartalmat adja vissza.
        resolve(text);
      };
      reader.readAsText(file, 'utf-8');
    });
  }

  // A fájlnévből levágja a kiterjesztést, majd legfeljebb 60 karaktert hagy meg.
  function baseName(filename) {
    return filename.replace(/\.[^.]+$/, '').slice(0, 60);
  }

  // Kis localStorage segéd: JSON-ként ment és olvas, hibánál csendben alapértéket használ.
  const storage = {
    get(key) {
  // JSON.parse visszaalakítja az eltárolt szöveget eredeti adattá; hibás adatnál null.
      try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
    },
    set(key, value) {
  // localStorage csak szöveget tárol, ezért JSON.stringify alakítja át az értéket.
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* nem kritikus */ }
    },
  };

  // Megkeresi az állapotban az id-jű térképet; ha nincs ilyen, nullt ad.
  function mapById(id) {
  // find az első olyan térképet keresi, amelynek id-je megegyezik a kért azonosítóval.
    return state.maps.find((m) => m.id === id) || null;
  }

  // Lekéri a szerverről a térképeket, majd frissíti azokat a felületi részeket, amelyek listázzák őket.
  async function loadMaps() {
  // A szerver válaszát megvárja, majd a térképállapotot a maps mezővel frissíti.
    const data = await api('maps.php?action=list');
    state.maps = data.maps;
    Game.refreshMapSelect();
    Leaderboard.refreshMapSelect();
    MapEditor.renderList();
  }

  // ===========================================================================
  // Rács megjelenítése (játék és szerkesztő közös része)
  // ===========================================================================

  /** A cellaméretet a rács tényleges helyéhez igazítja (rejtett nézetnél becsül). */
  // A rács cellaméretét a rendelkezésre álló szélességhez és a sorok számához igazítja.
  function fitGrid(container) {
  // A dataset értékek szövegek, ezért a + előjel számmá alakítja őket.
    const cols = +container.dataset.cols, rows = +container.dataset.rows;
    if (!cols || !rows) return;
    const stage = container.parentElement;
  // A szülőelem tényleges szélességét használja, rejtett nézetnél ablakméretből becsül.
    const w = stage && stage.clientWidth ? stage.clientWidth - 40 : Math.min(window.innerWidth - 100, 640);
  // A cella 14–44 pixel közé kerül, és a teljes rács magasságát is figyelembe veszi.
    const size = Math.max(14, Math.min(44, Math.floor((w - cols * 2) / cols), Math.floor(560 / rows)));
    container.style.setProperty('--cell', size + 'px');
  }

  // Minden látható vagy rejtett .grid rácson újraszámolja a cellaméretet.
  function fitAllGrids() {
  // A CSS .grid elemek mindegyikére meghívja a fitGrid függvényt.
    $$('.grid').forEach(fitGrid);
  }

  // Rács DOM-elemeit építi fel, és kétdimenziós tömbben visszaadja a létrehozott cellákat.
  function setupGrid(container, rows, cols, makeCell) {
  // Előző cellákat töröl, mielőtt új rácsot építene.
    container.innerHTML = '';
    container.style.setProperty('--cols', cols);
    container.dataset.cols = cols;
    container.dataset.rows = rows;
    fitGrid(container);
    const cells = [];
  // Külső ciklus sorokat, belső ciklus oszlopokat hoz létre.
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
  // makeCell gyártja le a DOM-cellát az adott r,c koordinátán.
        const cell = makeCell(r, c);
        container.append(cell);
        row.push(cell);
      }
  // A sor tömbökből összeáll a teljes, kétdimenziós cells eredmény.
      cells.push(row);
    }
    return cells;
  }

  const CELL_NAMES = { '.': 'üres kamra', '@': 'arany', '#': 'fal' };
  const DIR_NAME = { '>': 'kelet', '<': 'nyugat', '^': 'észak', 'v': 'dél' };

  // ===========================================================================
  // Nézetváltás
  // ===========================================================================

  const VIEWS = { jatek: 'game', terkepek: 'editor', ranglista: 'leaderboard', sugo: 'help' };

  // A címsor hash része alapján kiválasztja az alkalmazás nézetét és elvégzi a nézetváltáshoz tartozó műveleteket.
  function route() {
  // Ha még nincs bejelentkezett user, a route nem enged a belső nézetekhez.
    if (!state.user) return;
  // A # utáni érték nevezi meg a nézetet; üres hash esetén a játék az alapértelmezett.
    const key = location.hash.replace('#', '') || 'jatek';
  // Hibás vagy ismeretlen hash esetén a játék nézete lesz a tartalék.
    const view = VIEWS[key] || 'game';
  // A nézetek mindegyikén beállítja, hogy csak az aktuális legyen látható.
    for (const v of Object.values(VIEWS)) {
  // A hidden tulajdonság elrejti a többi nézetet.
      $('#view-' + v).hidden = v !== view;
    }
  // A navigációs linkeken jelöli az éppen kiválasztott oldalt akadálymentes attribútummal.
    $$('.nav a').forEach((a) => {
  // Az aktív navigációs hivatkozás aria-current attribútumot kap.
      if (a.dataset.view === view) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    const titles = { game: 'Játék', editor: 'Térképszerkesztő', leaderboard: 'Ranglista', help: 'Súgó' };
    document.title = `${titles[view]} – Kincskereső robot`;
  // A ranglista csak megnyitásakor kér friss adatot.
    if (view === 'leaderboard') Leaderboard.load();
    if (view === 'editor') MapEditor.onShow();
  // Játékból kilépve a folyamatban lévő futást szünetelteti.
    if (view !== 'game' && Game.isRunning()) Game.pause();
    fitAllGrids();
  }

  // ===========================================================================
  // Bejelentkezés
  // ===========================================================================

  // Elrejti az alkalmazást, megjeleníti a bejelentkezést, majd a felhasználónév mezőre fókuszál.
  function showAuth() {
    $('#view-app').hidden = true;
    $('#view-auth').hidden = false;
    document.title = 'Bejelentkezés – Kincskereső robot';
    setTimeout(() => $('#login-username').focus(), 0);
  }

  // Sikeres azonosítás után előkészíti a felületet az adott felhasználónak.
  async function showApp(user) {
  // Az aktuális user bekerül a közös állapotba, ezt használja a további API és nézetlogika.
    state.user = user;
    $('#view-auth').hidden = true;
    $('#view-app').hidden = false;
    $('#user-name').innerHTML = '';
  // A felhasználónevet textContent-es elemként fűzi be; admin jelzés csak adminnak jelenik meg.
    $('#user-name').append('Belépve: ', el('strong', { text: user.username }), user.isAdmin ? ' (admin)' : '');
  // A térképek betöltése hiba esetén sem akadályozza meg a felület többi részének megjelenését.
    try {
      await loadMaps();
    } catch (e) {
      toast(e.message, 'err');
    }
  // A korábbi helyi kód visszatöltése és pályaválasztás a térképek beérkezése után történik.
    Game.restoreDraft();
    if (!location.hash) history.replaceState(null, '', '#jatek');
    route();
  }

  // Beállítja a belépési és regisztrációs űrlapokat, füleket, demókat és kijelentkezést.
  function initAuth() {
    const tabs = [$('#tab-login'), $('#tab-register')];
  // A kiválasztott fület t kapja; a másik fülek aria-selected és tabindex állapota is változik.
    const selectTab = (tab) => {
      tabs.forEach((t) => {
  // on jelzi, hogy ez a fül az aktuális kiválasztott fül-e.
        const on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
  // aria-controls alapján kikeresi a fülhöz tartozó panelt, majd a nem aktívat elrejti.
        $('#' + t.getAttribute('aria-controls')).hidden = !on;
      });
      tab.focus();
    };
  // Egérrel kattintás és bal/jobb nyíllal billentyűzetes váltás a fülek között.
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => selectTab(t));
      t.addEventListener('keydown', (e) => {
  // Csak bal/jobb nyílra vált, a Tab alapértelmezett fókuszmozgását meghagyja.
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          selectTab(tabs[(i + 1) % 2]);
        }
      });
    });

  // Egy űrlap hibaüzenetét állítja be, és üres üzenetnél elrejti a hibamezőt.
    const showFormError = (form, msg) => {
      const p = $('.form-error', form);
      p.textContent = msg;
      p.hidden = !msg;
    };

  // Belépési űrlap beküldése: ellenőriz, szervert hív, majd siker vagy hiba szerint frissít.
    $('#form-login').addEventListener('submit', async (e) => {
  // Megakadályozza az űrlap alapértelmezett oldal-újratöltését.
      e.preventDefault();
      const f = e.target;
      showFormError(f, '');
  // A trim eltávolítja a felhasználónév eleji/végi szóközeit.
      const username = f.username.value.trim();
      const password = f.password.value;
      if (!username || !password) {
        showFormError(f, 'Add meg a felhasználónevet és a jelszót!');
        return;
      }
  // A szerverbejelentkezés aszinkron; a fiókadatok a válaszból jönnek.
      try {
  // Az API helper a felhasználónevet és jelszót JSON POST törzsben küldi.
        const data = await api('auth.php?action=login', { username, password });
        f.password.value = '';
        await showApp(data.user);
        announce(`Sikeres bejelentkezés, ${data.user.username}.`);
  // Hálózati vagy hitelesítési hiba esetén a formban jelzi az üzenetet.
      } catch (err) {
        showFormError(f, err.message);
        f.password.focus();
      }
    });

  // Demófelhasználó gombjai kitöltik a belépési adatokat és beküldik az űrlapot.
    $$('[data-demo]').forEach((b) => b.addEventListener('click', () => {
      $('#login-username').value = b.dataset.demo;
      $('#login-password').value = b.dataset.pass;
      $('#form-login').requestSubmit();
    }));

  // Regisztráció: ellenőrzi a felhasználónevet és jelszavakat, majd létrehozza a fiókot.
    $('#form-register').addEventListener('submit', async (e) => {
  // A böngésző saját űrlapbeküldése helyett JavaScript végzi a feldolgozást.
      e.preventDefault();
      const f = e.target;
      showFormError(f, '');
      const username = f.username.value.trim();
  // A 3–30 karakteres felhasználónév-korlátot még a szerverkérés előtt ellenőrzi.
      if (username.length < 3 || username.length > 30) {
        showFormError(f, 'A felhasználónév 3–30 karakter legyen.');
        f.username.focus();
        return;
      }
  // Legalább 6 karakteres jelszót követel meg.
      if (f.password.value.length < 6) {
        showFormError(f, 'A jelszó legalább 6 karakter legyen.');
        f.password.focus();
        return;
      }
  // A két jelszó pontos egyezését ellenőrzi.
      if (f.password.value !== f.password2.value) {
        showFormError(f, 'A két jelszó nem egyezik.');
        f.password2.focus();
        return;
      }
  // A szerverre csak a helyi ellenőrzések sikeressége után küld regisztrációs kérést.
      try {
        const data = await api('auth.php?action=register', { username, password: f.password.value });
        f.reset();
        await showApp(data.user);
        toast(`Üdv a bányában, ${data.user.username}!`, 'ok');
      } catch (err) {
        showFormError(f, err.message);
      }
    });

  // Kijelentkezéskor megállítja a játékot, elmenti a piszkozatot, majd visszatér a belépőképernyőre.
    $('#btn-logout').addEventListener('click', async () => {
  // Aktív futtatás csendes leállítása, hogy kijelentkezéskor ne kerüljön eredmény a ranglistára.
      Game.stop(true);
      Game.saveDraft();
      Game.forgetDraftState();
      try { await api('auth.php?action=logout', {}); } catch (e) { /* mindegy */ }
      state.user = null;
      showAuth();
      announce('Kijelentkeztél.');
    });
  }

  // ===========================================================================
  // Kódszerkesztő
  // ===========================================================================

  // A kódszerkesztő saját állapotát és viselkedését egy zárt modulba foglalja.
  const CodeEditor = (() => {
  // Minden híváskor lekéri a kódszerkesztő textarea elemét.
    const ta = () => $('#code');
  // DOM-elemek, kijelölt sorok, hibás sorok és billentyűzetkezelés belső állapota.
    let gutterInner, hlInner;
    let currentLine = null;
    let errorLines = new Set();
    let escapeArmed = false;
    let onChange = () => {};

  // changeHandlert a Game adja át, így a szerkesztő nem függ közvetlenül a Game belsejétől.
    function init(changeHandler) {
      onChange = changeHandler;
  // Külön DOM-réteg a bal oldali sorszámoknak.
      gutterInner = el('div', { class: 'gutter-inner' });
  // Külön DOM-réteg a sorok hibás/aktuális kiemelésének.
      hlInner = el('div', { class: 'gutter-inner' });
      $('#gutter').append(gutterInner);
      $('#code-highlights').append(hlInner);
      const t = ta();
  // Gépeléskor frissíti a sorjelöléseket, majd értesíti a Game modult a kód változásáról.
      t.addEventListener('input', () => { render(); onChange(); });
      t.addEventListener('scroll', syncScroll);
      t.addEventListener('keydown', onKey);
  // Méretváltozáskor is újraszinkronizálja a rétegek görgetését.
      new ResizeObserver(syncScroll).observe(t);
      render();
    }

  // Legalább egy sort számol akkor is, ha a mező üres.
    function lineCount() {
      return Math.max(1, ta().value.split('\n').length);
    }

  // Kirajzolja a sorszámokat és sorkiemeléseket, majd szinkronba hozza a görgetést.
    function render() {
      const n = lineCount();
  // Csak akkor építi újra a sor-elemeket, ha megváltozott a programsorok száma.
      if (gutterInner.childElementCount !== n) {
        gutterInner.innerHTML = '';
        hlInner.innerHTML = '';
  // Egy sorszám és egy hozzá illeszkedő kiemelő div jut minden programsorra.
        for (let i = 1; i <= n; i++) {
          gutterInner.append(el('div', { class: 'ln', text: i }));
          hlInner.append(el('div', { class: 'hl' }));
        }
      }
  // A két réteg elemeihez rövid hivatkozások.
      const gl = gutterInner.children;
      const hl = hlInner.children;
  // Soronként meghatározza, melyik az aktuális és melyik hibás sor.
      for (let i = 0; i < n; i++) {
        const no = i + 1;
        const cur = no === currentLine;
        const err = errorLines.has(no);
  // A classnevek a stílusnak jelzik, hogy melyik sor aktuális vagy hibás.
        gl[i].className = 'ln' + (cur ? ' current' : '') + (err ? ' error' : '');
        hl[i].className = 'hl' + (cur ? ' current' : '') + (err ? ' error' : '');
      }
      syncScroll();
    }

  // A sorszám- és kiemelőrétegek pozícióját a textarea vízszintes/függőleges görgetéséhez igazítja.
    function syncScroll() {
      const t = ta();
  // A sorszámok csak függőlegesen mozdulnak; a kódkijelölés vízszintesen is.
      const y = `translateY(${-t.scrollTop}px)`;
      gutterInner.style.transform = y;
      hlInner.style.transform = `translate(${-t.scrollLeft}px, ${-t.scrollTop}px)`;
    }

  // A textarea stílusából olvassa ki a sormagasságot; tartalékérték 22 pixel.
    function lineHeightPx() {
      return parseFloat(getComputedStyle(ta()).lineHeight) || 22;
    }

  // A megadott sorszámot látható területre görgeti, ha jelenleg kívül esik rajta.
    function scrollToLine(no) {
      const t = ta();
      const lh = lineHeightPx();
      const top = (no - 1) * lh;
  // Csak akkor görget, ha a sor kilóg a látható textarea tartományból.
      if (top < t.scrollTop || top + lh > t.scrollTop + t.clientHeight - 16) {
        t.scrollTop = Math.max(0, top - t.clientHeight / 3);
      }
    }

  // Beállítja a futás során kiemelendő sort, majd újrarajzolja a szerkesztőt.
    function setCurrentLine(no) {
      currentLine = no;
      render();
      if (no) scrollToLine(no);
    }

  // A szintaktikailag hibás sorszámokat halmazba teszi, majd frissíti a jelöléseket.
    function setErrors(lines) {
      errorLines = new Set(lines);
      render();
    }

  // A megadott sor teljes szövegét kijelöli, és oda görget.
    function focusLine(no) {
      const t = ta();
      const lines = t.value.split('\n');
      let start = 0;
  // Az előző sorok karakterhosszából kiszámolja a kijelölés kezdő karakterindexét.
      for (let i = 0; i < no - 1 && i < lines.length; i++) start += lines[i].length + 1;
      const end = start + (lines[no - 1] || '').length;
      t.focus();
      t.setSelectionRange(start, end);
      scrollToLine(no);
    }

  // Szöveget szúr be a kurzor/kijelölés helyére úgy, hogy lehetőleg a visszavonás is működjön.
    function insertText(text) {
      const t = ta();
  // Régi, de undo-kompatibilis böngészős beszúrási módszer; alatta van tartalék.
      // execCommand megtartja a visszavonási előzményt; ha nem elérhető, setRangeText.
      if (!document.execCommand || !document.execCommand('insertText', false, text)) {
  // Fallback: kijelölt szöveget lecserél, és a kurzort a beszúrt rész végére teszi.
        t.setRangeText(text, t.selectionStart, t.selectionEnd, 'end');
        t.dispatchEvent(new Event('input'));
      }
    }

  // Tab, Shift+Tab, Enter és Escape billentyűk speciális szerkesztőbeli viselkedése.
    function onKey(e) {
      const t = ta();
      if (t.readOnly) return;
      if (e.key === 'Escape') { escapeArmed = true; return; }
  // A Tab szóközöket ír be, a Shift+Tab az aktuális sor elejéről töröl behúzást.
      if (e.key === 'Tab') {
  // Escape után a következő Tabot fókuszváltásként hagyja, különben behúzást kezel.
        if (escapeArmed) { escapeArmed = false; return; } // engedjük a fókuszváltást
        e.preventDefault();
        const v = t.value;
        const lineStart = v.lastIndexOf('\n', t.selectionStart - 1) + 1;
        if (e.shiftKey) {
  // Shift+Tab az aktuális sor elején lévő 1 vagy 2 szóközt keresi.
          const spaces = /^ {1,2}/.exec(v.slice(lineStart));
          if (spaces) {
            const pos = t.selectionStart;
            t.setSelectionRange(lineStart, lineStart + spaces[0].length);
            insertText('');
  // Törlés után a kurzor pozícióját korrigálja, hogy a behúzás előtt maradjon.
            const np = Math.max(lineStart, pos - spaces[0].length);
            t.setSelectionRange(np, np);
          }
        } else {
          insertText('  ');
        }
        return;
      }
      escapeArmed = false;
  // Enterre új sort nyit, és az előző sor behúzását, blokknyitónál plusz két szóközt átveszi.
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const v = t.value;
        const lineStart = v.lastIndexOf('\n', t.selectionStart - 1) + 1;
        const line = v.slice(lineStart, t.selectionStart);
        let indent = /^ */.exec(line)[0];
  // if/while/else után automatikusan két további szóköznyi belső behúzást készít.
        if (/^ *(if|while|else)\b/.test(line)) indent += '  ';
        insertText('\n' + indent);
      }
    }

  // Nyilvános kezelőfelület: metódusok és value getter/setter, a többi belső marad.
    return {
      init, render, setCurrentLine, setErrors, focusLine, scrollToLine,
      get value() { return ta().value; },
      set value(v) { ta().value = v; ta().scrollTop = 0; render(); },
      setReadOnly(ro) { ta().readOnly = ro; },
    };
  })();

  // ===========================================================================
  // Játék: program szerkesztése és futtatása
  // ===========================================================================

  // A játék modul kezeli a kiválasztott pályát, MineScript-futtatót és animációs állapotot.
  const Game = (() => {
  // Sebességfokozatokhoz tartozó késleltetések milliszekundumban; 0 jelenti az azonnalit.
    const SPEEDS = [null, 700, 380, 180, 80, 25, 0];
    const SPEED_NAMES = [null, 'nagyon lassú', 'lassú', 'közepes', 'gyors', 'nagyon gyors', 'azonnali'];
    const STATUS_TEXT = { idle: 'Kész', running: 'Fut', paused: 'Szünetel', done: 'Befejezve' };

  // A Game modul többi függvénye ezt az egy objektumot módosítja.
    const g = {
      mapId: null,
      map: null,          // feldolgozott térkép {rows, cols, grid}
      cells: [],
      runner: null,
      iter: null,
  // mode állapot határozza meg a futtatógombok engedélyezését és a vezérlés menetét.
      mode: 'idle',       // idle | running | paused | done
      timer: null,
      runCode: '',
      program: { id: null, name: 'Névtelen program' },
      checkTimer: null,
    };

  // Felhasználónként külön helyi piszkozatkulcsot készít; belépés nélkül nincs kulcs.
    function draftKey() { return state.user ? `rs.draft.${state.user.id}` : null; }

  // A szerkesztett kódot és kapcsolódó program/pálya adatokat helyben elmenti.
    function saveDraft() {
      if (!draftKey() || !g.restored) return; // a visszatöltés előtt ne írjuk felül a piszkozatot
  // Mentés csak a piszkozat sikeres visszaállítása után engedett, így nem írjuk felül a tárolt kódot.
      storage.set(draftKey(), { code: CodeEditor.value, program: g.program, mapId: g.mapId });
    }

  // Visszatölti a felhasználó piszkozatát, vagy betölti a beépített példát, majd kiválaszt egy pályát.
    function restoreDraft() {
  // A storage.get nullt ad, ha nincs vagy nem olvasható a mentés.
      const d = storage.get(draftKey());
      if (d && typeof d.code === 'string') {
        CodeEditor.value = d.code;
        if (d.program) setProgram(d.program.id || null, d.program.name || 'Névtelen program');
      } else {
        CodeEditor.value = SAMPLE_PROGRAM;
        setProgram(null, 'Példaprogram');
      }
      g.restored = true;
  // A mentett pálya csak akkor használható, ha még szerepel a betöltött pályák között.
      const mapId = d && mapById(d.mapId) ? d.mapId : (state.maps[0] && state.maps[0].id);
      if (mapId) selectMap(mapId);
      liveCheck();
    }

  // A program belső azonosítóját és a felületen megjelenített nevét frissíti.
    function setProgram(id, name) {
      g.program = { id, name };
      $('#program-name').textContent = name + (id ? '' : ' (nincs mentve a szerverre)');
    }

    // ---- térkép ----

  // A játék pályaválasztó listáját újraépíti, és megtartja vagy helyreállítja a megfelelő pályát.
    function refreshMapSelect() {
      const sel = $('#game-map');
  // Kiüríti a selectet, majd az állapotból újból feltölti.
      sel.innerHTML = '';
      for (const m of state.maps) {
        sel.append(el('option', { value: m.id }, `${m.name} (${m.rows_n}×${m.cols_n}, ${m.gold_total} arany)`));
      }
      const cur = mapById(g.mapId);
  // Ha a pálya szövege azonos, megtartja a kiválasztást.
      if (cur && cur.map_text === g.mapText) sel.value = g.mapId;
  // Módosult térképnél újra betölti, hogy a játék az új pályaverziót használja.
      else if (cur) selectMap(cur.id); // a pálya közben megváltozott a szerkesztőben
      else if (state.maps.length) selectMap(state.maps[0].id);
    }

  // Betölti a kiválasztott térképet, újraindítja a futást, létrehozza a rácsot és frissíti a saját eredményeket.
    function selectMap(id) {
      const m = mapById(id);
      if (!m) return;
  // Folyamatban lévő futást csendben zár le, mielőtt másik pályát állít be.
      stop(true);
      g.mapId = id;
      $('#game-map').value = id;
  // A MineScript saját térkép-parserével ellenőrzi a szerverről kapott szöveget.
      const parsed = MS.parseMap(m.map_text);
      if (!parsed.ok) {
        toast('A térkép hibás, nem tölthető be.', 'err');
        return;
      }
      g.map = parsed.map;
      g.mapText = m.map_text;
  // Közös setupGrid készíti el a cellaelemeket; a visszakapott tömböt tárolja.
      g.cells = setupGrid($('#game-grid'), g.map.rows, g.map.cols, () => el('div', { class: 'cell' }));
      resetView();
      loadMyRuns();
      saveDraft();
    }

  // A robotot és a futásvezérlést alaphelyzetbe teszi, majd frissíti a gombokat és a rajzot.
    function resetView() {
  // Üres programmal létrehozott Runner biztosítja a térképrendereléshez szükséges alapállapotot.
      g.runner = g.map ? new MS.Runner({ body: [] }, g.map) : null;
      g.iter = null;
      g.mode = 'idle';
      CodeEditor.setCurrentLine(null);
      CodeEditor.setReadOnly(false);
      $('#run-result').hidden = true;
      render();
      updateButtons();
    }

  // A futtató belső pályaállapotából kirajzolja a cellákat, robotot, statisztikákat és változókat.
    function render(lookCell) {
      const R = g.runner;
      if (!R) return;
      const dark = $('#opt-darkness').checked;
  // A belső rács koordinátáin végighaladva frissíti a megfelelő DOM-cellát.
      for (let r = 0; r < R.rows; r++) {
        for (let c = 0; c < R.cols; c++) {
          const cell = g.cells[r][c];
          const ch = R.grid[r][c];
          const seen = R.discovered[r][c];
  // CSS osztályokból áll össze a mező típusa, felfedezettsége, sötétsége és vizsgálati kiemelése.
          let cls = 'cell';
          if (ch === '#') cls += ' wall';
          else if (ch === '@') cls += ' gold';
  // A seen igaz esetében nem kerül rá dark osztály, a fel nem fedezett cellák viszont sötétíthetők.
          cls += seen ? ' seen' : ' fog' + (dark ? ' dark' : '');
          if (lookCell && lookCell.r === r && lookCell.c === c) cls += ' look';
          if (cell.className !== cls) cell.className = cls;
  // A robotot csak az aktuális mezőn hozza létre, máshonnan eltávolítja.
          const hasRobot = R.robot.r === r && R.robot.c === c;
          let robot = cell.firstChild;
          if (hasRobot && !robot) {
            robot = el('div', { class: 'robot' });
            cell.append(robot);
          } else if (!hasRobot && robot) {
            robot.remove();
          }
  // A robot irányát adat-attribútum jelzi a CSS-nek; hiba esetén crash állapotot kap.
          if (hasRobot) {
            robot.dataset.dir = R.robotChar();
            robot.classList.toggle('crashed', R.status === 'ERROR');
          }
        }
      }
  // A kiválasztott pálya szerver szerinti aranyszámát használja az eredmény kijelzéséhez.
      const m = mapById(g.mapId);
      const total = m ? m.gold_total : 0;
      $('#stat-gold').textContent = `${R.gold} / ${total}`;
      $('#stat-steps').textContent = R.stepCount;
      $('#stat-dir').textContent = R.robotDirName();
      $('#stat-status').textContent = R.status === 'ERROR' ? 'Hiba' : STATUS_TEXT[g.mode];
  // Képernyőolvasóknak teljes leírást ad a térképről és a robot állapotáról.
      $('#game-grid').setAttribute('aria-label',
        `Térkép, ${R.rows} sor és ${R.cols} oszlop. A robot a ${R.robot.r + 1}. sor ${R.robot.c + 1}. oszlopában áll, ${R.robotDirName()} felé néz. ` +
        `Kibányászott arany: ${R.gold} a(z) ${total}-ból.` + (lookCell && R.inBounds(lookCell.r, lookCell.c)
          ? ` Megvizsgált mező: ${lookCell.r + 1}. sor ${lookCell.c + 1}. oszlop, ${CELL_NAMES[R.grid[lookCell.r][lookCell.c]]}.` : ''));
      renderVars();
    }

  // A Runner változóit táblázatban jeleníti meg; üres állapotnál tájékoztató szöveget mutat.
    function renderVars() {
      const vars = g.runner ? g.runner.variables() : [];
      const box = $('#vars');
      box.innerHTML = '';
      if (!vars.length) {
        box.append(el('p', { class: 'muted', text: 'Még nincs változó.' }));
        return;
      }
  // Táblázatot csak akkor épít, ha van legalább egy változó.
      box.append(el('table', {},
        el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Név' }), el('th', { scope: 'col', text: 'Típus' }), el('th', { scope: 'col', text: 'Érték' }))),
        el('tbody', {}, vars.map((v) => el('tr', {},
          el('td', { text: v.name }), el('td', { text: v.type === 'int' ? 'egész' : 'logikai' }), el('td', { text: v.value }))))));
    }

    // ---- konzol ----

  // Új sort fűz a játékkonzolhoz, majd a konzolt legalulra görgeti.
    function consoleLine(text, cls) {
      const c = $('#console');
      c.append(el('span', { class: cls || null }, text + '\n'));
      c.scrollTop = c.scrollHeight;
    }

    // ---- szintaktikai ellenőrzés ----

  // Megjeleníti a MineScript szintaktikai ellenőrzésének eredményét, és hibánál sorra ugrást ad.
    function showSyntax(result) {
      const box = $('#syntax-status');
      box.innerHTML = '';
      if (result.ok) {
        CodeEditor.setErrors([]);
        box.append(el('span', { class: 'ok' }, '✓ A program szintaktikailag helyes.'));
        return;
      }
  // Minden hibás sort megjelöl, de legfeljebb nyolc hiba részletét listázza.
      CodeEditor.setErrors(result.errors.map((e) => e.line));
      const list = el('ul');
  // A hibákból legfeljebb nyolc sort hoz létre, mindegyik gomb az adott kódsorra ugrik.
      for (const e of result.errors.slice(0, 8)) {
        list.append(el('li', {},
          el('button', { type: 'button', class: 'link-btn', onclick: () => CodeEditor.focusLine(e.line) }, `${e.line}. sor`),
          ': ' + e.message));
      }
      if (result.errors.length > 8) list.append(el('li', { text: `… és még ${result.errors.length - 8} hiba.` }));
      box.append(list);
    }

  // Gépelés után 250 ms késleltetéssel ellenőriz; futás/szünet alatt nem módosít jelöléseket.
    function liveCheck() {
  // A korábbi késleltetett ellenőrzést törli, hogy gépelés közben ne fusson minden billentyűre külön.
      clearTimeout(g.checkTimer);
      g.checkTimer = setTimeout(() => {
  // Futás közben nem írja felül a végrehajtás által használt sorjelzést.
        if (g.mode === 'running' || g.mode === 'paused') return;
        showSyntax(MS.parseProgram(CodeEditor.value));
      }, 250);
    }

  // Azonnal lefuttatja a szintaktikai ellenőrzést, megjeleníti és visszaadja az eredményt.
    function check() {
      const r = MS.parseProgram(CodeEditor.value);
      showSyntax(r);
  // A hibaszám és az első hiba rövid akadálymentes bemondást is kap.
      announce(r.ok ? 'A program szintaktikailag helyes.' : `${r.errors.length} szintaktikai hiba. Első: ${r.errors[0].line}. sor: ${r.errors[0].message}`);
      return r;
    }

    // ---- futtatás ----

  // Egyszerű lekérdezés: a futási mód jelenleg running-e.
    function isRunning() { return g.mode === 'running'; }

  // A futási mód alapján engedélyezi/tiltja a vezérlőgombokat és a pályaválasztót.
    function updateButtons() {
  // Futás és szünet alatt egyaránt aktívnak számít a program.
      const active = g.mode === 'running' || g.mode === 'paused';
      $('#btn-run').disabled = active;
      $('#btn-pause').disabled = !active;
      $('#btn-pause').innerHTML = g.mode === 'paused'
        ? '<span aria-hidden="true">▶</span> Folytatás'
        : '<span aria-hidden="true">❚❚</span> Szünet';
      $('#btn-stop').disabled = !active;
  // Lépésenkénti gomb futó animáció közben tiltott, mert az automata ütemezés viszi tovább.
      $('#btn-step').disabled = g.mode === 'running';
      $('#game-map').disabled = active;
      for (const id of ['#btn-new-program', '#btn-open-program', '#btn-import-program']) $(id).disabled = active;
    }

    /** Új futtatás előkészítése. false, ha a program hibás. */
  // Ellenőrzi a pályát és a program szintaxisát, majd létrehozza a futtató generátort.
    function prepare() {
      if (!g.map) {
        toast('Előbb válassz pályát!', 'err');
        return false;
      }
  // A korábban időzített liveCheck ne rajzolja át a futás sorjelölését.
      clearTimeout(g.checkTimer); // a függő élő ellenőrzés ne írja felül a futás jelöléseit
  // A kézi ellenőrzés frissíti a hibaüzeneteket és visszaadja az elemzett programot.
      const parsed = check();
      if (!parsed.ok) {
        CodeEditor.focusLine(parsed.errors[0].line);
        toast('A program szintaktikailag hibás, ezért nem futtatható. A hibás sorok pirossal jelölve.', 'err');
        return false;
      }
  // Hibátlan ellenőrzés után régi futás leállítása következik.
      stop(true);
      g.runCode = CodeEditor.value;
  // Új Runner az alaphelyzetű robottal; a kód már belső programobjektumként áll rendelkezésre.
      g.runner = new MS.Runner(parsed.program, g.map); // térkép és robot alaphelyzetben
  // A steps generátor eseményenként engedi a felület animációját.
      g.iter = g.runner.steps();
      $('#console').innerHTML = '';
      consoleLine(`— Futtatás indul: ${mapById(g.mapId).name} —`, 'c-info');
      $('#run-result').hidden = true;
      CodeEditor.setReadOnly(true);
      return true;
    }

  // Elindítja a programot, vagy ha szünetelt, onnan folytatja.
    function start() {
      if (g.mode === 'paused') { resume(); return; }
      if (!prepare()) return;
      g.mode = 'running';
      updateButtons();
      render();
      announce('A program fut.');
      schedule();
    }

  // Eseménytípus és sebesség alapján megadja a következő animáció késleltetését.
    function delayFor(ev) {
  // A sebesség mező string értékét számmá alakítja, majd kikeresi a várakozást.
      const base = SPEEDS[+$('#speed').value];
  // A set és print események megjelenítése nem kap külön késleltetést.
      if (ev && (ev.type === 'set' || ev.type === 'print')) return 0;
  // Mozgás/fordulás jellegű események rövidebb várakozással animálódnak.
      if (ev && ev.type !== 'line') return Math.round(base * 0.7);
      return base;
    }

  // Időzíti a következő generátoreseményt; az azonnali mód kötegekben dolgozik, hogy a lap reagáljon.
    function schedule(lastEv) {
      clearTimeout(g.timer);
      if (g.mode !== 'running') return;
  // Az azonnali mód sem futtat mindent egy JavaScript-körben: legfeljebb 4000 eseményenként visszaadja a vezérlést.
      if (SPEEDS[+$('#speed').value] === 0) {
        // Azonnali futtatás: kötegelve, hogy a böngésző ne fagyjon le.
        for (let i = 0; i < 4000 && g.mode === 'running'; i++) {
          const ev = advance(false);
          if (!ev) return;
        }
        render();
        g.timer = setTimeout(schedule, 0);
        return;
      }
  // Nem azonnali sebességnél egy esemény után új időzítést hoz létre.
      g.timer = setTimeout(() => {
        const ev = advance(true);
        if (ev) schedule(ev);
      }, delayFor(lastEv));
    }

    /** Egy esemény feldolgozása. Visszaadja az eseményt, vagy null-t, ha a futás véget ért. */
  // Egyetlen eseményt kér a futtató generátortól, majd a típusának megfelelő felületfrissítést végez.
    function advance(draw) {
  // Generator.next() adja vissza az eseményt és annak befejeződési jelét.
      const { value: ev, done } = g.iter.next();
  // done, hiányzó esemény vagy end esemény mind a futás lezárását jelenti.
      if (done || !ev || ev.type === 'end') {
        finish();
        return null;
      }
      if (ev.type === 'print') consoleLine(ev.text);
  // draw=false esetén kötegelés közben nem frissíti minden eseménynél a DOM-ot.
      if (draw) {
        CodeEditor.setCurrentLine(g.runner.currentLine);
        render(ev.type === 'look' ? ev.cell : null);
      }
      return ev;
    }

  // Egy programsoros léptetést végez: a belső eseményeken átmegy a következő line eseményig.
    function stepOnce() {
      if (g.mode === 'running') return;
      if (g.mode === 'idle' || g.mode === 'done') {
        if (!prepare()) return;
        g.mode = 'paused';
        updateButtons();
      }
      // A kiemelt sort végrehajtja, és a következő sornál megáll.
  // A léptetés a következő programsor-eseményig több belső eseményt is elfogyaszthat.
      let ev;
      do {
        ev = advance(true);
      } while (ev && ev.type !== 'line');
    }

  // Megállítja az időzítőt, szünet állapotot jelöl, és frissíti a felületet.
    function pause() {
      if (g.mode !== 'running') return;
      clearTimeout(g.timer);
      g.mode = 'paused';
      updateButtons();
  // Szünetnél az aktuális játékállapot változatlan marad, csak az időzítés áll le.
      render();
      announce(`Szünet a(z) ${g.runner.currentLine || '-'}. sornál.`);
    }

  // Szüneteltetett generátor futását újra időzíti.
    function resume() {
      if (g.mode !== 'paused') return;
      g.mode = 'running';
      updateButtons();
      schedule();
    }

  // A futási módtól függően szüneteltet, folytat vagy új futást indít.
    function togglePause() {
      if (g.mode === 'running') pause();
      else if (g.mode === 'paused') resume();
      else start();
    }

    /** Leállítás. silent: nem jelez és nem rögzít semmit (pl. pályaváltáskor). */
  // Leállítja az aktív futást; silent esetén nem mutat eredményt és nem küld szerverre adatot.
    function stop(silent) {
  // A korábban sorba állított időzítőt mindig törli.
      clearTimeout(g.timer);
  // Ha nem fut vagy szünetel, nincs aktív futás, ezért nincs további leállítási munka.
      if (g.mode !== 'running' && g.mode !== 'paused') return;
      g.mode = 'done';
      CodeEditor.setReadOnly(false);
      updateButtons();
      if (!silent) {
        render();
        consoleLine('— A futtatást leállítottad (nem került a ranglistára). —', 'c-info');
        showResult('stopped');
        announce('A futtatás leállítva.');
      }
    }

  // A generátor végén lezárja a futást, kiírja az eredményt és beküldi a szerverre.
    function finish() {
      clearTimeout(g.timer);
      g.mode = 'done';
      CodeEditor.setReadOnly(false);
      updateButtons();
  // A futtató objektum szolgáltatja az összesített státuszt, hibát, aranyat és lépésszámot.
      const res = g.runner.result();
      CodeEditor.setCurrentLine(null);
  // Csak futási hibánál jelöli pirosan a hiba programsorát.
      CodeEditor.setErrors(res.status === 'ERROR' ? [res.errorLine] : []);
      if (res.status === 'ERROR') CodeEditor.scrollToLine(res.errorLine);
      render();
      if (res.status === 'OK') {
        consoleLine(`— Sikeres futás: ${res.gold} arany, ${res.steps} lépés. —`, 'c-info');
      } else {
        consoleLine(`HIBA (${res.errorLine}. sor): ${res.errorCode} – ${res.errorMessage}`, 'c-err');
      }
      showResult('finished', res);
  // A sikeres vagy hibás futást is elküldi szerverre; a kézi stop nem jut ide.
      submit(res);
    }

  // A futás sikeres, hibás vagy kézzel leállított állapotának összefoglaló panelje.
    function showResult(kind, res) {
      const box = $('#run-result');
      box.innerHTML = '';
      box.hidden = false;
      if (kind === 'stopped') {
        box.className = 'result-box';
        box.append(el('h3', { text: 'Leállítva' }),
          el('p', { text: `Eddig ${g.runner.gold} arany, ${g.runner.stepCount} lépés. A leállított futtatás nem kerül a ranglistára.` }));
        return;
      }
  // A befejezett futás sikerességét a Runner státusza dönti el.
      const ok = res.status === 'OK';
      box.className = 'result-box ' + (ok ? 'ok' : 'err');
      box.append(el('h3', { text: ok ? 'A program sikeresen lefutott' : 'A futás hibával ért véget' }));
      if (!ok) {
        box.append(el('p', {}, el('strong', {}, el('code', { text: res.errorCode })), ` a(z) `,
          el('button', { type: 'button', class: 'link-btn', onclick: () => CodeEditor.focusLine(res.errorLine) }, `${res.errorLine}. sorban`), '.'));
        box.append(el('p', { text: res.errorMessage }));
  // Ha a konkrét hiba részletesebb, mint az általános leírás, azt is megmutatja.
        if (res.errorMessage !== MS.ERROR_DESCRIPTIONS[res.errorCode]) {
          box.append(el('p', { class: 'muted', text: MS.ERROR_DESCRIPTIONS[res.errorCode] }));
        }
      }
      box.append(el('p', {}, `Kibányászott arany: `, el('strong', { text: res.gold }), `, lépésszám: `, el('strong', { text: res.steps }), '.'));
      box.append(el('p', { class: 'muted', id: 'run-submit-status', text: 'Eredmény rögzítése a ranglistán…' }));
  // A befejezésről képernyőolvasóbarát üzenetet küld.
      announce(ok
        ? `A program lefutott. ${res.gold} arany, ${res.steps} lépés.`
        : `Hiba: ${res.errorCode} a(z) ${res.errorLine}. sorban. ${res.gold} arany, ${res.steps} lépés.`);
    }

  // A kliens által kiszámolt futási eredményt a szervernek küldi ranglistás rögzítésre.
    async function submit(res) {
  // Helyi segéd a rögzítés állapotüzenetének megkeresésére.
      const status = () => $('#run-submit-status');
      try {
  // A szerver kapja a pálya azonosítóját és az eredeti futtatott kódot.
        const data = await api('runs.php?action=submit', { mapId: g.mapId, code: g.runCode });
        const s = data.run;
  // Összeveti a böngészős és szerveres futást; eltérésnél jelzi, hogy a ranglistán a szerver eredménye számít.
        if (s.gold !== res.gold || s.steps !== res.steps || s.status !== res.status) {
          status().textContent = `Figyelem: a szerver eltérő eredményt számolt (${s.gold} arany, ${s.steps} lépés); a ranglistára a szerver eredménye került.`;
        } else {
          status().textContent = `Eredmény rögzítve. Legjobb helyezésed ezen a pályán: ${data.rank}.`;
        }
        loadMyRuns();
  // Sikertelen rögzítésnél a hiba az eredménypanelen jelenik meg.
      } catch (e) {
        if (status()) status().textContent = 'Az eredményt nem sikerült rögzíteni: ' + e.message;
      }
    }

  // Lekéri és táblázatként kirajzolja a felhasználó aktuális pályán elért korábbi futásait.
    async function loadMyRuns() {
      const box = $('#my-runs');
  // Ha nincs kiválasztott pálya, nincs mihez futáslistát kérni.
      if (!g.mapId) return;
      try {
        const data = await api(`runs.php?action=mine&mapId=${g.mapId}`);
        box.innerHTML = '';
        if (!data.runs.length) {
          box.append(el('p', { class: 'muted', text: 'Még nincs futtatásod ezen a pályán.' }));
          return;
        }
        box.append(el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
          el('thead', {}, el('tr', {},
            el('th', { scope: 'col', text: 'Időpont' }), el('th', { scope: 'col', class: 'num', text: 'Arany' }),
            el('th', { scope: 'col', class: 'num', text: 'Lépés' }), el('th', { scope: 'col', text: 'Eredmény' }),
            el('th', { scope: 'col' }, el('span', { class: 'sr-only', text: 'Művelet' })))),
  // Legfeljebb nyolc legutóbbi eredményt mutat.
          el('tbody', {}, data.runs.slice(0, 8).map((r) => el('tr', {},
            el('td', { text: formatDate(r.created_at) }), el('td', { class: 'num', text: r.gold }), el('td', { class: 'num', text: r.steps }),
            el('td', {}, statusBadge(r)),
            el('td', {}, el('button', {
              type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': `A ${formatDate(r.created_at)} futtatás programjának betöltése`,
              onclick: () => loadRunCode(r.id),
            }, 'Betöltés'))))))));
  // API-hibánál a lista helyén a hibaüzenet jelenik meg.
      } catch (e) {
        box.textContent = e.message;
      }
    }

  // Egy kiválasztott korábbi futás forráskódját betölti a szerkesztőbe.
    async function loadRunCode(runId) {
  // Folyamatban lévő futás kódját nem cseréli le.
      if (g.mode === 'running' || g.mode === 'paused') return;
      try {
  // A szervertől a megadott futás azonosítójú kódot kéri le.
        const data = await api(`runs.php?action=code&id=${runId}`);
        CodeEditor.value = data.code;
        setProgram(null, 'Korábbi futtatás kódja');
        liveCheck();
        saveDraft();
        toast('A korábbi futtatás programja betöltve.', 'ok');
      } catch (e) {
        toast(e.message, 'err');
      }
    }

    // ---- programfájlok és mentés ----

  // MineScript szövegfájlt beolvas, előbb ellenőrzi, majd a szerkesztőbe tölti.
    async function importProgram(file) {
      try {
  // 100 KB-nál nagyobb programfájlt nem olvas be.
        const text = await readTextFile(file, 100 * 1024);
  // A kódot betöltés előtt a MineScript parser ellenőrzi.
        const parsed = MS.parseProgram(text);
        if (!parsed.ok) {
          const first = parsed.errors[0];
          toast(`A(z) „${file.name}” nem tölthető be, mert szintaktikailag hibás (${parsed.errors.length} hiba). ` +
            `Első: ${first.line}. sor – ${first.message}`, 'err', 9000);
          announce('A fájl hibás, nem töltöttük be.');
          return;
        }
  // Csak érvényes fájlnál állítja le a futást és cseréli le a szerkesztő tartalmát.
        stop(true);
        CodeEditor.value = text.replace(/\r\n?/g, '\n');
        setProgram(null, baseName(file.name));
        resetView();
        showSyntax(parsed);
        saveDraft();
        toast(`A(z) „${file.name}” program betöltve.`, 'ok');
      } catch (e) {
        toast(e.message, 'err');
      }
    }

  // A program nevét fájlnévként biztonságossá teszi és a szerkesztő tartalmát letölti.
    function exportProgram() {
      download(safeFileName(g.program.name) + '.txt', CodeEditor.value);
    }

  // A kódot névvel együtt elküldi mentésre, majd az új szerverazonosítót beállítja.
    async function saveProgram(name) {
      try {
  // A mentendő rekord azonosítóját csak azonos nevű jelenlegi programnál tartja meg.
        const data = await api('programs.php?action=save', {
          id: name === g.program.name ? g.program.id : null,
          name,
          code: CodeEditor.value,
        });
        setProgram(data.program.id, data.program.name);
        saveDraft();
        toast(`„${data.program.name}” elmentve.`, 'ok');
      } catch (e) {
        toast(e.message, 'err');
      }
    }

  // Megnyitja a mentési párbeszédablakot és előkészíti a névmezőt.
    function openSaveDialog() {
      const dlg = $('#dlg-save');
      $('#save-name').value = g.program.name === 'Névtelen program' ? '' : g.program.name;
      dlg.returnValue = '';
      dlg.showModal();
      $('#save-name').focus();
    }

  // Lekéri a mentett programokat, megjeleníti a listát, és kezeli a betöltést/törlést.
    async function openProgramsDialog() {
      const dlg = $('#dlg-programs');
      const list = $('#dlg-programs-list');
      list.innerHTML = '';
      list.append(el('p', { class: 'muted', text: 'Betöltés…' }));
      dlg.showModal();
      try {
  // A lista lekérése közben Betöltés… visszajelzést mutat.
        const data = await api('programs.php?action=list');
        list.innerHTML = '';
        list.append(el('button', { type: 'button', class: 'btn', onclick: () => { loadSample(); dlg.close(); } },
          'Példaprogram (a feladatleírásból)'));
        if (!data.programs.length) {
          list.append(el('p', { class: 'muted', text: 'Még nincs mentett programod.' }));
        }
  // Minden mentett programhoz készít egy betöltő és egy törlő gombot.
        for (const p of data.programs) {
          list.append(el('div', { class: 'row' },
            el('button', {
              type: 'button', class: 'btn', onclick: async () => {
                try {
  // Kiválasztott program részletes adatait kérdezi le, mert a listaelem nem tartalmazza a teljes kódot.
                  const d = await api(`programs.php?action=get&id=${p.id}`);
                  CodeEditor.value = d.program.code;
                  setProgram(d.program.id, d.program.name);
                  resetView();
                  liveCheck();
                  saveDraft();
                  dlg.close();
                  $('#code').focus();
                } catch (e) { toast(e.message, 'err'); }
              },
            }, el('span', { text: p.name }), el('small', { class: 'muted', text: formatDate(p.updated_at) })),
            el('button', {
              type: 'button', class: 'btn btn-danger', 'aria-label': `„${p.name}” törlése`, onclick: async (ev) => {
  // Törlés előtt a felhasználó megerősítése szükséges.
                if (!confirm(`Biztosan törlöd a(z) „${p.name}” programot?`)) return;
                try {
                  await api('programs.php?action=delete', { id: p.id });
  // Sikeres szerveroldali törlés után a sort eltávolítja a párbeszédablakból.
                  ev.target.closest('.row').remove();
                  if (g.program.id === p.id) setProgram(null, g.program.name);
                  toast('Program törölve.', 'ok');
                } catch (e) { toast(e.message, 'err'); }
              },
            }, 'Törlés')));
        }
      } catch (e) {
        list.innerHTML = '';
        list.append(el('p', { class: 'form-error', text: e.message }));
      }
    }

  // Beállítja a beépített példakódot, alaphelyzetbe teszi a futást és menti a piszkozatot.
    function loadSample() {
      stop(true);
      CodeEditor.value = SAMPLE_PROGRAM;
      setProgram(null, 'Példaprogram');
      resetView();
      liveCheck();
      saveDraft();
    }

  // A játékfelület eseménykezelőit köti be, és visszaállítja a felhasználói beállításokat.
    function init() {
  // A szerkesztő módosításakor élő szintaxisellenőrzést és késleltetett piszkozatmentést indít.
      CodeEditor.init(() => {
  // A kód módosulásakor 600 ms-ot vár a mentéssel, így gyors gépelésnél nem ír túl gyakran.
        liveCheck();
        clearTimeout(g.draftTimer);
        g.draftTimer = setTimeout(saveDraft, 600);
      });

  // A játék pálya- és futtatásvezérlő gombjait a megfelelő Game-függvényekhez köti.
      $('#game-map').addEventListener('change', (e) => selectMap(+e.target.value));
      $('#btn-run').addEventListener('click', start);
      $('#btn-pause').addEventListener('click', togglePause);
      $('#btn-step').addEventListener('click', stepOnce);
      $('#btn-stop').addEventListener('click', () => stop(false));
  // Alaphelyzet gomb csendben megállít, visszaállít, ellenőriz és bemondja az állapotot.
      $('#btn-reset').addEventListener('click', () => { stop(true); resetView(); liveCheck(); announce('Alaphelyzet.'); });
      $('#btn-check').addEventListener('click', check);
      $('#btn-clear-console').addEventListener('click', () => { $('#console').innerHTML = ''; });
      $('#opt-darkness').addEventListener('change', () => render());

  // Sebességválasztó: feliratot frissít, és a választást helyben elmenti.
      const speed = $('#speed');
      const syncSpeed = () => {
  // A kiválasztott indexből emberi sebességfeliratot olvas.
        const name = SPEED_NAMES[+speed.value];
        $('#speed-label').textContent = name;
        speed.setAttribute('aria-valuetext', name);
  // A sebességbeállítás böngészőben marad meg a következő látogatásig.
        storage.set('rs.speed', +speed.value);
      };
      const saved = storage.get('rs.speed');
      if (saved >= 1 && saved <= 6) speed.value = saved;
  // Sebességváltás futás közben újraütemezi a következő eseményt.
      speed.addEventListener('input', () => { syncSpeed(); if (g.mode === 'running') schedule(); });
      syncSpeed();

  // Új program indítása előtt rákérdez, ha a szerkesztőben van tartalom.
      $('#btn-new-program').addEventListener('click', () => {
        if (CodeEditor.value.trim() && !confirm('Új programot kezdesz. A szerkesztő jelenlegi tartalma (ha nincs elmentve) elvész. Folytatod?')) return;
        stop(true);
        CodeEditor.value = '';
        setProgram(null, 'Névtelen program');
        resetView();
        liveCheck();
        saveDraft();
        $('#code').focus();
      });
      $('#btn-open-program').addEventListener('click', openProgramsDialog);
      $('#btn-save-program').addEventListener('click', openSaveDialog);
      $('#btn-import-program').addEventListener('click', () => $('#file-program').click());
  // Fájlmező kiürítése lehetővé teszi ugyanannak a fájlnak az újbóli kiválasztását is.
      $('#file-program').addEventListener('change', (e) => {
        const f = e.target.files[0];
        e.target.value = '';
        if (f) importProgram(f);
      });
      $('#btn-export-program').addEventListener('click', exportProgram);
      $('#btn-load-sample').addEventListener('click', () => { loadSample(); location.hash = '#jatek'; });

  // A párbeszédablak bezárása után csak OK-val és nem üres névvel ment.
      $('#dlg-save').addEventListener('close', () => {
        const dlg = $('#dlg-save');
        const name = $('#save-name').value.trim();
        if (dlg.returnValue === 'ok' && name) saveProgram(name.slice(0, 60));
      });

  // Gyorsbillentyűk: Ctrl/Cmd+Enter futtatás/szünet, Ctrl/Cmd+S mentés.
      document.addEventListener('keydown', (e) => {
        if ($('#view-game').hidden || !state.user) return;
  // Ctrl vagy Macen Cmd kombinációk kezelése; a böngésző alapműveletét megakadályozza.
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          togglePause();
        } else if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
          e.preventDefault();
          if (g.program.id) saveProgram(g.program.name);
          else openSaveDialog();
        }
      });
  // Kilépés előtt piszkozatmentés, átméretezéskor rács-újraméretezés.
      window.addEventListener('beforeunload', saveDraft);
      window.addEventListener('resize', fitAllGrids);
    }

  // A Game modul csak ezeket a műveleteket és lekérdezéseket teszi elérhetővé a többi kódrésznek.
    return {
      init, refreshMapSelect, selectMap, restoreDraft, saveDraft, isRunning, pause, stop,
      currentMapId: () => g.mapId,
      forgetDraftState: () => { g.restored = false; },
    };
  })();

  // A tömb soronként tartalmazza a példaprogramot; join sortörésekkel egy MineScript forrássá fűzi.
  const SAMPLE_PROGRAM = [
    'set count to 0',
    'set fal to isThere 1',
    'set megy to not fal',
    'while megy',
    '  set arany to isThere 2',
    '  if arany',
    '    step forward 1',
    '    mine here',
    '    set count to count + 1',
    '  else',
    '    step forward 1',
    '  set fal to isThere 1',
    '  set megy to not fal',
    'print count',
  ].join('\n');

  // ===========================================================================
  // Térképszerkesztő
  // ===========================================================================

  // A térképszerkesztő állapotát és műveleteit külön modulba zárja.
  const MapEditor = (() => {
  // id/name a szerverrekordot, grid a cellákat, focus a billentyűzetes célpontot tárolja.
    const e = {
      id: null,
      name: '',
      rows: 8,
      cols: 10,
      grid: [],
      owner: null,
      canEdit: true,
      runCount: 0,
      savedText: null,
      cells: [],
      focus: { r: 0, c: 0 },
      painting: false,
      initialized: false,
    };

  // A kijelölt szerkesztőeszköz karakterét olvassa ki.
    const tool = () => $('input[name="tool"]:checked').value;
  // A belső karaktertömbös rácsot MineScript formátumú térképszöveggé alakítja.
    const text = () => MS.serializeMap({ rows: e.rows, cols: e.cols, grid: e.grid.map((r) => r.join('')) });
  // Megnézi, eltér-e a térkép vagy a neve az utolsó mentett állapottól.
    const dirty = () => e.savedText !== null ? (text() !== e.savedText || $('#map-name').value.trim() !== e.name) : true;

  // Minden sor cols darab pontot kap, összesen rows sort épít.
    function blank(rows, cols) {
      const g = [];
      for (let r = 0; r < rows; r++) g.push(new Array(cols).fill('.'));
      return g;
    }

  // Új 8×10-es térképet készít, robotot tesz a bal felső mezőre és frissíti a felületet.
    function newMap() {
      e.id = null;
      e.name = '';
      e.rows = 8;
      e.cols = 10;
      e.grid = blank(8, 10);
  // Az új pályán alapértelmezésként a bal felső cella robotja kelet felé néz.
      e.grid[0][0] = '>';
      e.owner = state.user ? state.user.username : null;
      e.canEdit = true;
      e.runCount = 0;
      e.savedText = text(); // érintetlen új térkép: nincs mit félteni
      $('#map-name').value = '';
      sync();
    }

  // Szerverről kiválasztott térképet betölt és a karakterlánc sorokat szerkeszthető cellákká alakítja.
    function loadMap(m) {
      const parsed = MS.parseMap(m.map_text);
      if (!parsed.ok) { toast('A térkép hibás.', 'err'); return; }
      e.id = m.id;
      e.name = m.name;
      e.rows = parsed.map.rows;
      e.cols = parsed.map.cols;
  // Minden szöveges sort karaktertömbbé bont, hogy egy mező módosítható legyen.
      e.grid = parsed.map.grid.map((row) => row.split(''));
      e.owner = m.owner;
      e.canEdit = m.can_edit;
      e.runCount = m.run_count;
      e.savedText = text();
      $('#map-name').value = m.name;
      sync();
    }

  // Eldönti, hogy biztonságosan eldobhatók-e a módosítások; szükség esetén megerősítést kér.
    function confirmDiscard() {
  // Első megnyitáskor nincs mentetlen adat; egyébként csak tiszta állapotnál enged megerősítés nélkül tovább.
      return !e.initialized || !dirty() || confirm('A térkép nem mentett módosításai elvesznek. Folytatod?');
    }

  // A szerkesztő állapotából újraépíti a rácsot, listát és érvényességi jelzéseket.
    function sync() {
      e.initialized = true;
      $('#map-rows').value = e.rows;
      $('#map-cols').value = e.cols;
  // Mentett térképnél készítői/jogosultsági tájékoztatás, újnál mentetlen jelzés jelenik meg.
      $('#map-edit-owner').textContent = e.id
        ? `Készítő: ${e.owner}${e.canEdit ? '' : ' – csak a készítő módosíthatja, de menthetsz belőle újat'}`
        : 'Új, még nem mentett térkép';
      buildGrid();
      renderList();
      validate();
    }

  // A szerkesztő gomb-celláit újra létrehozza az aktuális méret és fókusz szerint.
    function buildGrid() {
      const container = $('#edit-grid');
      container.innerHTML = '';
      container.style.setProperty('--cols', e.cols);
      container.dataset.cols = e.cols;
      container.dataset.rows = e.rows;
      fitGrid(container);
      e.cells = [];
  // Ha méretcsökkentés után a korábbi fókusz kilógna, visszateszi a sor elejére.
      if (e.focus.r >= e.rows) e.focus.r = 0;
      if (e.focus.c >= e.cols) e.focus.c = 0;
      for (let r = 0; r < e.rows; r++) {
        const rowEl = el('div', { role: 'row', style: 'display:contents' });
        const row = [];
        for (let c = 0; c < e.cols; c++) {
  // Minden mező gomb, így egérrel és billentyűzettel is kezelhető.
          const b = el('button', { type: 'button', class: 'cell', role: 'gridcell', 'data-r': r, 'data-c': c, tabindex: -1 });
          rowEl.append(b);
          row.push(b);
        }
        container.append(rowEl);
        e.cells.push(row);
      }
      renderGrid();
    }

  // Egy szerkesztőcellának beállítja a kinézetét, robotját, akadálymentes címkéjét és fókuszállapotát.
    function renderCell(r, c) {
      const ch = e.grid[r][c];
      const b = e.cells[r][c];
  // A mező karaktere alapján fal/arany CSS osztályt állít.
      b.className = 'cell' + (ch === '#' ? ' wall' : ch === '@' ? ' gold' : '');
      b.innerHTML = '';
  // Robotmezőn belül irányattribútumos robot elemet készít.
      if (MS.DIR_CHARS.includes(ch)) {
        b.append(el('div', { class: 'robot', 'data-dir': ch }));
      }
  // Akadálymentes név a mező típusát vagy a robot irányát mondja ki.
      const what = MS.DIR_CHARS.includes(ch) ? `robot, ${DIR_NAME[ch]} felé néz` : CELL_NAMES[ch];
      b.setAttribute('aria-label', `${r + 1}. sor, ${c + 1}. oszlop: ${what}`);
      b.tabIndex = (r === e.focus.r && c === e.focus.c) ? 0 : -1;
    }

  // Az összes cella megjelenítését a renderCell segítségével frissíti.
    function renderGrid() {
  // A kétszintű ciklus az összes koordinátát frissíti.
      for (let r = 0; r < e.rows; r++) for (let c = 0; c < e.cols; c++) renderCell(r, c);
    }

  // A kiválasztott cellát az aktuális eszközzel átfesti; robotból egyszerre csak egyet enged.
    function paint(r, c, forced) {
  // forced lehet billentyűzetből megadott eszköz/irány; különben az aktuális rádiógomb számít.
      const t = forced || tool();
  // Robot eszköznél a kiválasztott vagy beállított irány kerül a cellába.
      if (t === 'robot' || MS.DIR_CHARS.includes(t)) {
        const dir = MS.DIR_CHARS.includes(t) ? t : $('#robot-dir').value;
  // Korábbi robotjelölőt előbb eltávolít, hogy a térképen pontosan egy maradjon.
        for (let i = 0; i < e.rows; i++) {
          for (let j = 0; j < e.cols; j++) {
            if (MS.DIR_CHARS.includes(e.grid[i][j])) { e.grid[i][j] = '.'; renderCell(i, j); }
          }
        }
        e.grid[r][c] = dir;
        $('#robot-dir').value = dir;
      } else {
  // Azonos mezőre festéskor nincs szükség újrarajzolásra vagy újraellenőrzésre.
        if (e.grid[r][c] === t) return;
        e.grid[r][c] = t;
      }
      renderCell(r, c);
  // Minden változtatás után azonnal frissíti a hiba- és érvényességjelzést.
      validate();
    }

  // A rács fókuszát a megadott koordinátára viszi, a térképszéleken belül tartva.
    function moveFocus(r, c) {
  // A Math.max/Math.min a koordinátát a pályán belüli tartományra szorítja.
      r = Math.max(0, Math.min(e.rows - 1, r));
      c = Math.max(0, Math.min(e.cols - 1, c));
      const old = e.cells[e.focus.r] && e.cells[e.focus.r][e.focus.c];
      if (old) old.tabIndex = -1;
      e.focus = { r, c };
      e.cells[r][c].tabIndex = 0;
      e.cells[r][c].focus();
    }

  // Átméretezi a térképet, a közös régi cellákat megőrzi, a bővített részt üresen hagyja.
    function resize(rows, cols) {
      rows = Math.max(1, Math.min(15, rows | 0 || 1));
      cols = Math.max(1, Math.min(15, cols | 0 || 1));
  // Az új méretű rács üresen indul; a közös tartományt alatta átmásolja.
      const g = blank(rows, cols);
  // Csak a régi és új rács közös sorai/oszlopai kerülnek át.
      for (let r = 0; r < Math.min(rows, e.rows); r++) {
        for (let c = 0; c < Math.min(cols, e.cols); c++) g[r][c] = e.grid[r][c];
      }
      e.rows = rows;
      e.cols = cols;
      e.grid = g;
      $('#map-rows').value = rows;
      $('#map-cols').value = cols;
      buildGrid();
      validate();
    }

  // Ellenőrzi a térképet és nevet, visszajelzést ad, majd a mentőgombokat ennek megfelelően állítja.
    function validate() {
      const box = $('#map-validation');
      box.innerHTML = '';
  // A karaktertömböket soronként szöveggé alakítja a MineScript validátor számára.
      const errors = MS.validateGrid(e.rows, e.cols, e.grid.map((r) => r.join(''))).map((x) => x.message);
      const name = $('#map-name').value.trim();
  // A térkép csak akkor menthető, ha a neve sem üres.
      if (!name) errors.push('Adj nevet a térképnek!');
      const valid = errors.length === 0;
      if (valid) {
  // flat egyesíti a cellákat, filter pedig megszámolja az aranyjeleket.
        const gold = e.grid.flat().filter((ch) => ch === '@').length;
        box.append(el('p', { class: 'ok' }, `✓ A térkép érvényes (${e.rows}×${e.cols}, ${gold} arany).` +
          (gold === 0 ? ' Tipp: tegyél le néhány aranyat is!' : '')));
      } else {
        box.append(el('ul', {}, errors.map((m) => el('li', { text: m }))));
      }
  // Hibás térképnél letiltja a mentést.
      $('#btn-map-save').disabled = !valid;
      $('#btn-map-save').textContent = e.id && e.canEdit ? 'Mentés' : 'Mentés új térképként';
      $('#btn-map-saveas').hidden = !(e.id && e.canEdit);
      $('#btn-map-saveas').disabled = !valid;
      $('#btn-map-delete').hidden = !(e.id && e.canEdit);
      $('#map-name').setAttribute('aria-invalid', String(!name));
      return valid;
    }

  // Újrarajzolja a szerverről ismert térképek listáját; kattintáskor csak megerősítés után vált.
    function renderList() {
      const ul = $('#map-list');
  // Ha az elem hiányzik a HTML-ből, biztonságosan kilép.
      if (!ul) return;
      ul.innerHTML = '';
      for (const m of state.maps) {
        ul.append(el('li', {}, el('button', {
          type: 'button', 'aria-current': m.id === e.id ? 'true' : null,
  // Másik térképre kattintva csak megerősítés után dobja el az aktuális módosításokat.
          onclick: () => { if (m.id !== e.id && confirmDiscard()) loadMap(m); },
        }, m.name, el('span', { class: 'meta', text: `${m.rows_n}×${m.cols_n} · ${m.gold_total} arany · ${m.owner}` }))));
      }
    }

  // Új térképként ment, vagy jogosultság esetén frissíti a meglévőt.
    async function save(asNew) {
      if (!validate()) return;
      const name = $('#map-name').value.trim();
  // API törzs: térképnév és a sorokra szerializált térképszöveg.
      const body = { name, text: text() };
  // Csak meglévő, szerkeszthető térképnél és nem Mentés újként esetben történik frissítés.
      const updating = !asNew && e.id && e.canEdit;
      if (updating) {
        body.id = e.id;
  // Ha módosult egy már futtatott pálya, megerősítést kér, mert az eredményei törlődnek.
        if (e.runCount > 0 && text() !== e.savedText &&
            !confirm(`A pálya megváltozott. Mentéskor a pálya ranglistája (${e.runCount} futtatás) törlődik, mert a régi eredmények már nem összevethetők. Folytatod?`)) {
          return;
        }
      }
      try {
  // A szerver végzi a tényleges mentést, jogosultság- és adatellenőrzéssel.
        const data = await api('maps.php?action=save', body);
  // A sikeres mentés után friss térképlistát kér, hogy azonosító és eredmények naprakészek legyenek.
        await loadMaps();
        const m = mapById(data.map.id);
        if (m) loadMap(m);
        toast(data.resultsCleared ? 'Térkép mentve, a ranglistája törölve.' : 'Térkép mentve.', 'ok');
        announce('A térkép elmentve.');
      } catch (err) {
        toast(err.message, 'err');
      }
    }

  // Megerősítés után törli a szerverről az aktuális térképet és annak ranglistáját.
    async function remove() {
      if (!e.id) return;
  // A törlést megerősítés nélkül nem hajtja végre.
      if (!confirm(`Biztosan törlöd a(z) „${e.name}” térképet? A ranglistája is törlődik.`)) return;
      try {
        await api('maps.php?action=delete', { id: e.id });
        await loadMaps();
        newMap();
        toast('Térkép törölve.', 'ok');
      } catch (err) {
        toast(err.message, 'err');
      }
    }

  // Térképfájlt beolvas, MineScript-tel ellenőriz, majd el nem mentett új térképként megnyit.
    async function importMap(file) {
      try {
  // Térképimportnál 20 KB a megengedett fájlméret.
        const t = await readTextFile(file, 20 * 1024);
        const parsed = MS.parseMap(t);
  // Hibás térképnél a szerkesztő megmutatja a parser összegyűjtött hibáit.
        if (!parsed.ok) {
          const box = $('#map-validation');
          box.innerHTML = '';
          box.append(el('p', { class: 'form-error', text: `A(z) „${file.name}” nem tölthető be, mert hibás:` }),
            el('ul', {}, parsed.errors.map((x) => el('li', { text: (x.line ? `${x.line}. sor: ` : '') + x.message }))));
          toast('A térképfájl hibás, nem töltöttük be.', 'err');
          return;
        }
  // Csak akkor cseréli le a most szerkesztett térképet, ha a felhasználó elfogadta a módosítások eldobását.
        if (!confirmDiscard()) return;
        e.id = null;
        e.owner = state.user.username;
        e.canEdit = true;
        e.runCount = 0;
        e.savedText = null;
        e.rows = parsed.map.rows;
        e.cols = parsed.map.cols;
  // A parser által ellenőrzött sorokból belső, karakterenként szerkeszthető rácsot készít.
        e.grid = parsed.map.grid.map((r) => r.split(''));
        e.name = '';
        $('#map-name').value = baseName(file.name);
        sync();
        toast('Térkép importálva. Mentsd el, hogy játszani lehessen rajta!', 'ok');
      } catch (err) {
        toast(err.message, 'err');
      }
    }

  // A térképnézet első megnyitásakor új térképet készít, később csak a listát frissíti.
    function onShow() {
      if (!e.initialized) newMap();
      else renderList();
    }

  // Térképrács egér- és billentyűzetes szerkesztését, valamint a gombokat köti be.
    function init() {
      const grid = $('#edit-grid');
  // Egér lenyomásakor cellát fest, a fókuszt oda teszi, és elkezdi a húzásos szerkesztést.
      grid.addEventListener('pointerdown', (ev) => {
  // A kattintott cellát keresi meg; ha a célpont nem cella, az eseményt figyelmen kívül hagyja.
        const b = ev.target.closest('.cell');
        if (!b) return;
        ev.preventDefault();
        e.painting = true;
  // A data-r/data-c szöveges koordináták + jellel számmá alakulnak.
        const r = +b.dataset.r, c = +b.dataset.c;
        e.focus = { r, c };
        paint(r, c);
        b.focus();
      });
  // Egér húzása közben több mezőt is átfest, robot eszközzel húzást nem enged.
      grid.addEventListener('pointermove', (ev) => {
        if (!e.painting || tool() === 'robot') return;
  // Húzáskor az egér aktuális képernyőpontja alapján keresi meg a cellát.
        const t = document.elementFromPoint(ev.clientX, ev.clientY);
        const b = t && t.closest && t.closest('#edit-grid .cell');
        if (b) paint(+b.dataset.r, +b.dataset.c);
      });
      window.addEventListener('pointerup', () => { e.painting = false; });
  // Billentyűzetes aktiválás kattintáseseményét kezeli; egérnél a pointerdown már festett.
      grid.addEventListener('click', (ev) => {
        // billentyűzetről (Enter/szóköz) érkező "click" – egérnél a pointerdown már festett
        if (ev.detail === 0) {
          const b = ev.target.closest('.cell');
          if (b) paint(+b.dataset.r, +b.dataset.c);
        }
      });
  // Nyilakkal mozgatja a fókuszt, Home/End a sor szélére ugrik, számok eszközt váltanak.
      grid.addEventListener('keydown', (ev) => {
        const { r, c } = e.focus;
  // Billentyűnként sor/oszlop irányeltolás.
        const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
        if (moves[ev.key]) {
          ev.preventDefault();
          moveFocus(r + moves[ev.key][0], c + moves[ev.key][1]);
          return;
        }
  // Home és End az aktuális sor első/utolsó cellájára ugrik.
        if (ev.key === 'Home') { ev.preventDefault(); moveFocus(r, 0); return; }
        if (ev.key === 'End') { ev.preventDefault(); moveFocus(r, e.cols - 1); return; }
  // Gyorsbillentyűk: 1 üres, 2 arany, 3 fal, 4 vagy R robot eszköz.
        const toolKeys = { 1: '.', 2: '@', 3: '#', 4: 'robot', r: 'robot', R: 'robot' };
        if (toolKeys[ev.key]) {
          $(`input[name="tool"][value="${toolKeys[ev.key]}"]`).checked = true;
          announce('Eszköz: ' + { '.': 'üres kamra', '@': 'arany', '#': 'fal', robot: 'robot' }[toolKeys[ev.key]]);
          return;
        }
  // Közvetlen karaktergombbal mezőt fest, illetve robotirányt is választhat.
        if ('.@#<>^v'.includes(ev.key) && ev.key.length === 1) {
          ev.preventDefault();
          paint(r, c, ev.key);
          moveFocus(r, c);
        }
      });

  // Méretmezők módosításakor átméretezi, a név változásakor újraellenőrzi a térképet.
      $('#map-rows').addEventListener('change', (ev) => resize(+ev.target.value, e.cols));
      $('#map-cols').addEventListener('change', (ev) => resize(e.rows, +ev.target.value));
      $('#map-name').addEventListener('input', validate);
  // A robotirány-választás az elhelyezett robot iránykarakterét cseréli le.
      $('#robot-dir').addEventListener('change', () => {
        // ha már van robot, csak az irányát változtatjuk
        for (let r = 0; r < e.rows; r++) {
          for (let c = 0; c < e.cols; c++) {
  // Ha van robot, a kiválasztott új iránykarakterre cseréli.
            if (MS.DIR_CHARS.includes(e.grid[r][c])) { e.grid[r][c] = $('#robot-dir').value; renderCell(r, c); }
          }
        }
        validate();
      });
  // Térkép létrehozása előtt csak akkor kér megerősítést, ha vannak eldobandó módosítások.
      $('#btn-map-new').addEventListener('click', () => { if (confirmDiscard()) { newMap(); $('#map-name').focus(); } });
      $('#btn-map-save').addEventListener('click', () => save(false));
      $('#btn-map-saveas').addEventListener('click', () => save(true));
      $('#btn-map-delete').addEventListener('click', remove);
  // Export előtt külön ellenőrzi a rácsot, majd letölti a térképszöveget.
      $('#btn-map-export').addEventListener('click', () => {
  // A validátor első hibája elég ahhoz, hogy megmagyarázza az export tiltását.
        const errs = MS.validateGrid(e.rows, e.cols, e.grid.map((r) => r.join('')));
        if (errs.length) { toast('Csak érvényes térkép exportálható: ' + errs[0].message, 'err'); return; }
        download(safeFileName($('#map-name').value.trim() || 'terkep') + '.txt', text());
      });
      $('#btn-map-import').addEventListener('click', () => $('#file-map').click());
      $('#file-map').addEventListener('change', (ev) => {
        const f = ev.target.files[0];
        ev.target.value = '';
        if (f) importMap(f);
      });
  // Játékra váltás csak mentett és változatlan térképnél engedélyezett.
      $('#btn-map-play').addEventListener('click', () => {
  // Mentetlen vagy módosult térképen nem indít játékot.
        if (!e.id || dirty()) { toast('Előbb mentsd el a térképet, hogy játszani lehessen rajta!', 'err'); return; }
        Game.selectMap(e.id);
        location.hash = '#jatek';
      });
  // Minden nem robot cellát üresre állít; a robot helye és iránya megmarad.
      $('#btn-map-fill').addEventListener('click', () => {
  // A kettős ciklus végigjárja a teljes rácsot.
        for (let r = 0; r < e.rows; r++) for (let c = 0; c < e.cols; c++) {
          if (!MS.DIR_CHARS.includes(e.grid[r][c])) e.grid[r][c] = '.';
        }
        renderGrid();
        validate();
      });
  // A térkép szélét falakkal tölti fel, a robot helyét érintetlenül hagyja.
      $('#btn-map-border').addEventListener('click', () => {
        for (let r = 0; r < e.rows; r++) for (let c = 0; c < e.cols; c++) {
  // edge igaz, ha az aktuális cella a felső/alsó/bal/jobb szél valamelyikén van.
          const edge = r === 0 || c === 0 || r === e.rows - 1 || c === e.cols - 1;
          if (edge && !MS.DIR_CHARS.includes(e.grid[r][c])) e.grid[r][c] = '#';
        }
        renderGrid();
        validate();
      });
    }

  // A MapEditor csak a más moduloknak szükséges műveleteket teszi elérhetővé.
    return { init, renderList, onShow };
  })();

  // ===========================================================================
  // Ranglista
  // ===========================================================================

  // Egy futási rekord állapotát sikeres vagy hibás színes jelvénnyé alakítja.
  function statusBadge(r) {
    if (r.status === 'OK') return el('span', { class: 'badge badge-ok', text: 'Sikeres' });
    return el('span', { class: 'badge badge-err', title: MS.ERROR_DESCRIPTIONS[r.error_code] || '', text: r.error_code || r.status });
  }

  // Ranglista nézetének pályaválasztását, API-betöltését és kirajzolását kezeli.
  const Leaderboard = (() => {
  // mapId a kiválasztott pálya; userChose jelzi, választotta-e a felhasználó kézzel.
    let mapId = null;
    let userChose = false;

  // A ranglista pályaválasztóját a rendelkezésre álló térképekkel tölti fel.
    function refreshMapSelect() {
      const sel = $('#lb-map');
      sel.innerHTML = '';
  // A select opciói a szerverről betöltött térképekből készülnek.
      for (const m of state.maps) sel.append(el('option', { value: m.id, text: m.name }));
  // Ha az előző mapId már nem érvényes, első térképre vált, üres listán null marad.
      if (!mapById(mapId)) mapId = state.maps[0] ? state.maps[0].id : null;
      if (mapId) sel.value = mapId;
    }

  // Lekéri az aktuális pálya ranglistáját és hozzáférhető táblázatként megjeleníti.
    async function load() {
      const box = $('#lb-table');
  // A játékban kiválasztott térkép segít induló ranglistát választani.
      const gameMap = Game.currentMapId();
  // Ha a felhasználó még nem választott külön pályát, a játék aktuális pályáját veszi alapul.
      if (!userChose && mapById(gameMap)) mapId = gameMap; // alapból a játékban kiválasztott pálya
      if (!mapId) { box.textContent = 'Még nincs térkép.'; return; }
      $('#lb-map').value = mapId;
      box.innerHTML = '';
      box.append(el('p', { class: 'muted', text: 'Betöltés…' }));
      try {
  // all=1 kérés akkor kerül a végpontra, ha a teljes ranglista opció be van jelölve.
        const all = $('#lb-all').checked ? '&all=1' : '';
  // API válasz tartalmazza a térkép adatát és a rangsorolt rekordokat.
        const data = await api(`runs.php?action=leaderboard&mapId=${mapId}${all}`);
        box.innerHTML = '';
        if (!data.entries.length) {
          box.append(el('p', { class: 'muted', text: 'Ezen a pályán még senki nem futtatott programot. Légy te az első!' }));
          return;
        }
        box.append(el('table', { class: 'data' },
          el('caption', { class: 'sr-only', text: `Ranglista: ${data.map.name}` }),
          el('thead', {}, el('tr', {},
            el('th', { scope: 'col', text: 'Hely' }),
            el('th', { scope: 'col', text: 'Játékos' }),
            el('th', { scope: 'col', class: 'num', text: 'Arany' }),
            el('th', { scope: 'col', class: 'num', text: 'Lépés' }),
            el('th', { scope: 'col', text: 'Eredmény' }),
            el('th', { scope: 'col', text: 'Időpont' }))),
  // Minden rekordhoz egy táblázatsort és cellákat épít.
          el('tbody', {}, data.entries.map((r) => el('tr', { class: r.user_id === state.user.id ? 'me' : null },
  // Az első három helyezés külön éremstílust kap.
            el('td', {}, r.rank <= 3 ? el('span', { class: `medal medal-${r.rank}`, text: r.rank }) : String(r.rank)),
  // A saját felhasználó sorát kiemeli, és képernyőolvasónak jelöli, hogy ez a saját eredmény.
            el('td', {}, r.username, r.user_id === state.user.id ? el('span', { class: 'sr-only', text: ' (te)' }) : null),
            el('td', { class: 'num', text: `${r.gold} / ${data.map.gold_total}` }),
            el('td', { class: 'num', text: r.steps }),
            el('td', {}, statusBadge(r)),
            el('td', { text: formatDate(r.created_at) }))))));
  // Hálózati vagy szerverhiba esetén táblázat helyett hibaüzenetet mutat.
      } catch (e) {
        box.innerHTML = '';
        box.append(el('p', { class: 'form-error', text: e.message }));
      }
    }

  // A ranglista szűrőinek változásakor újra betölti a megfelelő listát.
    function init() {
  // Kézi pályaválasztás megjegyzése után azonnal betölti az adott ranglistát.
      $('#lb-map').addEventListener('change', (ev) => { mapId = +ev.target.value; userChose = true; load(); });
      $('#lb-all').addEventListener('change', load);
    }

    return { init, load, refreshMapSelect };
  })();

  // ===========================================================================
  // Indítás
  // ===========================================================================

  // A MineScript motor által ismert hibakódok és magyarázatok listáját a Súgóba másolja.
  function fillHelp() {
    const dl = $('#help-errors');
  // Object.entries párokat ad: code a kulcs, desc a hozzá tartozó leírás.
    for (const [code, desc] of Object.entries(MS.ERROR_DESCRIPTIONS)) {
      dl.append(el('dt', {}, el('code', { text: code })), el('dd', { text: desc }));
    }
  }

  // Az oldal indulásakor beköti a modulokat, kezeli a navigációt, majd ellenőrzi a bejelentkezést.
  async function boot() {
    initAuth();
  // Modulok inicializálása előtt az összes szükséges DOM eseménykezelő bekötése megtörténik.
    Game.init();
    MapEditor.init();
    Leaderboard.init();
    fillHelp();
  // Hash módosításakor új nézetre navigál, majd fő tartalomra fókuszál.
    window.addEventListener('hashchange', () => { route(); $('#main').focus({ preventScroll: true }); });
  // Megpróbálja lekérni a jelenlegi munkamenet felhasználóját; szerverhiba esetén a belépőnézetet mutatja.
    try {
  // Munkamenet ellenőrzése: a szerver megmondja, van-e érvényes belépett user.
      const data = await api('auth.php?action=me');
  // Érvényes felhasználónál az alkalmazás betölt, egyébként a belépőképernyő jelenik meg.
      if (data.user) await showApp(data.user);
      else showAuth();
    } catch (e) {
      showAuth();
      const p = $('#form-login .form-error');
      p.textContent = e.message;
      p.hidden = false;
    }
  }

  // Az alkalmazás inicializálása az oldal betöltésekor indul.
  boot();
})();
