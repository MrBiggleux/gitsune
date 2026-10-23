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
};
