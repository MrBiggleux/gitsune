import {
  ArrowLeft,
  Check,
  Copy,
  FileText,
  FolderOpen,
  Play,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { openInSystem } from '../../lib/open';
import { openLink } from '../../lib/openLink';
import {
  commandOf,
  placeholdersIn,
  profilesFor,
  type CommandShell,
} from '../../lib/readmeCommands';
import { readmeLink, repoPath } from '../../lib/readmeLinks';
import { profileLabel } from '../../lib/run';
import type { ReadmeFile } from '../../lib/types';
import { useRepos } from '../../store/repos';
import { useRun } from '../../store/run';
import { errorText, notify } from '../../store/toasts';
import { Markdown, type ImageSize } from '../Markdown';
import { Select } from '../Select';
import { Empty, Modal, Spinner } from '../ui';

const NO_RULES: never[] = [];

/** Images du dépôt déjà lues (adresse `data:`), par dépôt et chemin : un seul aller-retour. */
const images = new Map<string, Promise<string | null>>();
const imageOf = (path: string, file: string) => {
  const key = `${path}\u0000${file}`;
  let found = images.get(key);
  if (!found) {
    found = backend.repoImage(path, file).catch(() => null);
    images.set(key, found);
  }
  return found;
};

/** Lecture affichée : le fichier demandé, son contenu ou son erreur. */
type Loaded =
  | { key: string; readme: ReadmeFile | null; error: null }
  | { key: string; readme: null; error: unknown };

/**
 * README d'un dépôt rendu comme sur l'hébergeur (titres, images, badges, tableaux), ou un
 * Markdown qu'il cite (`docs/guide.md`). Les blocs de commandes (bash, PowerShell, cmd…) ont
 * un bouton Copier et un bouton Exécuter : la commande, modifiable, part dans un terminal à
 * la racine du dépôt après un dialogue natif qui en montre le texte exact. Chargée à la
 * demande, ouverte après un clonage (réglage) ou par la palette.
 */
export function ReadmeView({ path, file }: { path: string; file: string | null }) {
  const t = useT();
  const key = `${path}\u0000${file ?? ''}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reloads, setReloads] = useState(0);
  const [run, setRun] = useState<{ language: string; code: string } | null>(null);

  useEffect(() => {
    let alive = true;
    backend.readme(path, file).then(
      (readme) => alive && setLoaded({ key, readme, error: null }),
      (error: unknown) => alive && setLoaded({ key, readme: null, error }),
    );
    return () => {
      alive = false;
    };
  }, [path, file, key, reloads]);

  const current = loaded?.key === key ? loaded : null;
  const readme = current?.readme ?? null;
  const at = readme?.path ?? file ?? 'README.md';
  const setView = useRepos.getState().setView;

  // Ancre demandée par un lien (`guide.md#install`), une fois le fichier affiché.
  const [anchor, setAnchor] = useState<string | null>(null);
  useEffect(() => {
    if (!anchor || !readme) return;
    document.getElementById(`md-${anchor}`)?.scrollIntoView({ behavior: 'smooth' });
  }, [anchor, readme]);

  const openHref = (href: string) => {
    const link = readmeLink(at, href);
    if (!link) return;
    if (link.kind === 'web') return void openLink(link.url);
    if (link.kind === 'anchor') {
      document.getElementById(`md-${link.id}`)?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (link.markdown) {
      setAnchor(link.anchor);
      setView(path, { kind: 'readme', file: link.path });
    } else setView(path, { kind: 'blame', file: link.path, rev: null });
  };

  // Astuce React : fonctions stables pour le Markdown (pas de nouveau rendu des images).
  const renderImage = useMemo(
    () => (src: string, alt: string, size?: ImageSize) =>
      /^https?:/i.test(src) ? (
        /^https:/i.test(src) ? (
          <img
            className="markdown-image"
            src={src}
            alt={alt}
            width={size?.width}
            height={size?.height}
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        ) : (
          alt
        )
      ) : (
        <RepoImage path={path} file={repoPath(at, src)} alt={alt} size={size} />
      ),
    [path, at],
  );
  const codeActions = useMemo(
    () => (language: string, code: string) => (
      <CodeActions language={language} code={code} onRun={() => setRun({ language, code })} />
    ),
    [],
  );

  return (
    <div className="readme">
      {/* En-tête commun aux vues du dépôt (pull requests, issues, sécurité) : retour au
          graphe, icône et titre, fichier affiché, puis les actions. */}
      <div className="prs-header">
        <button
          type="button"
          className="icon-btn"
          title={t('readme.back')}
          onClick={() => setView(path, { kind: 'graph' })}
        >
          <ArrowLeft size={17} />
        </button>
        <FileText size={16} className="accent-icon" />
        <h3>{t('readme.title')}</h3>
        <span className="badge mono" title={at}>
          {at}
        </span>
        {file && (
          <button
            type="button"
            className="btn small ghost"
            onClick={() => setView(path, { kind: 'readme', file: null })}
          >
            {t('readme.backToReadme')}
          </button>
        )}
        <span className="grow" />
        {readme && (
          <button
            type="button"
            className="icon-btn"
            title={t('readme.openFile')}
            onClick={() => void openInSystem(`${path}/${readme.path}`)}
          >
            <FolderOpen size={16} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          title={t('readme.refresh')}
          disabled={!current}
          onClick={() => setReloads((n) => n + 1)}
        >
          {current ? <RefreshCw size={16} /> : <Spinner />}
        </button>
      </div>
      <div className="readme-scroll">
        {!current ? (
          <div className="details-loading">
            <Spinner />
          </div>
        ) : current.error ? (
          <Empty icon={<TriangleAlert size={34} />} title={errorText(current.error)} />
        ) : !readme ? (
          <Empty icon={<FileText size={34} />} title={t('readme.none')} />
        ) : (
          <article className="readme-body">
            {readme.truncated && <p className="readme-truncated">{t('readme.truncated')}</p>}
            <Markdown
              document
              source={readme.content}
              rules={NO_RULES}
              onOpen={openHref}
              renderImage={renderImage}
              codeActions={codeActions}
            />
          </article>
        )}
      </div>
      {run && (
        <RunCommand
          path={path}
          readme={at}
          language={run.language}
          code={run.code}
          onClose={() => setRun(null)}
        />
      )}
    </div>
  );
}

/** Image du dépôt citée par le README, lue par le moteur (adresse `data:`). */
function RepoImage({
  path,
  file,
  alt,
  size,
}: {
  path: string;
  file: string | null;
  alt: string;
  size?: ImageSize;
}) {
  const [src, setSrc] = useState<{ file: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!file) return;
    let alive = true;
    void imageOf(path, file).then((url) => alive && setSrc({ file, url }));
    return () => {
      alive = false;
    };
  }, [path, file]);
  const url = src?.file === file ? src.url : null;
  return url ? (
    <img className="markdown-image" src={url} alt={alt} width={size?.width} height={size?.height} />
  ) : (
    <>{alt}</>
  );
}

/** Boutons d'un bloc de code : Copier, et Exécuter pour un bloc de commandes. */
function CodeActions({
  language,
  code,
  onRun,
}: {
  language: string;
  code: string;
  onRun: () => void;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const runnable = !!commandOf(language, code);
  return (
    <>
      <button
        type="button"
        className="icon-btn small"
        title={t('readme.copy')}
        onClick={() =>
          void navigator.clipboard.writeText(commandOf(language, code)?.text ?? code).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </button>
      {runnable && (
        <button
          type="button"
          className="btn small readme-run"
          title={t('readme.runHint')}
          onClick={onRun}
        >
          <Play size={12} /> {t('readme.run')}
        </button>
      )}
    </>
  );
}

/**
 * Exécution d'un bloc : commande modifiable (valeurs à compléter signalées), terminal du bon
 * shell proposé d'abord. Le moteur montre ensuite un dialogue natif avec le texte exact.
 */
function RunCommand({
  path,
  readme,
  language,
  code,
  onClose,
}: {
  path: string;
  readme: string;
  language: string;
  code: string;
  onClose: () => void;
}) {
  const t = useT();
  const command = commandOf(language, code);
  const [text, setText] = useState(command?.text ?? '');
  const profiles = useRun((s) => s.profiles);
  useEffect(() => {
    void useRun
      .getState()
      .loadProfiles()
      .catch(() => undefined);
  }, []);
  const shell: CommandShell = command?.shell ?? 'posix';
  const choices = useMemo(() => profilesFor(profiles ?? [], shell), [profiles, shell]);
  const [profile, setProfile] = useState<string | null>(null);
  const chosen = profile ?? choices[0]?.id ?? '';
  const chosenShell = choices.find((p) => p.id === chosen)?.shell;
  const left = placeholdersIn(text);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const done = await backend.runReadmeCommand(path, readme, text, chosen || null);
      if (done) {
        notify.success(t('readme.started'), text.split('\n')[0], { path });
        onClose();
      }
    } catch (error) {
      notify.error(t('readme.failed'), error, { path });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('readme.runTitle')}
      icon={<Play size={18} />}
      width={560}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!text.trim() || busy}
            onClick={() => void submit()}
          >
            <Play size={14} /> {t('readme.runConfirm')}
          </button>
        </>
      }
    >
      <p className="dialog-lead muted">{t('readme.runLead', { file: readme })}</p>
      <textarea
        className="textarea mono readme-command"
        rows={Math.min(10, Math.max(3, text.split('\n').length + 1))}
        value={text}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
      />
      {left.length > 0 && (
        <p className="dialog-warning">{t('readme.placeholders', { values: left.join(', ') })}</p>
      )}
      <div className="readme-run-terminal">
        <span className="muted">{t('readme.terminal')}</span>
        {choices.length > 0 ? (
          <Select
            value={chosen}
            onChange={setProfile}
            options={choices.map((p) => ({ value: p.id, label: profileLabel(p, t) }))}
          />
        ) : (
          <span className="faint">{t('readme.defaultTerminal')}</span>
        )}
      </div>
      {chosenShell && chosenShell !== shell && (
        <p className="dialog-warning">{t('readme.otherShell', { language: language || shell })}</p>
      )}
      <ShellNote shell={shell} />
    </Modal>
  );
}

/** Rappel : la commande vient du dépôt. */
function ShellNote({ shell }: { shell: CommandShell }): ReactNode {
  const t = useT();
  return (
    <p className="faint readme-trust">
      {t('readme.trust', { shell: t(`readme.shells.${shell}`) })}
    </p>
  );
}
