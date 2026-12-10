//! Types échangés avec l'interface : miroir exact de `src/lib/types.ts` (camelCase,
//! énumérations en kebab-case). Garder les deux côtés alignés.

use serde::{Deserialize, Serialize};

/// Secondes Unix.
pub type UnixTime = i64;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Signature {
    pub name: String,
    pub email: String,
    pub time: UnixTime,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum RepoState {
    Clean,
    Merge,
    Rebase,
    CherryPick,
    Revert,
    Bisect,
    ApplyMailbox,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HeadInfo {
    pub branch: Option<String>,
    pub commit: Option<String>,
    pub detached: bool,
    pub unborn: bool,
    pub upstream: Option<String>,
    /// La branche suivie est configurée mais n'existe plus (supprimée sur le serveur).
    #[serde(default)]
    pub upstream_gone: bool,
    pub ahead: usize,
    pub behind: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteInfo {
    pub name: String,
    pub url: String,
    /// URL d'envoi propre au remote (`remote.<nom>.pushurl`), sinon la même que `url`.
    pub push_url: Option<String>,
    pub hosted: Option<HostedRepo>,
    /// Remote principal choisi par l'utilisateur (`gitsune.primaryRemote`) : celui des pull
    /// requests, des issues et des liens vers l'hébergeur (voir `repo::main_hosted`).
    #[serde(default)]
    pub primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    pub path: String,
    pub name: String,
    pub head: HeadInfo,
    pub state: RepoState,
    pub remotes: Vec<RemoteInfo>,
    pub changes: usize,
    pub conflicts: usize,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum RefKind {
    Local,
    Remote,
    Tag,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RefInfo {
    pub name: String,
    pub shorthand: String,
    pub kind: RefKind,
    pub target: String,
    pub is_head: bool,
    pub upstream: Option<String>,
    /// Branche suivie configurée mais absente (supprimée sur le serveur, puis élaguée).
    #[serde(default)]
    pub upstream_gone: bool,
    pub ahead: usize,
    pub behind: usize,
    /// Date de la référence : tags annotés, date du tag ; sinon, date du commit visé.
    pub time: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitSummary {
    pub id: String,
    pub parents: Vec<String>,
    pub author: Signature,
    pub committer: Signature,
    pub summary: String,
    /// Issues citées dans le message complet (titre et corps).
    pub issues: Vec<IssueMention>,
}

/// Forme d'une mention d'issue dans un message de commit.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum IssueMentionKind {
    /// `#12`, `owner/depot#12` ou URL d'issue.
    Hash,
    /// `GH-12`.
    Github,
    /// `AB#123` ou URL d'un work item (Azure Boards).
    Azure,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IssueMention {
    pub number: u64,
    /// `owner/depot` quand la mention vise un autre dépôt (forme qualifiée ou URL).
    pub repo: Option<String>,
    pub kind: IssueMentionKind,
    /// Précédée d'un mot-clé de fermeture (`Fixes`, `Closes`, `Resolves`…).
    pub closes: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitPage {
    pub commits: Vec<CommitSummary>,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LogOptions {
    pub skip: usize,
    pub limit: usize,
    #[serde(default)]
    pub include_stashes: bool,
    /// Historique d'une seule branche (nom complet `refs/heads/x`, `refs/remotes/o/x`, ou
    /// tout nom résolvable) : seuls ses commits et leurs ancêtres sont parcourus.
    #[serde(default)]
    pub branch: Option<String>,
    /// Motifs des branches masquées (paramètres du dépôt) : leurs sommets ne sont pas
    /// parcourus (`*` : tout, `/` compris ; `?` : un caractère). Vide : toutes les branches.
    #[serde(default)]
    pub hidden: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum ChangeStatus {
    Added,
    Modified,
    Deleted,
    Renamed,
    Copied,
    Typechange,
    Untracked,
    Conflicted,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: String,
    pub old_path: Option<String>,
    pub status: ChangeStatus,
    pub additions: usize,
    pub deletions: usize,
    pub binary: bool,
    /// Dossier non suivi montré d'un bloc (trop de fichiers pour les lister un à un) :
    /// `path` est le dossier, sans `/` final. L'indexer ou l'abandonner vaut pour tout son
    /// contenu.
    #[serde(default)]
    pub directory: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetail {
    pub id: String,
    pub parents: Vec<String>,
    pub author: Signature,
    pub committer: Signature,
    pub summary: String,
    pub message: String,
    pub files: Vec<FileChange>,
    pub additions: usize,
    pub deletions: usize,
    /// Commit signé (en-tête `gpgsig` : OpenPGP, SSH ou X.509), sans vérification.
    #[serde(default)]
    pub signed: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkingStatus {
    pub staged: Vec<FileChange>,
    pub unstaged: Vec<FileChange>,
    pub conflicted: Vec<FileChange>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum DiffLineKind {
    Context,
    Add,
    Del,
    Meta,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub kind: DiffLineKind,
    pub old_no: Option<u32>,
    pub new_no: Option<u32>,
    pub text: String,
}

/// Ligne d'un diff affiché : rang du bloc, puis rang de la ligne dans ce bloc (tels que
/// rendus par `diff`, avec les mêmes réglages d'affichage).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct LineRef {
    pub hunk: usize,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Hunk {
    pub header: String,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub path: String,
    pub old_path: Option<String>,
    pub status: ChangeStatus,
    pub binary: bool,
    pub too_large: bool,
    pub hunks: Vec<Hunk>,
}

/// Ce que l'on compare : un fichier d'un commit, de la copie de travail, ou entre deux
/// commits (comparaison de branches, tags, stashs…).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DiffTarget {
    Commit {
        id: String,
        path: String,
    },
    Workdir {
        path: String,
        staged: bool,
    },
    /// Du commit `from` au commit `to` ; `old_path` : ancien nom d'un fichier renommé.
    Range {
        from: String,
        to: String,
        path: String,
        #[serde(default, rename = "oldPath")]
        old_path: Option<String>,
    },
}

/// Comparaison de deux révisions : directe (arbre contre arbre, comme `git diff a b`) ou
/// depuis leur point de divergence (`git diff a...b` : ce que `b` apporte).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum CompareMode {
    #[default]
    Direct,
    MergeBase,
}

/// Révision comparée : ce qui a été demandé, le commit trouvé et son résumé.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ComparedRev {
    pub rev: String,
    pub id: String,
    pub summary: String,
}

/// Résultat d'une comparaison : les fichiers qui diffèrent et l'écart entre les deux.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Comparison {
    pub from: ComparedRev,
    pub to: ComparedRev,
    /// Point de divergence (mode `merge-base`) : le commit d'où part le diff.
    pub base: Option<String>,
    pub files: Vec<FileChange>,
    pub additions: usize,
    pub deletions: usize,
    /// Commits de `to` absents de `from`, et inversement.
    pub ahead: usize,
    pub behind: usize,
}

/// Réglages d'affichage d'un diff : lignes de contexte (« fichier entier » : très grand
/// nombre, borné à 100 000) et espaces ignorés.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffOptions {
    pub context_lines: u32,
    #[serde(default)]
    pub ignore_whitespace: bool,
}

impl Default for DiffOptions {
    fn default() -> Self {
        Self {
            context_lines: 3,
            ignore_whitespace: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StashInfo {
    pub index: usize,
    pub id: String,
    pub message: String,
    pub time: UnixTime,
}

/// Stash créé : ce qu'il contient et ce qui est resté dans la copie de travail.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StashOutcome {
    pub id: String,
    /// Fichiers suivis pris (modifiés, indexés, ajoutés, supprimés).
    pub files: usize,
    /// Fichiers non suivis pris.
    pub untracked: usize,
    /// Modifications laissées aussi dans la copie de travail (option « conserver »).
    pub kept: bool,
    /// Sans « conserver » : fichiers encore modifiés après le stash (les premiers), que le
    /// stash n'a pas pris ; `remaining_count` : leur nombre.
    pub remaining: Vec<String>,
    pub remaining_count: usize,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum MergeOutcome {
    UpToDate,
    FastForward,
    Merged,
    Conflicts,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum RebaseOutcome {
    UpToDate,
    Done,
    Conflicts,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MergeOptions {
    #[serde(default)]
    pub no_fast_forward: bool,
    pub message: Option<String>,
    /// Comme `--no-verify` : `pre-merge-commit` et `commit-msg` sont sautés.
    #[serde(default)]
    pub no_verify: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ResetMode {
    Soft,
    Mixed,
    Hard,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PullOptions {
    pub remote: Option<String>,
    #[serde(default)]
    pub rebase: bool,
    /// Avance rapide seulement (`pull.ff=only`) : erreur `notFastForward` si les branches
    /// ont divergé.
    #[serde(default)]
    pub ff_only: bool,
    pub account_id: Option<String>,
    /// Compte choisi pour chaque remote (nom → identifiant) : une opération sur plusieurs
    /// remotes identifie chacun avec le sien (`account_id` : à défaut).
    #[serde(default)]
    pub remote_accounts: std::collections::BTreeMap<String, String>,
    /// Comme `--no-verify` : hooks de fusion ou `pre-rebase` sautés.
    #[serde(default)]
    pub no_verify: bool,
    /// Récupérer tous les remotes (élagués si `prune`), pas seulement celui de la branche :
    /// les autres branches du dépôt sont à jour du même coup.
    #[serde(default)]
    pub fetch_all: bool,
    #[serde(default)]
    pub prune: bool,
    #[serde(default)]
    pub engine: GitEngine,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PushOptions {
    pub remote: Option<String>,
    pub branch: Option<String>,
    #[serde(default)]
    pub force: bool,
    #[serde(default)]
    pub tags: bool,
    pub account_id: Option<String>,
    /// Compte choisi pour chaque remote (nom → identifiant) : une opération sur plusieurs
    /// remotes identifie chacun avec le sien (`account_id` : à défaut).
    #[serde(default)]
    pub remote_accounts: std::collections::BTreeMap<String, String>,
    /// Comme `git push --no-verify` : le hook `pre-push` ne s'exécute pas.
    #[serde(default)]
    pub no_verify: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FetchOptions {
    pub remote: Option<String>,
    #[serde(default)]
    pub prune: bool,
    pub account_id: Option<String>,
    /// Compte choisi pour chaque remote (nom → identifiant) : une opération sur plusieurs
    /// remotes identifie chacun avec le sien (`account_id` : à défaut).
    #[serde(default)]
    pub remote_accounts: std::collections::BTreeMap<String, String>,
    #[serde(default)]
    pub engine: GitEngine,
}

/// Accès à un remote vérifié : ce qu'il annonce, sans rien récupérer.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteCheck {
    pub branches: usize,
    pub tags: usize,
    pub default_branch: Option<String>,
}

/// Moteur des transferts (clonage, fetch, partie fetch du pull) : libgit2 embarqué, ou le Git
/// externe (système ou distribution embarquée), plus rapide sur un gros dépôt (deltas
/// résolus sur tous les cœurs, extraction en parallèle). Voir `external.rs`.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum GitEngine {
    #[default]
    Embedded,
    External,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CloneOptions {
    pub url: String,
    pub parent: String,
    pub name: Option<String>,
    pub account_id: Option<String>,
    /// Initialiser et récupérer aussi les sous-modules (récursivement).
    #[serde(default)]
    pub submodules: bool,
    /// Branche à extraire après le clonage (défaut : celle du remote).
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub engine: GitEngine,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ProgressPhase {
    Counting,
    Receiving,
    Resolving,
    Checkout,
    Pushing,
    /// Téléchargement d'un fichier (mise à jour de Gitsune).
    Downloading,
    Done,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub op_id: String,
    pub phase: ProgressPhase,
    pub current: usize,
    pub total: usize,
    pub bytes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConflictFile {
    pub path: String,
    pub base: Option<String>,
    pub ours: Option<String>,
    pub theirs: Option<String>,
    pub current: String,
    pub binary: bool,
    pub ours_label: String,
    pub theirs_label: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum FlowKind {
    Feature,
    Release,
    Hotfix,
    Bugfix,
    Support,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FlowPrefixes {
    pub feature: String,
    pub release: String,
    pub hotfix: String,
    pub bugfix: String,
    pub support: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FlowConfig {
    pub enabled: bool,
    pub master: String,
    pub develop: String,
    pub prefixes: FlowPrefixes,
    pub version_tag: String,
    /// Garder les branches terminées (`gitflow.<type>.finish.keep`).
    #[serde(default)]
    pub keep_branches: bool,
    /// Taguer les releases et hotfixes terminés (inverse de `gitflow.<type>.finish.notag`).
    #[serde(default = "yes")]
    pub tag: bool,
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FlowFinishOptions {
    pub tag_message: Option<String>,
    #[serde(default)]
    pub keep_branch: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LfsInfo {
    pub available: bool,
    pub version: Option<String>,
    pub enabled: bool,
    pub patterns: Vec<String>,
}

/// Motif suivi par LFS et nombre de fichiers suivis qu'il concerne.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LfsPatternFiles {
    pub pattern: String,
    pub files: usize,
}

/// État détaillé de Git LFS dans un dépôt (paramètres du dépôt › LFS).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LfsStatus {
    pub available: bool,
    pub version: Option<String>,
    /// Filtres LFS configurés (`git lfs install`, pour ce dépôt ou globalement).
    pub installed: bool,
    pub patterns: Vec<LfsPatternFiles>,
    /// Fichiers suivis enregistrés comme pointeurs LFS, et taille totale de leurs objets.
    pub files: usize,
    pub size: u64,
    /// Pointeurs dont le contenu n'est pas téléchargé (la copie de travail est le pointeur).
    pub missing: usize,
    pub missing_samples: Vec<String>,
    /// Fichiers couverts par un motif LFS mais indexés en entier (hors LFS).
    pub unconverted: usize,
    pub unconverted_samples: Vec<String>,
    /// Cache local `.git/lfs/objects`.
    pub cache_size: u64,
    pub cache_objects: usize,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum ProviderKind {
    Github,
    Azure,
    Gitlab,
    Bitbucket,
    Generic,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HostedRepo {
    pub provider: ProviderKind,
    pub host: String,
    pub owner: String,
    pub name: String,
    pub project: Option<String>,
    pub web_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SshKey {
    pub path: String,
    pub public_key: String,
    pub kind: String,
    pub comment: String,
    pub fingerprint: String,
    /// Clé ajoutée depuis un autre dossier que ~/.ssh (son emplacement est retenu).
    #[serde(default)]
    pub imported: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LastCommit {
    pub summary: String,
    pub time: UnixTime,
    pub author: String,
}

/// Dépôt illisible : dossier disparu, droits insuffisants (répertoire d'un autre utilisateur
/// sur un serveur partagé…), ou dossier d'un autre propriétaire refusé par Git
/// (`safe.directory`, il peut alors être déclaré de confiance).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum RepoProblem {
    Missing,
    Denied,
    NotOwner,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoSummary {
    pub path: String,
    pub name: String,
    pub exists: bool,
    /// Pourquoi le dépôt n'a pas pu être lu (`exists` faux) ; `None` s'il l'a été.
    pub problem: Option<RepoProblem>,
    pub branch: Option<String>,
    /// Fichiers modifiés ; `None` : pas encore comptés (résumé léger, voir
    /// `stats::summaries_with`).
    pub changes: Option<usize>,
    pub ahead: usize,
    pub behind: usize,
    pub last_commit: Option<LastCommit>,
    pub hosted: Option<HostedRepo>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DayCount {
    pub date: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoActivity {
    pub path: String,
    pub name: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ActivityStats {
    pub days: Vec<DayCount>,
    pub total: usize,
    pub repos: Vec<RepoActivity>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    pub name: Option<String>,
    pub email: Option<String>,
}

/// Identité d'un dépôt : surcharge locale (`.git/config`), configuration globale et
/// identité qui s'applique aux commits.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoIdentity {
    pub local: Identity,
    pub global: Identity,
    pub effective: Identity,
}

/* ── Paramètres d'un dépôt ─────────────────────────────────────────────── */

/// Stratégie de pull d'un dépôt (`pull.rebase`, `pull.ff=only`).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PullStrategy {
    Merge,
    Rebase,
    FfOnly,
}

/// Format de signature des commits (`gpg.format`).
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum SigningFormat {
    #[default]
    Openpgp,
    Ssh,
    X509,
}

/// Convention des messages de commit.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum CommitConvention {
    #[default]
    None,
    Conventional,
}

/// Portée du graphe à l'ouverture du dépôt.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum DefaultGraphScope {
    All,
    Current,
    /// La dernière choisie (écrit explicitement pour ne pas hériter d'un niveau supérieur).
    Last,
}

/// Signature des commits, telle qu'écrite dans `.git/config` (`None` : non définie ici,
/// la configuration globale s'applique).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SigningSettings {
    /// `commit.gpgsign`.
    pub enabled: Option<bool>,
    /// `gpg.format`.
    pub format: Option<SigningFormat>,
    /// `user.signingkey` : identifiant OpenPGP, ou chemin d'une clé SSH.
    pub key: Option<String>,
    /// `gpg.program` (OpenPGP), `gpg.ssh.program` (SSH) ou `gpg.x509.program`.
    pub program: Option<String>,
}

/// Paramètres propres à un dépôt, stockés dans son `.git/config` : clés de Git quand elles
/// existent (`pull.rebase`, `fetch.prune`, `commit.gpgsign`, `commit.template`…), clés
/// `gitsune.*` pour les préférences de Gitsune.
///
/// Le même type décrit les **règles** des niveaux supérieurs (commun : `~/.gitconfig`,
/// espace de travail : fichier inclus par `includeIf`) ; seules les clés hiérarchiques y
/// sont lues et écrites (voir `rules.rs`).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct RepoSettings {
    /// `gitsune.mainBranch` : branche principale (sinon devinée : develop, main, master…).
    pub main_branch: Option<String>,
    /// `gitsune.protected` (plusieurs valeurs) : motifs des branches protégées.
    pub protected_branches: Vec<String>,
    /// `pull.rebase` / `pull.ff` ; `None` : réglage global de Gitsune.
    pub pull: Option<PullStrategy>,
    /// `fetch.prune`.
    pub prune: Option<bool>,
    /// `gitsune.autoFetch` : minutes entre deux récupérations, `0` : désactivée, `None` :
    /// réglage global.
    pub auto_fetch: Option<u32>,
    pub signing: SigningSettings,
    /// `gitsune.spellLanguages` : langues du correcteur (vide : celles des réglages).
    pub spell_languages: Vec<String>,
    /// `gitsune.convention` ; `None` : non définie à ce niveau (héritée).
    pub convention: Option<CommitConvention>,
    /// `gitsune.conventionTypes` (vide : types par défaut).
    pub convention_types: Vec<String>,
    /// `gitsune.conventionScopes` : portées proposées (facultatives).
    pub convention_scopes: Vec<String>,
    /// `gitsune.blockNonConforming` : refuser un message non conforme.
    pub block_non_conforming: bool,
    /// `gitsune.maxSummary` : longueur conseillée de la première ligne (72 par défaut).
    pub max_summary: Option<u32>,
    /// `commit.template` : fichier modèle du message.
    pub template: Option<String>,
    /// `gitsune.hidden` (plusieurs valeurs) : motifs des branches masquées.
    pub hidden_branches: Vec<String>,
    /// `gitsune.defaultScope` : portée du graphe à l'ouverture (`None` : héritée, sinon la
    /// dernière).
    pub default_scope: Option<DefaultGraphScope>,
}

/// Règles d'un espace de travail (fichier de configuration inclus par Git pour les dépôts
/// de son dossier).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceLevel {
    /// Dossier de l'espace de travail, tel que l'interface le connaît.
    pub root: String,
    /// Nom affiché (dernier élément du chemin).
    pub name: String,
    pub settings: RepoSettings,
}

/// Valeurs héritées de la configuration globale (ou système), affichées comme défauts.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InheritedSettings {
    pub signing_enabled: bool,
    pub signing_format: SigningFormat,
    pub signing_key: Option<String>,
    pub signing_program: Option<String>,
    pub prune: Option<bool>,
    pub template: Option<String>,
}

/// Paramètres d'un dépôt, valeurs héritées et texte du modèle de message qui s'applique.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoSettingsInfo {
    /// Niveau du dépôt (`.git/config`), celui que l'on modifie.
    pub settings: RepoSettings,
    pub inherited: InheritedSettings,
    /// Contenu du modèle de message (`commit.template` effectif), s'il est lisible.
    pub template_text: Option<String>,
    /// Règles communes (`~/.gitconfig`), lues même si le dépôt ne les applique pas.
    pub common: RepoSettings,
    /// Espace de travail qui contient le dépôt (le plus précis), et ses règles.
    pub workspace: Option<WorkspaceLevel>,
    /// `gitsune.inherit` : faux, seules les règles du dépôt s'appliquent.
    pub inherit: bool,
    /// Ce qui s'applique : dépôt, puis espace de travail, puis commun (voir
    /// `rules::effective`). Les clés de Git (pull, signature…) sont celles du dépôt.
    pub effective: RepoSettings,
}

/// Clé de signature trouvée sur la machine (`gpg --list-secret-keys`, `~/.ssh`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SigningKey {
    pub format: SigningFormat,
    /// Valeur de `user.signingkey` : identifiant long OpenPGP, ou chemin de la clé SSH.
    pub id: String,
    /// Identité (OpenPGP) ou commentaire et type (SSH).
    pub label: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn enumerations_en_kebab_case() {
        assert_eq!(json!(MergeOutcome::UpToDate), json!("up-to-date"));
        assert_eq!(json!(RepoState::CherryPick), json!("cherry-pick"));
        assert_eq!(json!(RepoState::ApplyMailbox), json!("apply-mailbox"));
        assert_eq!(json!(ChangeStatus::Typechange), json!("typechange"));
        assert_eq!(json!(ProviderKind::Github), json!("github"));
    }

    #[test]
    fn cible_de_diff_taguee() {
        let t: DiffTarget =
            serde_json::from_value(json!({"kind": "workdir", "path": "a.txt", "staged": true}))
                .unwrap();
        assert_eq!(
            t,
            DiffTarget::Workdir {
                path: "a.txt".into(),
                staged: true
            }
        );
        let t: DiffTarget =
            serde_json::from_value(json!({"kind": "commit", "id": "abc", "path": "b"})).unwrap();
        assert!(matches!(t, DiffTarget::Commit { .. }));
    }

    #[test]
    fn options_facultatives() {
        let o: PushOptions = serde_json::from_value(json!({"force": false, "tags": true})).unwrap();
        assert!(o.tags && o.remote.is_none() && o.account_id.is_none());
        let l: LogOptions = serde_json::from_value(json!({"skip": 0, "limit": 10})).unwrap();
        assert!(!l.include_stashes);
        let c = serde_json::to_value(CommitPage {
            commits: vec![],
            has_more: true,
        })
        .unwrap();
        assert_eq!(c, json!({"commits": [], "hasMore": true}));
    }
}

/// Dépôt trouvé dans un espace de travail.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceRepo {
    pub path: String,
    /// Chemin relatif à la racine, séparé par « / » (vide : la racine est un dépôt).
    pub relative: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceScan {
    pub root: String,
    pub repos: Vec<WorkspaceRepo>,
    /// Parcours interrompu : trop de dépôts (racine trop large).
    pub truncated: bool,
}

/* ── Sous-modules ─────────────────────────────────────────────────────────── */

/// État d'un sous-module dans la copie de travail.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum SubmoduleStatus {
    /// Déclaré mais pas encore initialisé ni récupéré.
    Uninitialized,
    /// Au commit enregistré dans le dépôt principal, sans modification.
    UpToDate,
    /// Extrait à un autre commit que celui enregistré.
    Modified,
    /// Modifications non commitées (ou fichiers non suivis) dans le sous-module.
    Dirty,
    /// Dossier du sous-module absent.
    Missing,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SubmoduleInfo {
    pub name: String,
    /// Chemin relatif au dépôt principal (séparateur « / »).
    pub path: String,
    pub url: Option<String>,
    pub branch: Option<String>,
    /// Commit enregistré dans HEAD du dépôt principal.
    pub head_id: Option<String>,
    /// Commit enregistré dans l'index du dépôt principal.
    pub index_id: Option<String>,
    /// Commit extrait dans le sous-module.
    pub workdir_id: Option<String>,
    pub status: SubmoduleStatus,
}

/// Côté d'une comparaison : avant ou après la modification.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum FileSide {
    Old,
    New,
}

/// Contenu binaire d'un fichier (images, vidéos), encodé en base64.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileBlob {
    /// `None` : fichier trop volumineux pour être transmis.
    pub data: Option<String>,
    pub size: u64,
    pub mime: Option<String>,
}

/* ── Statistiques d'un dépôt ──────────────────────────────────────────────── */

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoStatsOptions {
    /// Commits dont la date d'auteur est postérieure (secondes Unix) ; `None` : tout.
    pub since: Option<i64>,
    /// Toutes les branches (locales, distantes, tags) plutôt que la seule branche courante.
    pub all_branches: bool,
    /// Branche analysée (nom court ou complet, locale ou distante) ; `None` : HEAD.
    /// Ignorée avec `all_branches`.
    #[serde(default)]
    pub branch: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AuthorStats {
    pub name: String,
    pub email: String,
    /// Dernier commit de l'auteur (pour demander son avatar à l'hébergeur).
    pub commit: String,
    pub commits: usize,
    pub additions: u64,
    pub deletions: u64,
    pub first: i64,
    pub last: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileStats {
    pub path: String,
    pub commits: usize,
    pub additions: u64,
    pub deletions: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionStats {
    /// Extension en minuscules, ou nom du fichier s'il n'en a pas (`Dockerfile`).
    pub extension: String,
    pub additions: u64,
    pub deletions: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoStats {
    pub commits: usize,
    pub merges: usize,
    /// Premier et dernier commit de la période (date d'auteur).
    pub first: Option<i64>,
    pub last: Option<i64>,
    pub active_days: usize,
    pub additions: u64,
    pub deletions: u64,
    /// Commits dont les lignes ont été comptées (hors fusions, les plus récents).
    pub line_commits: usize,
    /// Des commits plus anciens n'ont pas été comptés en lignes.
    pub truncated: bool,
    /// Par nombre de commits décroissant (identités fusionnées via `.mailmap` et l'adresse).
    pub authors: Vec<AuthorStats>,
    /// Commits par jour (AAAA-MM-JJ, dans le fuseau de l'auteur), jours actifs seulement.
    pub days: Vec<DayCount>,
    /// Commits par jour de la semaine (lundi = 0) et par heure (fuseau de l'auteur).
    pub punch_card: Vec<Vec<u32>>,
    /// Fichiers les plus souvent modifiés.
    pub files: Vec<FileStats>,
    /// Lignes modifiées par extension.
    pub extensions: Vec<ExtensionStats>,
    /// Durée du calcul.
    pub elapsed_ms: u64,
}

/* ── Statistiques par branche ─────────────────────────────────────────────── */

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchStatsOptions {
    /// Début de la période (secondes Unix) ; `None` : tout l'historique.
    pub since: Option<i64>,
    /// Ajoute les branches distantes sans branche locale du même nom.
    #[serde(default)]
    pub remotes: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchStats {
    /// Nom court (`develop`, `origin/feature/x`).
    pub name: String,
    pub kind: RefKind,
    /// Branche courante (HEAD).
    pub current: bool,
    /// Branche de référence de la comparaison.
    pub is_base: bool,
    /// Dernier commit, sa date (auteur) et son auteur.
    pub commit: String,
    pub last: i64,
    pub author_name: String,
    pub author_email: String,
    /// Commits absents de la base / commits de la base absents de la branche.
    pub ahead: usize,
    pub behind: usize,
    /// Commits propres à la branche (absents de la base) dans la période ; pour la base,
    /// tous ses commits de la période.
    pub commits: usize,
    /// Auteurs distincts de ces commits.
    pub authors: usize,
    /// Ces commits par semaine, de la plus ancienne à la plus récente (`weeks` semaines).
    pub weeks: Vec<u32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchStatsReport {
    /// Branche de référence (`origin/HEAD`, sinon main, master, develop…), nom court.
    pub base: Option<String>,
    /// Par date du dernier commit, la plus récente d'abord.
    pub branches: Vec<BranchStats>,
    /// Des branches ou des commits n'ont pas été comptés (limites atteintes).
    pub truncated: bool,
    pub elapsed_ms: u64,
}

/* ── Fichiers d'exclusion (.gitignore) ─────────────────────────────────────── */

/// Fichier d'exclusion : `.gitignore` à la racine (partagé) ou `.git/info/exclude` (local).
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum IgnoreTarget {
    #[default]
    Gitignore,
    Exclude,
}

/// Élément que des règles ignoreraient : fichier, ou dossier entier (`path` finit par `/`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IgnoreEntry {
    pub path: String,
    pub is_dir: bool,
    /// Suivi par Git (au moins un fichier pour un dossier) : il le restera tant qu'il n'est
    /// pas retiré de l'index.
    pub tracked: bool,
    /// Fichiers concernés (1 pour un fichier ; un dossier déjà ignoré compte pour 1).
    pub files: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IgnorePreview {
    /// Dossiers d'abord, puis fichiers, par ordre alphabétique.
    pub entries: Vec<IgnoreEntry>,
    /// Nombre total d'éléments (avant la limite d'affichage).
    pub total: usize,
    /// Éléments suivis parmi eux.
    pub tracked: usize,
    pub truncated: bool,
}

/* ── Attributs (.gitattributes) ──────────────────────────────────────────── */

/// Fichier d'attributs : `.gitattributes` à la racine (partagé) ou `.git/info/attributes`
/// (local, prioritaire).
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum AttributesTarget {
    #[default]
    Gitattributes,
    Info,
}

/// Fichiers suivis qu'une règle concerne.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AttributesRuleMatch {
    /// Ligne de la règle (à partir de 1).
    pub line: usize,
    pub files: usize,
    /// Premiers fichiers concernés, par ordre alphabétique.
    pub samples: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AttributesPreview {
    /// Règles (lignes avec un motif) dans l'ordre du fichier, y compris sans fichier.
    pub rules: Vec<AttributesRuleMatch>,
    /// Fichiers suivis examinés.
    pub files: usize,
    /// Lignes des règles qui concernent le chemin testé, dans l'ordre du fichier.
    pub probe: Vec<usize>,
}

/* ── Hooks Git ──────────────────────────────────────────────────────────── */

/// Dossier d'où viennent les hooks actifs.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum HookSource {
    /// `.git/hooks` (hooks copiés ou écrits à la main).
    GitDir,
    /// Dossier désigné par `core.hooksPath`.
    HooksPath,
    /// Hooks globaux de Gitsune, appliqués à tous les dépôts.
    Global,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HookEntry {
    /// Nom du hook (`pre-commit`, `commit-msg`…).
    pub name: String,
    pub path: String,
    /// Exécutable (toujours vrai sous Windows, où Git passe par `sh`).
    pub executable: bool,
    pub source: HookSource,
    /// Désactivé dans Gitsune (`gitsune.disabledHooks`) : Gitsune ne le lance pas.
    pub enabled: bool,
    /// Hook du dépôt qui remplace un hook global du même nom.
    #[serde(default)]
    pub overrides_global: bool,
}

/// Dossier de hooks fourni par le dépôt (`.githooks/`, `.husky/`…) ou choisi ailleurs.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HookFolder {
    /// Relatif à la racine du dépôt s'il s'y trouve (`/` comme séparateur), sinon absolu.
    pub path: String,
    pub hooks: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HooksInfo {
    /// `core.hooksPath` tel qu'écrit dans la configuration.
    pub hooks_path: Option<String>,
    /// Dossier effectivement utilisé par Git.
    pub active_dir: String,
    /// Hooks actifs (hors exemples `*.sample`).
    pub installed: Vec<HookEntry>,
    /// Dossiers de hooks trouvés dans le dépôt.
    pub candidates: Vec<HookFolder>,
    /// Dossier des hooks globaux de Gitsune (s'il est défini).
    pub global_dir: Option<String>,
    /// Le dépôt utilise les hooks globaux (`gitsune.globalHooks`, vrai par défaut).
    pub use_global: bool,
}

/// Hooks globaux de Gitsune : un dossier appliqué à tous les dépôts (un hook du dépôt du
/// même nom le remplace), et les hooks globaux désactivés.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GlobalHooks {
    pub dir: Option<String>,
    #[serde(default)]
    pub disabled: Vec<String>,
    /// Source partagée dont le dossier `hooks/` sert de dossier global (sinon : un dossier
    /// choisi). Le dossier suit les mises à jour de la source sans copie.
    #[serde(default)]
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GlobalHooksInfo {
    pub dir: Option<String>,
    /// Source partagée qui fournit le dossier (identifiant), le cas échéant.
    #[serde(default)]
    pub source: Option<String>,
    /// Hooks du dossier global (source `global`, `enabled` selon la liste globale).
    pub hooks: Vec<HookEntry>,
}

/* ── Assistants IA (instructions, skills, prompts) ─────────────────────────── */

/// Nature d'un fichier lu par un assistant IA.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum AiKind {
    /// Consignes générales ou par chemin (AGENTS.md, CLAUDE.md, copilot-instructions…).
    Instructions,
    /// Compétence (`SKILL.md` et les fichiers de son dossier).
    Skill,
    /// Prompt réutilisable ou commande (`/commande`).
    Prompt,
    /// Agent personnalisé (ou mode de discussion).
    Agent,
    /// Réglages de l'outil (`.claude/settings.json`, `.mcp.json`…).
    Settings,
}

/// Assistant qui lit un fichier.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum AiTool {
    Claude,
    Copilot,
    Codex,
    Cursor,
    Gemini,
    Windsurf,
}

/// État Git d'un fichier d'assistant.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum AiFileState {
    /// Suivi, sans modification.
    Tracked,
    /// Suivi et modifié (dans la copie de travail ou l'index).
    Modified,
    /// Nouveau, déjà indexé.
    Added,
    Untracked,
    Ignored,
}

/// Fichier d'assistant IA trouvé dans le dépôt.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiFile {
    /// Chemin relatif à la racine, séparé par `/`.
    pub path: String,
    pub kind: AiKind,
    /// Assistants qui le lisent.
    pub tools: Vec<AiTool>,
    /// En-tête YAML : `name` (dossier de la skill à défaut).
    pub name: Option<String>,
    pub description: Option<String>,
    /// Fichiers visés (`applyTo` de Copilot, `globs` de Cursor).
    pub apply_to: Option<String>,
    /// Dossier couvert par des instructions imbriquées (`docs/AGENTS.md` : `docs`).
    pub scope: Option<String>,
    pub size: u64,
    pub state: AiFileState,
    /// Propre à ce poste (CLAUDE.local.md, settings.local.json) : pas à partager.
    pub local: bool,
    /// Autres fichiers du dossier d'une skill (scripts, modèles…).
    pub extra_files: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiFiles {
    /// Par nature, puis par chemin.
    pub files: Vec<AiFile>,
    /// La recherche des instructions imbriquées non suivies s'est arrêtée à sa limite.
    pub truncated: bool,
    pub elapsed_ms: u64,
}
