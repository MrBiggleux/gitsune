import type { Messages } from '../../index';

export const spell: Messages['spell'] = {
  title: 'Pravopis',
  enabled: 'Proveravaj pravopis',
  enabledDesc:
    'Podvlači nepoznate reči u poruci commita. Kod (`…`), URL adrese, putanje, identifikatori i reference tiketa se ignorišu. Sve ostaje na računaru.',
  languages: 'Jezici za proveru',
  repoLanguages: 'Jezici ovog repozitorijuma',
  languagesDesc: 'Reč se prihvata ako postoji u bilo kom od izabranih jezika.',
  dictionary: 'Lični rečnik',
  dictionaryDesc: 'Reči koje se uvek prihvataju (nazivi projekata, žargon…).',
  dictionaryEmpty: 'Još nema reči: desni klik na podvučenu reč, „Dodaj u rečnik”.',
  addPlaceholder: 'Dodaj reč…',
  add: 'Dodaj',
  remove: 'Ukloni {word}',
  addWord: 'Dodaj u rečnik',
  ignore: 'Ignoriši',
  noSuggestion: 'Nema predloga',
  enable: 'Uključi proveru pravopisa',
  disable: 'Isključi proveru pravopisa',
  button: 'Pravopis: jezici za proveru',
};
