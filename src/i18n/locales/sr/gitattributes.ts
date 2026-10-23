import type { Messages } from '../../index';

export const gitattributes: Messages['gitattributes'] = {
  desc: 'Krajevi redova, binarni fajlovi, LFS, diff i spajanje po tipu fajla. Fajl se menja na disku, bez commita: izmena .gitattributes pojaviće se u tekućim izmenama.',
  targetHints: {
    gitattributes: 'U korenu repozitorijuma, deli se sa drugima (za commit).',
    info: 'Lokalno za ovu kopiju repozitorijuma, nikad se ne deli; ima prednost nad .gitattributes.',
  },
  templates: {
    auto: 'Normalizovani krajevi redova (text=auto)',
    unix: 'Unix skripte u LF',
    windows: 'Windows skripte u CRLF',
    dotnet: '.NET / C#',
    web: 'Web (TypeScript, CSS, HTML, Markdown)',
    images: 'Binarne slike i PDF',
    lfs: 'Veliki fajlovi u Git LFS-u',
    generated: 'Generisani fajlovi (bez diffa)',
    union: 'CHANGELOG spojen unijom',
    export: 'Isključeno iz arhiva (export-ignore)',
  },
  line: 'red {line}',
  problems: {
    negative: 'Negativni obrasci (!) nisu dozvoljeni u .gitattributes: Git zanemaruje red.',
    directory:
      'Obrazac foldera (/ na kraju) ne obuhvata nijedan fajl: ne primenjuje se na njegov sadržaj.',
    noAttributes: 'Obrazac bez atributa: red nema efekta.',
    quoted: 'Obrazac pod navodnicima: ne procenjuje se u pregledu.',
    fix: 'Zameni sa {pattern}',
  },
  preview: {
    title: 'Pravila i obuhvaćeni fajlovi',
    tracked: {
      one: '{count} praćeni fajl',
      few: '{count} praćena fajla',
      other: '{count} praćenih fajlova',
    },
    noRules: 'Nema pravila: dodajte ih ili krenite od šablona.',
    none: 'nijedan fajl',
    more: { one: '… i još {count}', other: '… i još {count}' },
  },
  probe: {
    placeholder: 'Testiraj putanju: src/app.tsx',
    none: 'Nema atributa za ovu putanju.',
    fromLine: 'Red {line}',
    fromMacro: 'Red {line}, preko makroa {macro}',
  },
  renormalize: {
    action: 'Renormalizuj',
    hint: 'Ponovo indeksira praćene fajlove po važećim pravilima (git add --renormalize .)',
    title: 'Renormalizovati praćene fajlove?',
    message:
      'Svaki praćeni fajl se ponovo čita i indeksira po sačuvanim atributima (krajevi redova, LFS…), kao „git add --renormalize .“. Fajlovi čiji se indeksirani sadržaj promeni pojaviće se u indeksiranim izmenama, za commit. Tekuće izmene tih fajlova se takođe indeksiraju.',
    confirm: 'Renormalizuj',
    banner:
      'Pravila za krajeve redova ili filtere su promenjena: renormalizujte da biste ih primenili na već praćene fajlove.',
    later: 'Kasnije',
    done: {
      one: '{count} fajl renormalizovan: za commit',
      few: '{count} fajla renormalizovana: za commit',
      other: '{count} fajlova renormalizovano: za commit',
    },
    nothing: 'Praćeni fajlovi već poštuju pravila',
    failed: 'Renormalizacija nije uspela',
  },
  confirmLeave: 'Atributi imaju nesačuvane izmene.',
};
