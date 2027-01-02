import type { Messages } from '../../index';

export const links: Messages['links'] = {
  title: 'Linkovi i tiketi',
  auto: 'Reference hostinga',
  autoDesc:
    'GitHub: #12, GH-12, vlasnik/repo#12 · GitLab: #12, !34 · Azure DevOps: AB#12, !34 · Bitbucket: #12. Veb adrese su uvek klikabilne.',
  trackers: 'Pravila za praćenje tiketa',
  trackersDesc:
    'Regularni izraz pronalazi referencu; URL tiketa koristi njegove grupe ($1, $2…). Opseg ograničava pravilo na repozitorijume čija putanja ili URL remote-a sadrži taj tekst.',
  enabled: 'Uključeno',
  name: 'Naziv (Jira, Linear…)',
  pattern: 'Šablon',
  url: 'URL tiketa',
  scope: 'Opseg',
  scopePlaceholder: 'Svi repozitorijumi (ili: contoso, ~/posao…)',
  invalid: 'Neispravan regularni izraz.',
  add: 'Dodaj pravilo',
  deleteTitle: 'Obrisati pravilo „{name}“?',
  deleteMessage: 'Njegove reference više neće postajati linkovi.',
  unnamed: 'bez naziva',
  presets: 'Šabloni…',
  test: 'Proba',
  sampleText: 'PROJ-42: ispravlja proračun (vidi https://primer.rs/doc)',
  deep: {
    invalidTitle: 'Link gitsune:// je odbijen',
    invalid: {
      repo: 'Repozitorijum mora biti apsolutna putanja lokalnog foldera.',
      path: 'Neispravna putanja fajla: relativna u odnosu na repozitorijum, bez „..”.',
      sha: 'Neispravan identifikator commita.',
      line: 'Neispravan broj linije.',
      name: 'Neispravno ime grane.',
      message: 'Poruka commita je prazna ili predugačka.',
      folder: 'Fascikla mora biti apsolutna putanja.',
      command: 'Nepoznata komanda.',
      network:
        'Gitsune još ne poznaje ovaj mrežni folder: prvo ga otvorite iz Gitsunea (Otvori repozitorijum).',
    },
    openTitle: 'Otvoriti ovaj repozitorijum?',
    openMessage:
      'Link iz druge aplikacije ili sa veb-stranice traži otvaranje „{path}”, koji Gitsune još ne poznaje. Otvaranje repozitorijuma čita njegovu konfiguraciju i može pokrenuti njegove hookove: prihvatite samo ako verujete ovom folderu.',
    open: 'Otvori',
    workspaceMissing: 'Ovaj radni prostor više nije u Gitsuneu',
    branchCurrent: 'Već ste na grani {name}',
    branchMissing: 'Grana {name} ne postoji',
    switchTitle: 'Preći na granu {name}?',
    switchMessage: 'Link iz druge aplikacije traži checkout grane {name}.',
    switch: 'Pređi',
    replaceTitle: 'Zameniti poruku commita?',
    replaceMessage:
      'Link iz druge aplikacije predlaže poruku. Trenutni nacrt („{message}”) biće zamenjen.',
    replace: 'Zameni',
  },
};
