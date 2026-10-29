import { Check, ChevronDown, GitBranch, Globe, X } from 'lucide-react';
import { useT } from '../../i18n';
import { ALL_BRANCHES, branchScope, useGraphScope, type GraphScope } from '../../store/graphScope';
import { useRepos } from '../../store/repos';
import { openMenuBelow, type MenuItem } from '../Menu';

const sameScope = (a: GraphScope, b: GraphScope) =>
  a.kind === b.kind && (a.kind !== 'branch' || (b.kind === 'branch' && a.ref === b.ref));

/**
 * Portée du graphe, dans l'en-tête : « Toutes les branches ▾ », ou la branche affichée
 * (mise en avant, avec × pour revenir à toutes les branches).
 */
export function GraphScopeButton({ path }: { path: string }) {
  const t = useT();
  const head = useRepos((s) => s.repos[path]?.info?.head.branch ?? null);
  const scope = useGraphScope((s) => s.scopes[path] ?? ALL_BRANCHES);
  const filtered = scope.kind !== 'all';
  const label =
    scope.kind === 'all'
      ? t('repo.graph.scopeAll')
      : scope.kind === 'current'
        ? (head ?? 'HEAD')
        : scope.label;

  const choose = (next: GraphScope) => void useRepos.getState().setGraphScope(path, next);

  const openScopeMenu = (anchor: HTMLElement) => {
    // Lues au clic : le bouton ne se redessine pas à chaque rechargement des références.
    const refs = useRepos.getState().repos[path]?.refs ?? [];
    const item = (next: GraphScope, text: string, icon: React.ReactNode): MenuItem => ({
      label: text,
      icon: sameScope(scope, next) ? <Check size={15} /> : icon,
      onClick: () => choose(next),
    });
    const locals = refs.filter((r) => r.kind === 'local');
    const remotes = refs.filter((r) => r.kind === 'remote' && !r.name.endsWith('/HEAD'));
    openMenuBelow(anchor, [
      `#${t('repo.graph.scopeTitle')}`,
      item(ALL_BRANCHES, t('repo.graph.scopeAll'), <span />),
      item(
        { kind: 'current' },
        head ? t('repo.graph.scopeCurrentNamed', { branch: head }) : t('repo.graph.scopeCurrent'),
        <span />,
      ),
      locals.length > 0 && `#${t('repo.graph.scopeLocal')}`,
      ...locals.map((r) => item(branchScope(r), r.shorthand, <GitBranch size={15} />)),
      remotes.length > 0 && `#${t('repo.graph.scopeRemote')}`,
      ...remotes.map((r) => item(branchScope(r), r.shorthand, <Globe size={15} />)),
    ]);
  };

  return (
    <span className={`graph-scope${filtered ? ' filtered' : ''}`}>
      <button
        type="button"
        className="graph-scope-btn"
        title={filtered ? t('repo.graph.scopeHint', { branch: label }) : t('repo.graph.scopeTitle')}
        onClick={(e) => openScopeMenu(e.currentTarget)}
      >
        {filtered && <GitBranch size={12} />}
        <span className="graph-scope-label">{label}</span>
        <ChevronDown size={12} />
      </button>
      {filtered && (
        <button
          type="button"
          className="graph-scope-reset"
          title={t('repo.graph.scopeReset')}
          aria-label={t('repo.graph.scopeReset')}
          onClick={() => choose(ALL_BRANCHES)}
        >
          <X size={12} />
        </button>
      )}
    </span>
  );
}
