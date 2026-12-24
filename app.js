// Adventní okénka Bohutice
//
// Dva režimy podle `rezim` v okenka.json:
//   „prihlasovani“ – okénka slouží k rezervaci dnů (stav drží Google Tabulka přes Apps Script)
//   „napovedy“     – okénko N se odemkne N. prosince v `odemceniNapovedy` (pražského času, např. 12:30);
//                    okno samotné se rozsvítí v `hodinaRozsviceni` (13:00).
//                    Texty nápověd se čtou z tabulky přes Apps Script, který vrací jen už
//                    odemčené dny podle času serveru – dopředu je tedy nelze vyčíst.
//
// Pro testování lze v URL přepsat:
//   ?rezim=napovedy           režim bez úpravy okenka.json
//   ?den=8&hodina=18          datum v režimu nápověd (hodina může být i „16:20“) (nápovědy jsou pak jen testovací, tabulka se nevolá)
//   ?nahled=KLÍČ              náhled organizátora: všechna okénka odemčená se skutečnými nápovědami
//                             (klíč ověřuje Apps Script, viz NAHLED_KLIC v Code.gs)
//   ?spusteno=ano|ne          přihlašování spuštěné / ještě ne (místo času `prihlasovaniOd`)

const parametry = new URLSearchParams(location.search);
const datumText = (den) => `${den}. prosince`;
const nahledKlic = parametry.get('nahled');

// ---------- Režim nápověd ----------

