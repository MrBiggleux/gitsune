import type { Messages } from '../../index';

export const stats: Messages['stats'] = {
  title: 'Statistika',
  toolbarTitle: 'Statistika repozitorijuma: autori, aktivnost, fajlovi',
  back: 'Nazad na graf',
  refresh: 'Osveži',
  periods: {
    month: '30 dana',
    quarter: '90 dana',
    year: '1 godina',
    all: 'Sve',
  },
  scope: {
    head: 'Trenutna grana',
    all: 'Sve grane',
  },
  kpi: {
    commits: 'Komiti',
    authors: 'Autori',
    activeDays: 'Aktivni dani',
    lines: 'Izmenjene linije',
    merges: {
      one: 'od toga {count} merge',
      few: 'od toga {count} merge-a',
      other: 'od toga {count} merge-ova',
    },
    since: 'od {date}',
    perDay: '{value} komita po aktivnom danu',
  },
  calendar: {
    title: 'Aktivnost',
    day: '{date}: {commits}',
    none: 'nema komita',
    less: 'Manje',
    more: 'Više',
  },
  timeline: {
    day: 'Komiti po danu',
    week: 'Komiti po nedelji',
    month: 'Komiti po mesecu',
    dayTip: '{date}: {commits}',
    weekTip: 'Nedelja od {date}: {commits}',
    monthTip: '{date}: {commits}',
  },
  authors: {
    title: 'Autori',
    author: 'Autor',
    commits: 'Komiti',
    lines: 'Linije',
    period: 'Aktivnost',
    showAll: {
      one: 'Prikaži još {count} autora',
      few: 'Prikaži još {count} autora',
      other: 'Prikaži još {count} autora',
    },
    showLess: 'Prikaži manje',
  },
  punch: {
    title: 'Radno vreme',
    subtitle: 'Dan i sat komita, u vremenskoj zoni autora',
    cell: '{day}, {hour} h: {commits}',
  },
  files: {
    title: 'Najčešće menjani fajlovi',
    commits: { one: '{count} komit', few: '{count} komita', other: '{count} komita' },
  },
  types: {
    title: 'Linije po tipu fajla',
  },
  empty: 'Nema komita u ovom periodu.',
  truncated: 'Linije su brojane na {count} najnovijih komita (bez merge-ova).',
  computed: 'Izračunato za {ms} ms',
  failed: 'Statistika nije dostupna',
};
