import type { Messages } from '../../index';

/** Prikaz „Agenti”: zadaci Copilot cloud agenta, Claude Code sesije. */
export const agents: Messages['agents'] = {
  title: 'Agenti',
  toolbarTitle: 'Cloud agenti: GitHub Copilot zadaci i Claude Code sesije',
  back: 'Nazad na graf',
  new: 'Novi zadatak',
  refresh: 'Osveži',
  loading: 'Učitavanje…',
  start: 'Pokreni',
  prompt: 'Zadatak',
  promptPlaceholder:
    'Opišite posao koji poveravate agentu: šta treba uraditi, gde, i kako to proveriti.',
  started: 'Zadatak je poveren GitHub Copilot-u: pojavljuje se na listi.',
  claudeStarted: 'Claude Code sesija je pokrenuta u terminalu: tamo pratite pripremu.',
  claudeDone: 'Komanda je završena: možete zatvoriti ovaj prozor.',
  startFailed: 'Pokretanje zadatka nije uspelo',
  detailFailed: 'Čitanje zadatka nije uspelo',
  states: {
    queued: 'Na čekanju',
    in_progress: 'U toku',
    completed: 'Završen',
    failed: 'Neuspeh',
    idle: 'Neaktivan',
    waiting_for_user: 'Čeka odgovor',
    timed_out: 'Isteklo vreme',
    cancelled: 'Otkazan',
  },
  copilot: {
    name: 'GitHub Copilot',
    title: 'GitHub Copilot (cloud agent)',
    unsupported:
      'Potrebni su GitHub remote i GitHub nalog u Gitsune-u (Podešavanja › Nalozi) da biste videli i poverili zadatke Copilot cloud agentu.',
    empty: 'Nema zadataka poverenih Copilot cloud agentu za ovaj repozitorijum.',
    open: 'Na GitHub-u',
    session: 'Sesija {n}',
    usage: '{amount} {unit}',
    base: 'Osnovna grana',
    model: 'Model',
    modelAuto: 'Izbor GitHub-a',
    customAgent: 'Prilagođeni agent',
    customAgentHint: 'ime (.github/agents)',
    createPr: 'Otvori pull request na kraju',
    note: 'Agent radi na GitHub-u, u svojoj grani; zadatak se računa u vašu Copilot pretplatu. API u pregledu: možda je potreban token sa preciznim dozvolama i dozvolom „Agent tasks”.',
  },
  claude: {
    name: 'Claude Code',
    title: 'Claude Code (cloud sesije)',
    note: 'Sesije pronađene u nedavnim commitovima (red „Claude-Session:”): nijedan API ih ne navodi, stanje pratite na claude.ai.',
    empty: 'Nema Claude Code sesija u nedavnim commitovima.',
    open: 'Na claude.ai',
    commits: {
      one: '{count} commit',
      few: '{count} commita',
      other: '{count} commitova',
    },
    missing:
      'Claude Code (CLI „claude”) nije pronađen: instalirajte ga i prijavite se (`claude auth login`) da biste pokrenuli cloud sesiju iz Gitsune-a.',
    startNote:
      'Gitsune otvara terminal na repozitorijumu i pokreće „claude --cloud”: sesija polazi od grane „{branch}” kakva je na GitHub-u.',
    unpushed:
      'Ova grana ima nepoguranih commitova (ili nema praćenu granu): prvo je pogurajte, inače ih sesija neće videti.',
  },
};