function prazskyCas() {
  const casti = new Intl.DateTimeFormat('cs-CZ', {
    timeZone: 'Europe/Prague',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const hodnota = (typ) => Number(casti.find((c) => c.type === typ).value);
  return { rok: hodnota('year'), mesic: hodnota('month'), den: hodnota('day'), hodina: hodnota('hour'), minuta: hodnota('minute') };
}

function aktualniStav(config) {
  if (nahledKlic) return { otevrenoDo: 24, dnes: null, faze: 'nahled' };
  const cas = prazskyCas();

  if (parametry.has('den')) {
    cas.rok = config.rok;
    cas.mesic = 12;
    cas.den = Number(parametry.get('den'));
    const [h, m] = (parametry.get('hodina') || '18').split(':').map(Number);
    cas.hodina = h;
    cas.minuta = m || 0;
  }

  const [hOdemceni, mOdemceni] = config.odemceniNapovedy.split(':').map(Number);
  const poOdemceni = cas.hodina * 60 + cas.minuta >= hOdemceni * 60 + mOdemceni;

  // Před adventem: vše zamčené. Po 24. 12. (nebo v dalším roce): vše otevřené.
  if (cas.rok < config.rok || (cas.rok === config.rok && cas.mesic < 12)) {
    return { otevrenoDo: 0, dnes: null, faze: 'pred' };
  }
  if (cas.rok > config.rok || cas.den > 24) {
    return { otevrenoDo: 24, dnes: null, faze: 'po' };
  }
  return {
    otevrenoDo: poOdemceni ? cas.den : cas.den - 1,
    dnes: cas.den,
    poOdemceni,
    poRozsviceni: cas.hodina >= config.hodinaRozsviceni,
    faze: 'probiha',
  };
}

function textStavu(stav, config) {
  if (stav.faze === 'nahled') return 'Náhled organizátora – všechna okénka jsou odemčená. Odkaz s klíčem nikomu neposílejte.';
  if (stav.faze === 'pred') return `Začínáme 1. prosince – první nápověda v ${config.odemceniNapovedy}, okno se rozsvítí v ${config.hodinaRozsviceni}:00. Už se těšíme!`;
  if (stav.faze === 'po') return 'Letošní advent skončil – děkujeme všem, kdo zdobili i hledali!';
  if (stav.poRozsviceni) return `Dnes je ${datumText(stav.dnes)} · klikni na rozsvícené okno a otevři ho`;
  if (stav.poOdemceni) return `Dnes je ${datumText(stav.dnes)} · klikni na dnešní okénko a přečti si nápovědu – okno se rozsvítí v ${config.hodinaRozsviceni}:00`;
  return `Dnes je ${datumText(stav.dnes)} · nápověda k dnešnímu okénku se odemkne v ${config.odemceniNapovedy}`;
}

function vytvorOkno(n) {
  const bunka = document.createElement('div');
  bunka.className = 'okno-bunka';

  const tlacitko = document.createElement('button');
  tlacitko.type = 'button';
  tlacitko.className = 'okno';
  tlacitko.innerHTML = `<span class="okno-cislo">${n}</span>`;

  const datum = document.createElement('span');
  datum.className = 'okno-datum';

  bunka.append(tlacitko, datum);
  return { bunka, tlacitko, datum };
}

function vykresliNapovedy(config, stav, otevriNapovedu) {
  const kontejner = document.getElementById('okna');
  kontejner.replaceChildren();

  for (let n = 1; n <= 24; n++) {
    const otevrene = n <= stav.otevrenoDo;
    const jeDnes = n === stav.dnes;
    const { bunka, tlacitko, datum } = vytvorOkno(n);
    datum.textContent = `${n}. 12.`;

    if (otevrene) {
      tlacitko.classList.add(jeDnes ? 'dnes' : 'otevrene');
      tlacitko.setAttribute('aria-haspopup', 'dialog');
      tlacitko.setAttribute('aria-label', `Otevřít okénko ${n}`);
      tlacitko.addEventListener('click', () => otevriNapovedu(n));
      if (jeDnes) tlacitko.insertAdjacentHTML('beforeend', '<span class="okno-stitek">Dnes</span>');
    } else {
      tlacitko.disabled = true;
      tlacitko.setAttribute('aria-label', `Okénko ${n}, otevře se ${datumText(n)} v ${config.odemceniNapovedy}`);
      if (jeDnes) {
        tlacitko.classList.add('dnes-ceka');
        tlacitko.insertAdjacentHTML('beforeend', `<span class="okno-stitek">Od ${config.odemceniNapovedy}</span>`);
      }
    }

    kontejner.append(bunka);
  }
}

// Testovací nápovědy pro ?den=… (skutečné nápovědy by server stejně nevydal dřív, než mají).
function testovaciNapovedy(otevrenoDo) {
  const mapa = {};
  for (let n = 1; n <= otevrenoDo; n++) mapa[n] = `Testovací nápověda pro okénko ${n}.`;
  if (otevrenoDo >= 1) {
    mapa[1] = 'Kde hokej hraje hlavní roli,\ntam domeček stojí v jedné řadě v poli.\nPán traktorem brázdí lány,\npaní v obchodě velí každý den od rána.\nTak zapoj hlavu, rozhlédni se kolem,\nadventní okénko čeká právě v tom domečku skrytém! 🎁';
  }
  delete mapa[2]; // den bez nápovědy
  return { otevrenoDo, napovedy: mapa };
}

const KLIC_NAPOVEDY = 'okenka-napovedy';

function spustNapovedy(config, modal, predem) {
  const stavEl = document.getElementById('stav');
  const test = parametry.has('den');

  // Stav nápověd: co už server vydal (cache obsahuje jen dříve vydané, tedy veřejné nápovědy)
  let data = null;
  let nacita = false;
  let chyba = false;
  let posledniNacteni = 0;
  let otevreny = null; // den, jehož nápověda je právě v modalu

  if (!test && !nahledKlic) {
    try {
      const ulozene = JSON.parse(localStorage.getItem(KLIC_NAPOVEDY));
      if (ulozene && ulozene.apiUrl === config.apiUrl) data = ulozene;
    } catch (_) {}
  }

  const textNapovedy = (n) => {
    if (data && data.napovedy[n]) return { text: data.napovedy[n] };
    if (data && n <= data.otevrenoDo && !nacita) return { info: 'Nápověda bude doplněna – zkuste to prosím později.' };
    if (nacita) return { info: 'Načítám nápovědu…' };
    if (chyba) return { info: 'Nápovědu se nepodařilo načíst. Zkontrolujte připojení a zkuste stránku obnovit.' };
    return { info: `Okénko se odemyká v ${config.odemceniNapovedy} – zkuste to prosím za chvíli.` };
  };

  const otevriNapovedu = (n) => {
    otevreny = n;
    modal.ukazNapovedu(n, textNapovedy(n));
    // Chybějící nápověda (pozdě doplněná / hodiny napřed) → zkusit znovu, nejvýš jednou za 30 s
    if (!data?.napovedy[n] && Date.now() - posledniNacteni > 30000) nacti();
  };
  modal.priZavreni(() => { otevreny = null; });

  async function nacti(prvni) {
    if (!config.apiUrl && !test) return;
    nacita = true;
    chyba = false;
    if (otevreny) modal.aktualizujNapovedu(otevreny, textNapovedy(otevreny));
    try {
      if (test) data = testovaciNapovedy(aktualniStav(config).otevrenoDo);
      else {
        const url = config.apiUrl + '?napovedy=1' + (nahledKlic ? `&nahled=${encodeURIComponent(nahledKlic)}` : '');
        data = await (prvni && predem ? predem : fetch(url).then((o) => o.json()));
        if (!data || typeof data.napovedy !== 'object') throw new Error('Neplatná odpověď');
        if (nahledKlic) {
          // Špatný klíč → server vrátil jen běžně odemčené nápovědy
          if (!data.nahled) stavEl.textContent = 'Náhledový klíč neplatí (nebo je náhled vypnutý) – vidíte jen to, co veřejnost.';
        } else {
          // Do cache jen běžná (veřejná) odpověď, nikdy náhled
          try {
            localStorage.setItem(KLIC_NAPOVEDY, JSON.stringify({ apiUrl: config.apiUrl, ...data }));
          } catch (_) {}
        }
      }
    } catch (e) {
      console.error(e);
      chyba = true;
    } finally {
      nacita = false;
      posledniNacteni = Date.now();
      if (otevreny) modal.aktualizujNapovedu(otevreny, textNapovedy(otevreny));
    }
  }

  const obnov = () => {
    const stav = aktualniStav(config);
    stavEl.textContent = textStavu(stav, config);
    vykresliNapovedy(config, stav, otevriNapovedu);
    return stav;
  };
  let stav = obnov();
  if (stav.otevrenoDo > 0 || test) nacti(true);

  // Když stránka zůstane otevřená přes čas odemčení, okénko se odemkne samo a nápovědy se načtou znovu
  setInterval(() => {
    const novy = aktualniStav(config);
    if (novy.otevrenoDo !== stav.otevrenoDo || novy.dnes !== stav.dnes) {
      stav = obnov();
      if (stav.otevrenoDo > 0) nacti();
    }
  }, 60 * 1000);

  document.getElementById('otevrit-dnesni').addEventListener('click', () => {
    if (stav.otevrenoDo > 0) otevriNapovedu(stav.otevrenoDo);
    else document.getElementById('okenka').scrollIntoView({ behavior: 'smooth' });
  });
}

// ---------- Režim přihlašování ----------

// Komunikace s Apps Scriptem. Bez `apiUrl` běží simulace v localStorage (jen pro vývoj).
function vytvorApi(apiUrl, predem) {
  if (apiUrl) {
    return {
      async stavy() {
        if (predem) {
          const vysledek = predem;
          predem = null;
          return vysledek;
        }
        const odpoved = await fetch(apiUrl);
        return odpoved.json();
      },
      async zamluvit(data) {
        // text/plain = „jednoduchý“ požadavek bez CORS preflightu, který Apps Script neumí
        const odpoved = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(data),
        });
        return odpoved.json();
      },
    };
  }

  const pruh = document.createElement('div');
  pruh.className = 'testovaci-pruh';
  pruh.textContent = 'Testovací režim – rezervace se ukládají jen v tomto prohlížeči';
  document.body.append(pruh);

  const KLIC = 'okenka-simulace';
  const nacti = () => {
    try {
      return JSON.parse(localStorage.getItem(KLIC)) || { obsazene: [3, 7, 12], uzamcene: [24] };
    } catch (_) {
      return { obsazene: [3, 7, 12], uzamcene: [24] };
    }
  };
  const pockej = () => new Promise((r) => setTimeout(r, 700));

  return {
    async stavy() {
      await pockej();
      return nacti();
    },
    async zamluvit(data) {
      await pockej();
      const stav = nacti();
      if (stav.obsazene.includes(data.den) || stav.uzamcene.includes(data.den)) {
        return { ok: false, chyba: 'obsazeno', ...stav };
      }
      stav.obsazene.push(data.den);
      try {
        localStorage.setItem(KLIC, JSON.stringify(stav));
      } catch (_) {}
      console.info('Simulovaná rezervace', data);
      return { ok: true, ...stav };
    },
  };
}

