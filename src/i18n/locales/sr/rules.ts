import type { Messages } from '../../index';

export const rules: Messages['rules'] = {
  description:
    'Pravila koja deli više repozitorijuma: zajednički proces (zaštićene i skrivene grane, konvencija poruka…) definisan jednom. Liste se sabiraju od nivoa do nivoa; za pojedinačnu vrednost važi najprecizniji nivo (repozitorijum, pa radni prostor, pa zajednički).',
  level: 'Nivo',
  common: 'Svi repozitorijumi (zajednički)',
  commonDesc:
    'Važe za sve repozitorijume. Čuvaju se u fajlu Gitsune-a koji vaša globalna Git konfiguracija uključuje (include u ~/.gitconfig): git ih takođe čita.',
  workspaceDesc:
    'Dodaju se zajedničkim pravilima za repozitorijume u {path}. Čuvaju se u fajlu Gitsune-a koji Git uključuje za ovaj folder (includeIf u ~/.gitconfig).',
  noWorkspace:
    'Dodajte radni prostor (Podešavanja › Git) da biste definisali pravila za repozitorijume jednog foldera.',
  levelCommon: 'zajedničko',
  levelWorkspace: 'prostor: {name}',
  inheritedValue: 'Nasleđeno: {value} ({level})',
  inheritedChip: 'Nasleđeno ({level}): menja se na tom nivou',
  noInheritedConvention: 'Nema nasleđene konvencije.',
  blocking: 'blokirajuća',
  repoInherits: 'Ovaj repozitorijum primenjuje i zajednička pravila.',
  repoInheritsWorkspace:
    'Ovaj repozitorijum primenjuje i zajednička pravila i pravila radnog prostora „{name}”.',
  repoAlone:
    'Ovaj repozitorijum primenjuje samo sopstvena pravila: zajednička pravila i pravila radnog prostora se zanemaruju.',
  apply: 'Primeni zajednička pravila i pravila radnog prostora',
  editCommon: 'Zajednička pravila…',
  editWorkspace: 'Pravila za „{name}”…',
  ownLanguages: 'Nametni jezike',
  workspaceRules: 'Pravila…',
  workspaceRulesTitle: 'Pravila za repozitorijume ovog radnog prostora',
  saveFailed: 'Nije moguće sačuvati pravila',
  removeFailed: 'Nije moguće ukloniti pravila radnog prostora',
  scope: {
    repo: 'ovaj repozitorijum',
    workspace: 'repozitorijume ovog radnog prostora',
    common: 'sve repozitorijume',
  },
};
