import type { Messages } from '../../index';

/** Podešavanja › Prenos: izvoz i uvoz podešavanja (prelazak na drugi računar). */
export const transfer: Messages['transfer'] = {
  section: 'Prenos',
  lead: 'Ponesite podešavanja na drugi računar: jedan fajl sadrži vaše postavke, naloge, repozitorijume i njihovu organizaciju. Pri uvozu Gitsune prilagođava putanje i nudi da ponovo klonira repozitorijume koji nedostaju.',
  secrets:
    'Nijedna tajna se ne izvozi: tokeni, lozinke ključeva i API ključevi ostaju u sistemskom privesku ključeva i unose se ponovo posle uvoza.',
  parts: {
    preferences: {
      title: 'Postavke',
      desc: 'Izgled, jezik, Git, AI, pravopis, linkovi tiketa, raspored panela.',
    },
    accounts: {
      title: 'Nalozi',
      desc: 'Hostovi, korisnička imena i nalozi izabrani po repozitorijumu, bez tokena.',
    },
    workspace: {
      title: 'Radni prostor',
      desc: 'Poznati repozitorijumi i njihovi remote-ovi, kartice i grupe, nazivi, oznake, radni prostori.',
    },
    repoSettings: {
      title: 'Podešavanja repozitorijuma',
      desc: 'Podešavanja svakog repozitorijuma, zajednička pravila i pravila radnih prostora.',
    },
    hooks: {
      title: 'Hook-ovi i izvori',
      desc: 'Globalni hook-ovi (sa skriptama) i deljeni izvori.',
    },
  },
  counts: {
    preferences: {
      one: '{count} podešavanje',
      few: '{count} podešavanja',
      other: '{count} podešavanja',
    },
    accounts: { one: '{count} nalog', few: '{count} naloga', other: '{count} naloga' },
    workspace: {
      one: '{count} repozitorijum',
      few: '{count} repozitorijuma',
      other: '{count} repozitorijuma',
    },
    repoSettings: {
      one: '{count} nivo pravila',
      few: '{count} nivoa pravila',
      other: '{count} nivoa pravila',
    },
    hooks: {
      one: '{count} hook ili izvor',
      few: '{count} hook-a ili izvora',
      other: '{count} hook-ova ili izvora',
    },
  },
  exportTitle: 'Izvoz',
  exportDesc: 'Izaberite šta fajl sadrži.',
  export: 'Izvezi…',
  exporting: 'Izvoz…',
  exportDialog: 'Izvoz podešavanja Gitsune-a',
  exported: 'Podešavanja izvezena',
  exportFailed: 'Izvoz podešavanja nije uspeo',
  importTitle: 'Uvoz',
  importDesc:
    'Nalozi, repozitorijumi, oznake i radni prostori dodaju se postojećim na ovom računaru; uvezene postavke i podešavanja zamenjuju trenutne.',
  choose: 'Izaberi fajl…',
  importDialog: 'Uvoz podešavanja Gitsune-a',
  readFailed: 'Čitanje fajla nije uspelo',
  invalid: 'Ovaj fajl nije izvoz podešavanja Gitsune-a.',
  newer: 'Ovaj fajl potiče iz novije verzije Gitsune-a: ažurirajte Gitsune da biste ga uvezli.',
  origin: 'Izvezeno {date} · {platform} · Gitsune {version}',
  platforms: { windows: 'Windows', macos: 'macOS', linux: 'Linux' },
  folders: 'Fascikle',
  foldersDesc:
    'Gde se na ovom računaru nalaze fascikle sa drugog: svaka putanja se prepisuje prema najpreciznijoj fascikli.',
  home: 'Lična fascikla',
  runnable: {
    title: 'Proverite pre uvoza',
    desc: 'Ova datoteka instalira kod ili programe koje će Gitsune pokretati. Uvezite je samo ako dolazi od osobe od poverenja.',
    hook: 'Globalni hook',
    hooksDir: 'Fascikla hookova',
    source: 'Deljeni izvor',
    terminal: 'Komanda terminala',
    mergeTool: 'Alat za spajanje',
    aiUrl: 'Adresa lokalnog AI-ja',
    aiCompatibleUrl: 'AI pristupna tačka kompatibilna sa OpenAI',
    signing: 'Program za potpisivanje',
    showScript: 'Prikaži skriptu',
    confirm: 'Proverio sam ove stavke',
  },
  importAction: 'Uvezi',
  importing: 'Uvoz…',
  cancel: 'Otkaži',
  imported: 'Podešavanja uvezena',
  report: {
    title: 'Uvoz završen',
    accountsAdded: {
      one: 'Dodat {count} nalog: unesite njegov token u Podešavanja › Nalozi.',
      few: 'Dodata {count} naloga: unesite njihove tokene u Podešavanja › Nalozi.',
      other: 'Dodato {count} naloga: unesite njihove tokene u Podešavanja › Nalozi.',
    },
    accountsKept: {
      one: '{count} nalog već postoji',
      few: '{count} naloga već postoje',
      other: '{count} naloga već postoji',
    },
    repoSettings: {
      one: 'Primenjena podešavanja {count} repozitorijuma',
      few: 'Primenjena podešavanja {count} repozitorijuma',
      other: 'Primenjena podešavanja {count} repozitorijuma',
    },
    sources: {
      one: 'Dodat {count} deljeni izvor',
      few: 'Dodata {count} deljena izvora',
      other: 'Dodato {count} deljenih izvora',
    },
    hooks: {
      one: 'Upisan {count} globalni hook',
      few: 'Upisana {count} globalna hook-a',
      other: 'Upisano {count} globalnih hook-ova',
    },
    skipped: 'Izostavljeno (specifično za drugi sistem): {items}.',
    skippedItems: {
      mergeTool: 'alat za spajanje',
      terminalCommand: 'komanda terminala',
      terminalProfile: 'izabrani terminal',
      scriptProfiles: 'terminali skripti',
    },
    openAccounts: 'Otvori naloge',
    errors: 'Nije uvezeno',
    missingTitle: 'Repozitorijumi kojih nema na ovom računaru',
    missingDesc:
      'Gitsune može ponovo da ih klonira sa njihovog remote-a, na novu lokaciju, i vrati njihova podešavanja i kartice.',
    clone: {
      one: 'Kloniraj {count} repozitorijum',
      few: 'Kloniraj {count} repozitorijuma',
      other: 'Kloniraj {count} repozitorijuma',
    },
    cloning: 'Kloniranje…',
    cloned: {
      one: 'Kloniran {count} repozitorijum',
      few: 'Klonirana {count} repozitorijuma',
      other: 'Klonirano {count} repozitorijuma',
    },
    allPresent: 'Svi repozitorijumi postoje na ovom računaru.',
  },
};