function denVTydnu(config, n, format = 'short') {
  return new Date(config.rok, 11, n).toLocaleDateString('cs-CZ', { weekday: format });
}

function terminNapovedy(config, n) {
  return new Date(config.rok, 11, n - config.napovedaDniPredem).toLocaleDateString('cs-CZ', {
    day: 'numeric',
    month: 'long',
  });
}

function vykresliPrihlasovani(config, stavy, modal, spusteno = true) {
  const kontejner = document.getElementById('okna');
  kontejner.replaceChildren();
  const zamek =
    '<svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

  for (let n = 1; n <= 24; n++) {
    const { bunka, tlacitko, datum } = vytvorOkno(n);
    datum.textContent = `${denVTydnu(config, n)} ${n}. 12.`;

    if (!spusteno) {
      tlacitko.disabled = true;
      tlacitko.classList.add('uzamcene');
      tlacitko.setAttribute('aria-label', `Okénko ${n} – přihlašování zatím není spuštěné`);
      tlacitko.insertAdjacentHTML('beforeend', `<span class="okno-stitek">${zamek}Brzy</span>`);
    } else if (!stavy) {
      tlacitko.disabled = true;
      tlacitko.classList.add('nacita');
      tlacitko.setAttribute('aria-label', `Okénko ${n} – načítám`);
      tlacitko.style.setProperty('--i', n);
      tlacitko.insertAdjacentHTML('beforeend', '<span class="okno-trpyt" aria-hidden="true"></span><span class="okno-stitek">Načítám</span>');
    } else if (stavy.uzamcene.includes(n)) {
      tlacitko.disabled = true;
      tlacitko.classList.add('uzamcene');
      tlacitko.setAttribute('aria-label', `Okénko ${n} – uzamčeno`);
      tlacitko.insertAdjacentHTML('beforeend', `<span class="okno-stitek">${zamek}Uzamčeno</span>`);
    } else if (stavy.obsazene.includes(n)) {
      tlacitko.disabled = true;
      tlacitko.classList.add('obsazene');
      tlacitko.setAttribute('aria-label', `Okénko ${n} – obsazeno`);
      tlacitko.insertAdjacentHTML('beforeend', '<span class="okno-stitek">Obsazeno</span>');
    } else {
      tlacitko.classList.add('volne');
      tlacitko.setAttribute('aria-haspopup', 'dialog');
      tlacitko.setAttribute('aria-label', `Zamluvit okénko ${n}`);
      tlacitko.insertAdjacentHTML('beforeend', '<span class="okno-stitek">Zamluvit</span>');
      tlacitko.addEventListener('click', () => modal.ukazFormular(n));
    }

    kontejner.append(bunka);
  }
}

