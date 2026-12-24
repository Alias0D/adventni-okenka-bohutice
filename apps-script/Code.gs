// Adventní okénka Bohutice – backend pro rezervace okének (Google Apps Script)
//
// List „Rezervace“: řádek 1 = hlavička, řádky 2–25 = dny 1–24.
// Stav okénka určuje sloupec B (E-mail):
//   prázdný      → volné
//   „UZAMČENO“   → uzamčené (nedá se rezervovat, např. 24. 12.)
//   cokoli jiného → obsazené (i ručně vepsané jméno = předem zabukované)
//
// GET               → { obsazene: [3, 7], uzamcene: [24] }   bez osobních údajů
// GET ?napovedy=1    → { otevrenoDo: 5, napovedy: { "1": "…", …, "5": "…" } }
//                      jen nápovědy dnů, které už jsou odemčené (podle pražského času na serveru)
// GET ?napovedy=1&nahled=KLÍČ → všechny nápovědy (náhled organizátora). KLÍČ je vlastnost skriptu
//                      NAHLED_KLIC (Nastavení projektu → Vlastnosti skriptu), aspoň 16 znaků.
//                      Smazáním vlastnosti se náhled vypne. Klíč nikdy nepatří do kódu ani na GitHub.
// POST → { den, email, telefon, cp, napoveda }  → { ok, chyba?, obsazene, uzamcene }
//        jen když je PRIHLASOVANI_OTEVRENO = true

const LIST = 'Rezervace';
const ROK = 2026;                       // rok konání (musí sedět s okenka.json)
const ODEMCENI = '12:30';               // kdy (pražského času) se nápověda odemyká – musí sedět s okenka.json
const PRIHLASOVANI_OTEVRENO = false;    // po skončení přihlašování false = nové rezervace se nepřijímají
const HLAVICKA = ['Den', 'E-mail', 'Telefon', 'Číslo popisné', 'Nápověda', 'Rezervováno'];
const UZAMCENO = 'UZAMČENO';

// Spustit jednou ručně z editoru – připraví list s 24 řádky.
function pripravit() {
  const tabulka = SpreadsheetApp.getActive();
  const list = tabulka.getSheetByName(LIST) || tabulka.insertSheet(LIST);
  if (list.getLastRow() > 0) throw new Error(`List „${LIST}“ už obsahuje data.`);

  list.getRange(1, 1, 1, HLAVICKA.length).setValues([HLAVICKA]).setFontWeight('bold');
  const radky = Array.from({ length: 24 }, (_, i) => [i + 1, i === 23 ? UZAMCENO : '', '', '', '', '']);
  list.getRange(2, 1, 24, HLAVICKA.length).setValues(radky);
  // Textový formát, aby se „+420…“ nebo „=…“ neinterpretovalo jako vzorec
  list.getRange(2, 2, 24, 4).setNumberFormat('@');
  list.getRange(2, 6, 24, 1).setNumberFormat('d. m. yyyy h:mm');
  list.setFrozenRows(1);
  list.autoResizeColumns(1, HLAVICKA.length);
}

function doGet(e) {
  if (e && e.parameter && e.parameter.napovedy) return json(napovedy(jeNahled(e.parameter.nahled)));
  return json(stavy());
}

// Kolik okének je právě odemčených. Rozhoduje výhradně čas serveru, parametry z webu se ignorují.
function otevrenoDo() {
  const [rok, mesic, den, hodina, minuta] = Utilities.formatDate(new Date(), 'Europe/Prague', 'yyyy-M-d-H-m')
    .split('-').map(Number);
  const [hOdemceni, mOdemceni] = ODEMCENI.split(':').map(Number);
  if (rok < ROK || (rok === ROK && mesic < 12)) return 0;   // před adventem
  if (rok > ROK || den > 24) return 24;                      // po Štědrém dni
  return hodina * 60 + minuta >= hOdemceni * 60 + mOdemceni ? den : den - 1;
}

// Platný náhledový klíč? Bez nastavené vlastnosti (nebo kratší než 16 znaků) je náhled vypnutý.
function jeNahled(zadany) {
  const klic = PropertiesService.getScriptProperties().getProperty('NAHLED_KLIC') || '';
  return klic.length >= 16 && String(zadany || '') === klic;
}

// Nápovědy (sloupec E) jen pro dny 1 … otevrenoDo (v náhledu všechny). Prázdné nápovědy se vynechají.
function napovedy(nahled) {
  const do_ = nahled ? 24 : otevrenoDo();
  const vysledek = {};
  if (do_ > 0) {
    const radky = list().getRange(2, 1, 24, 5).getValues();
    for (const radek of radky) {
      const den = Number(radek[0]);
      const napoveda = text(radek[4], 2000);
      if (den >= 1 && den <= do_ && napoveda) vysledek[den] = napoveda;
    }
  }
  return nahled ? { otevrenoDo: do_, nahled: true, napovedy: vysledek } : { otevrenoDo: do_, napovedy: vysledek };
}

function doPost(e) {
  if (!PRIHLASOVANI_OTEVRENO) return json({ ok: false, chyba: 'uzavreno' });

  let data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (_) {
    return json({ ok: false, chyba: 'neplatna-data' });
  }

  const den = Number(data.den);
  const email = text(data.email);
  if (!(den >= 1 && den <= 24) || !/^\S+@\S+\.\S+$/.test(email)) {
    return json({ ok: false, chyba: 'neplatna-data' });
  }

  // Zámek zajistí, že dvě současné rezervace stejného dne neprojdou obě
  const zamek = LockService.getScriptLock();
  zamek.waitLock(15000);
  try {
    const radek = list().getRange(den + 1, 2, 1, 5);
    if (text(radek.getValues()[0][0])) {
      return json({ ok: false, chyba: 'obsazeno', ...stavy() });
    }
    radek.setValues([[email, text(data.telefon), text(data.cp), text(data.napoveda, 1000), new Date()]]);
    SpreadsheetApp.flush();
    return json({ ok: true, ...stavy() });
  } finally {
    zamek.releaseLock();
  }
}

function stavy() {
  const obsazene = [];
  const uzamcene = [];
  for (const [den, email] of list().getRange(2, 1, 24, 2).getValues()) {
    const hodnota = text(email);
    if (!hodnota) continue;
    (hodnota.toUpperCase() === UZAMCENO ? uzamcene : obsazene).push(Number(den));
  }
  return { obsazene, uzamcene };
}

function list() {
  return SpreadsheetApp.getActive().getSheetByName(LIST);
}

function text(hodnota, max = 200) {
  return String(hodnota ?? '').trim().slice(0, max);
}

function json(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
