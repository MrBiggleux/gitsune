import { Suspense, useState } from 'react';
import { useUi, type Confirmation, type Dialog } from '../../store/ui';
// Dialogues lourds ou rares : chargés à la demande.
import {
  AiBranchDialog,
  AiReviewDialog,
  CloneDialog,
  GitignoreDialog,
  InteractiveRebaseDialog,
  LabelDialog,
  NewIssueDialog,
  RepoSettingsDialog,
  SettingsDialog,
  SubmoduleDialog,
} from '../LazyViews';
import {
  BranchDialog,
  ConfirmDialog,
  InitDialog,
  RemoteDialog,
  RenameBranchDialog,
  TrackingDialog,
  StashDialog,
  TagDialog,
  FlowFinishDialog,
  WorktreeDialog,
} from './SimpleDialogs';
import { PruneBranchesDialog } from './PruneBranchesDialog';
import { UpdateDialog } from './UpdateDialog';

/** Propriétés communes : le descripteur du dialogue, son état d'ouverture et la fermeture. */
export interface DialogProps<K extends Dialog['kind']> {
  dialog: Extract<Dialog, { kind: K }>;
  open: boolean;
  onClose: () => void;
}

/**
 * Point d'entrée des fenêtres de dialogue : une seule ouverte à la fois (`useUi().dialog`), plus une confirmation
 * éventuelle par-dessus (`useUi().confirmation`).
 * Le dernier dialogue reste rendu, fermé, le temps de son animation de sortie.
 */
export function Dialogs() {
  return (
    <>
      {/* Le temps de charger un dialogue (quelques ms, préchargé ensuite) : rien. */}
      <Suspense fallback={null}>
        <MainDialog />
      </Suspense>
      <ConfirmLayer />
    </>
  );
}

/** Confirmation empilée par-dessus le dialogue courant (même suivi de sortie animée). */
function ConfirmLayer() {
  const confirmation = useUi((s) => s.confirmation);
  const close = useUi((s) => s.closeConfirmation);
  const [last, setLast] = useState<Confirmation | null>(confirmation);
  const [serial, setSerial] = useState(0);
  if (confirmation && confirmation !== last) {
    setLast(confirmation);
    setSerial(serial + 1);
  }
  const shown = confirmation ?? last;
  if (!shown) return null;
  return <ConfirmDialog key={serial} dialog={shown} open={confirmation !== null} onClose={close} />;
}

function MainDialog() {
  const dialog = useUi((s) => s.dialog);
  const close = useUi((s) => s.close);

  // Astuce React : on peut mettre à jour un état pendant le rendu pour « suivre » une
  // valeur (ici le dernier dialogue ouvert), sans effet ni rendu intermédiaire.
  const [last, setLast] = useState<Dialog | null>(dialog);
  const [serial, setSerial] = useState(0);
  if (dialog && dialog !== last) {
    setLast(dialog);
    setSerial(serial + 1);
  }
  const shown = dialog ?? last;
  if (!shown) return null;
  const open = dialog !== null;
  // Astuce React : une clé différente à chaque ouverture remet l'état du dialogue à zéro.
  const key = `${shown.kind}-${serial}`;

  switch (shown.kind) {
    case 'clone':
      return <CloneDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'init':
      return <InitDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'update':
      return <UpdateDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'accounts':
      // Les comptes sont une section des Réglages : les commandes « Comptes » y mènent.
      return (
        <SettingsDialog
          key={key}
          dialog={{
            kind: 'settings',
            section: 'accounts',
            accountId: shown.accountId,
            tab: shown.tab,
          }}
          open={open}
          onClose={close}
        />
      );
    case 'settings':
      return <SettingsDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'branch':
      return <BranchDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'rename-branch':
      return <RenameBranchDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'tracking':
      return <TrackingDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'tag':
      return <TagDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'flow-finish':
      return <FlowFinishDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'stash':
      return <StashDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'interactive-rebase':
      return <InteractiveRebaseDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'prune-branches':
      return <PruneBranchesDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'remote':
      return <RemoteDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'label':
      return <LabelDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'submodule':
      return <SubmoduleDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'worktree':
      return <WorktreeDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'repo-settings':
      return <RepoSettingsDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'gitignore':
      return <GitignoreDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'new-issue':
      return <NewIssueDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'ai-review':
      return <AiReviewDialog key={key} dialog={shown} open={open} onClose={close} />;
    case 'ai-branch':
      return <AiBranchDialog key={key} dialog={shown} open={open} onClose={close} />;
  }
}