// Poslední známý stav obsazenosti – při další návštěvě se okénka zobrazí hned
const KLIC_STAVY = 'okenka-stavy';

function nactiUlozeneStavy(apiUrl) {
  try {
    const ulozene = JSON.parse(localStorage.getItem(KLIC_STAVY));
    return ulozene && ulozene.apiUrl === apiUrl ? ulozene : null;
  } catch (_) {
    return null;
  }
}

function ulozStavy(apiUrl, stavy) {
  try {
    localStorage.setItem(KLIC_STAVY, JSON.stringify({ apiUrl, obsazene: stavy.obsazene, uzamcene: stavy.uzamcene }));
  } catch (_) {}
}

// „2026-11-17T10:00“ → „v úterý 17. listopadu v 10:00“
function textSpusteni(text) {
  const cas = window.casVPraze(text);
  const format = (volby) => new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', ...volby }).format(cas);
  const den = {
    pondělí: 'v pondělí', úterý: 'v úterý', středa: 've středu', čtvrtek: 've čtvrtek',
    pátek: 'v pátek', sobota: 'v sobotu', neděle: 'v neděli',
  }[format({ weekday: 'long' })];
  return `${den} ${format({ day: 'numeric', month: 'long' })} v ${format({ hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })}`;
}

function spustPrihlasovani(config, modal, predem) {
  const api = vytvorApi(config.apiUrl, predem);
  const stavEl = document.getElementById('stav');
  const spinner = '<span class="spinner" aria-hidden="true"></span>';

  const zobraz = (stavy) => {
    const zamluveno = stavy.obsazene.length + stavy.uzamcene.length;
    const volnych = 24 - zamluveno;
    stavEl.textContent = volnych > 0
      ? `${volnych} ${volnych === 1 ? 'volné okénko' : volnych < 5 ? 'volná okénka' : 'volných okének'} · vyberte si den, kdy okno poprvé rozsvítíte`
      : 'Všechna okénka jsou obsazená – děkujeme!';
    document.getElementById('zamluveno').textContent = zamluveno;
    document.getElementById('zaplnenost-vypln').style.width = `${(zamluveno / 24) * 100}%`;
    document.getElementById('zaplnenost').hidden = false;
    vykresliPrihlasovani(config, stavy, modal);
    if (config.apiUrl) ulozStavy(config.apiUrl, stavy);
  };

  // Dokud není přihlašování spuštěné, jsou všechna okénka zavřená a tabulka se vůbec nevolá.
  // Otevřená stránka se v čase spuštění odemkne sama (kontrola každých 15 s).
  if (!window.jeSpusteno(config)) {
    const termin = config.prihlasovaniOd ? textSpusteni(config.prihlasovaniOd) : null;
    vykresliPrihlasovani(config, null, modal, false);
    stavEl.textContent = termin
      ? `Přihlašování spustíme ${termin} – pak si budete moct vybrat okénko.`
      : 'Přihlašování zatím není spuštěné – okénka brzy odemkneme. Zkuste to prosím později.';
    if (termin) document.getElementById('termin-spusteni').textContent = termin;
    if (config.prihlasovaniOd) {
      const kontrola = setInterval(() => {
        if (!window.jeSpusteno(config)) return;
        clearInterval(kontrola);
        document.body.dataset.spusteno = 'ano';
        spustPrihlasovani(config, modal, null);
      }, 15000);
    }
    return;
  }

  const ulozene = config.apiUrl ? nactiUlozeneStavy(config.apiUrl) : null;
  if (ulozene) {
    vykresliPrihlasovani(config, ulozene, modal);
    stavEl.innerHTML = `${spinner}Ověřuji aktuální obsazenost…`;
  } else {
    vykresliPrihlasovani(config, null, modal);
    stavEl.innerHTML = `${spinner}Načítám volná okénka…`;
  }

  (async () => {
    try {
      zobraz(await api.stavy());
    } catch (chyba) {
      console.error(chyba);
      stavEl.textContent = ulozene
        ? 'Aktuální obsazenost se nepodařilo ověřit – zobrazený stav nemusí být úplně aktuální.'
        : 'Obsazenost se nepodařilo načíst. Zkuste stránku obnovit.';
    }
  })();

  modal.priOdeslani(async (data) => {
    let vysledek;
    try {
      vysledek = await api.zamluvit(data);
    } catch (chyba) {
      console.error(chyba);
      return { ok: false, chyba: 'sit' };
    }
    if (vysledek.obsazene) zobraz(vysledek);
    return vysledek;
  });
}

// ---------- Modal ----------

function pripravModal(config) {
  const modal = document.getElementById('modal');
  const karta = modal.querySelector('.m-karta');
  const formular = document.getElementById('formular');
  const chybaEl = document.getElementById('formular-chyba');
  const odeslatEl = document.getElementById('formular-odeslat');
  let aktualniDen = null;
  let odeslat = null;

  modal.querySelectorAll('[data-zavrit]').forEach((b) => b.addEventListener('click', () => modal.close()));
  // Kliknutí mimo kartu (na pozadí) modal zavře
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.close();
  });

  const ukazSekci = (nazev) => {
    for (const sekce of modal.querySelectorAll('[data-sekce]')) {
      const aktivni = sekce.dataset.sekce === nazev;
      sekce.classList.toggle('aktivni', aktivni);
      if (aktivni) modal.setAttribute('aria-labelledby', sekce.querySelector('[data-nadpis]').id);
    }
    karta.classList.toggle('formularovy', nazev !== 'napoveda');
  };

  const otevri = (n, datum) => {
    document.getElementById('modal-cislo').textContent = n;
    const datumEl = document.getElementById('modal-datum');
    datumEl.textContent = datum;
    datumEl.hidden = !datum;
    // Restart animace otevírání
    modal.classList.remove('otevira');
    void modal.offsetWidth;
    modal.classList.add('otevira');
    modal.showModal();
  };

  // obsah = { text } (skutečná nápověda) nebo { info } (hláška)
  const vyplnNapovedu = (obsah) => {
    const el = document.getElementById('modal-napoveda');
    // Bez uvozovek – i kdyby je někdo napsal přímo do tabulky
    const text = obsah.text ? obsah.text.trim().replace(/^["„“”']+|["„“”']+$/g, '').trim() : '';
    el.textContent = text || obsah.info;
    el.classList.toggle('info', !obsah.text);
    el.classList.toggle('dlouha', Boolean(obsah.text) && (obsah.text.length > 110 || obsah.text.includes('\n')));
  };

  const ukazChybu = (text) => {
    chybaEl.textContent = text;
    chybaEl.hidden = !text;
  };

  formular.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!odeslat || odeslatEl.disabled) return;

    const pole = new FormData(formular);
    const data = { den: aktualniDen };
    for (const nazev of ['email', 'telefon', 'cp', 'napoveda']) data[nazev] = String(pole.get(nazev) || '').trim();

    ukazChybu('');
    odeslatEl.disabled = true;
    odeslatEl.textContent = 'Ukládám…';
    const vysledek = await odeslat(data);
    odeslatEl.textContent = 'Zamluvit okénko';

    if (vysledek.ok) {
      const zamluveno = `Okénko č. ${aktualniDen} (${denVTydnu(config, aktualniDen, 'long')} ${datumText(aktualniDen)}) je zamluvené na ${data.email}. Okno poprvé rozsviťte v ${config.hodinaRozsviceni}:00 a pak ho nechte svítit každý večer až do 24. prosince.`;
      document.getElementById('hotovo-text').textContent = data.napoveda
        ? `${zamluveno} Nápovědu máme. Děkujeme a těšíme se na vaše okno!`
        : `${zamluveno} Nezapomeňte poslat nápovědu nejpozději ${terminNapovedy(config, aktualniDen)} na ${config.kontaktEmail}.`;
      formular.reset();
      odeslatEl.disabled = false;
      ukazSekci('hotovo');
    } else if (vysledek.chyba === 'obsazeno') {
      ukazChybu('Tohle okénko si mezitím zamluvil někdo jiný. Zavřete prosím okno a vyberte jiný volný den.');
    } else if (vysledek.chyba === 'neplatna-data') {
      odeslatEl.disabled = false;
      ukazChybu('Zkontrolujte prosím zadaný e-mail.');
    } else {
      odeslatEl.disabled = false;
      ukazChybu('Rezervaci se nepodařilo odeslat. Zkontrolujte připojení a zkuste to znovu.');
    }
  });

  return {
    ukazNapovedu(n, obsah) {
      aktualniDen = n;
      vyplnNapovedu(obsah);
      ukazSekci('napoveda');
      otevri(n, '');
    },
    aktualizujNapovedu(n, obsah) {
      if (modal.open && aktualniDen === n) vyplnNapovedu(obsah);
    },
    priZavreni(fn) {
      modal.addEventListener('close', fn);
    },
    ukazFormular(n) {
      aktualniDen = n;
      ukazChybu('');
      odeslatEl.disabled = false;
      document.getElementById('termin-napovedy').textContent = terminNapovedy(config, n);
      ukazSekci('formular');
      otevri(n, `${denVTydnu(config, n, 'long')} ${datumText(n)} · poprvé rozsvítit v ${config.hodinaRozsviceni}:00`);
    },
    priOdeslani(fn) {
      odeslat = fn;
    },
  };
}

// ---------- Start ----------

async function start() {
  let config;
  let predemStavy = null;
  let predemNapovedy = null;
  try {
    ({ config, stavy: predemStavy, napovedy: predemNapovedy } = await window.predNacteni);
  } catch (chyba) {
    document.getElementById('stav').textContent = 'Okénka se nepodařilo načíst. Zkuste stránku obnovit.';
    console.error(chyba);
    return;
  }

  const rezim = parametry.get('rezim') || config.rezim;
  document.body.dataset.rezim = rezim;
  document.body.dataset.spusteno = window.jeSpusteno(config) ? 'ano' : 'ne';
  for (const el of document.querySelectorAll('[data-pole]')) el.textContent = config[el.dataset.pole] ?? '';

  const modal = pripravModal(config);
  if (rezim === 'prihlasovani') spustPrihlasovani(config, modal, predemStavy);
  else spustNapovedy(config, modal, predemNapovedy);
}

start();
