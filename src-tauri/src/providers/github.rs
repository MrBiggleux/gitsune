//! GitHub (github.com et GitHub Enterprise Server) par le module partagé du kit du Bestiaire
//! (`bestiaire_connectors::github`, sous-module `vendor/bestiaire`) : compte, dépôts, pull
//! requests, issues, revue, projets, connexion par code. Ce fichier n'est qu'une enveloppe :
//! compte de Gitsune (`Account` + jeton du trousseau) → `GitHubAccount`, `HostedRepo` →
//! `RepoRef`, types et erreurs du kit → contrat commun des hébergeurs.
//!
//! Restent propres à Gitsune : avatars des auteurs (requête GraphQL à alias), ajout d'une clé
//! SSH, organisations et leurs dépôts (`github_org.rs`), tâches de l'agent Copilot
//! (`github_agents.rs`).

use std::sync::OnceLock;

use bestiaire_connectors::github::{GitHubAccount, GitHubApi, RepoRef, Repository};
use gitsune_core::types::{HostedRepo, ProviderKind};
use gitsune_core::{err, Error};
use serde_json::{json, Value};

use super::{
    check_status, net_error, AvatarRequest, AvatarResult, CommitPullRequest, PrFilter, PullRequest,
    RemoteRepo,
};
use crate::accounts::{Account, AccountCheck};
use crate::kit;

/// Portées du jeton classique utilisées par Gitsune : dépôts, workflows (pousser un fichier
/// de `.github/workflows`), organisations et projets des issues en lecture, clés SSH (ajout
/// depuis Réglages › Clés SSH), alertes de sécurité (vue Sécurité : code scanning, Dependabot,
/// secret scanning). Les mêmes que celles pré-cochées par l'interface (`GITHUB_SCOPES`,
/// AccountsDialog.tsx) et demandées par la connexion par code.
pub(crate) const SCOPES: [&str; 6] = [
    "repo",
    "workflow",
    "read:org",
    "read:project",
    "write:public_key",
    "security_events",
];

/// Client GitHub du kit, partagé par toute l'application (reprises, limites de débit vues).
pub(crate) fn github() -> &'static GitHubApi {
    static API: OnceLock<GitHubApi> = OnceLock::new();
    API.get_or_init(|| GitHubApi::new(kit::client_config()))
}

/// Compte du kit : l'hôte et le jeton du compte de Gitsune. Un GitHub Enterprise Server est
/// un hôte que l'utilisateur a saisi lui-même : il peut être sur le réseau local (adresse
/// privée), la protection du kit contre ces adresses est levée pour lui, jamais pour
/// github.com.
pub(crate) fn account_of(account: &Account, token: &str) -> Result<GitHubAccount, Error> {
    let gh = GitHubAccount::with_token(&account.host, token).map_err(kit::error)?;
    let local = !gh.is_dotcom();
    Ok(gh.local_network(local))
}

pub(crate) fn repo_of(hosted: &HostedRepo) -> Result<RepoRef, Error> {
    RepoRef::new(&hosted.owner, &hosted.name).map_err(kit::error)
}

/// Racine de l'API REST (`https://api.github.com`, `https://<hôte>/api/v3`), pour les appels
/// propres à Gitsune (clé SSH, tâches de l'agent).
pub(crate) fn api(account: &Account) -> String {
    GitHubAccount::with_token(&account.host, "")
        .map(|a| a.api_url())
        .unwrap_or_else(|_| format!("https://{}/api/v3", account.host))
}

pub async fn check(account: &Account, token: &str) -> Result<AccountCheck, Error> {
    let gh = account_of(account, token)?;
    let check = github().check(&gh, &SCOPES).await.map_err(kit::error)?;
    Ok(AccountCheck {
        ok: true,
        username: Some(check.login).filter(|l| !l.is_empty()),
        name: check.name,
        avatar_url: check.avatar_url,
        email: check.email,
        error: None,
        missing_scopes: check.missing_scopes,
    })
}

fn remote_repo(account: &Account, r: Repository) -> RemoteRepo {
    RemoteRepo {
        account_id: account.id.clone(),
        provider: ProviderKind::Github,
        full_name: r.full_name,
        name: r.name,
        owner: r.owner,
        description: r.description,
        https_url: r.https_url,
        ssh_url: r.ssh_url,
        web_url: r.web_url,
        private: r.private,
        fork: r.fork,
        default_branch: r.default_branch,
        language: r.language,
        updated_at: r.pushed_at,
    }
}

/// Dépôts accessibles au compte (les siens, ceux de ses organisations), les plus récemment
/// modifiés d'abord ; pages lues d'après l'en-tête `Link`, par vagues parallèles.
pub async fn repos(account: &Account, token: &str) -> Result<Vec<RemoteRepo>, Error> {
    let gh = account_of(account, token)?;
    let list = github().repositories(&gh).await.map_err(kit::error)?;
    Ok(list
        .items
        .into_iter()
        .map(|r| remote_repo(account, r))
        .collect())
}

/// PR du dépôt, avec revues et vérifications, en une requête GraphQL.
pub async fn pull_requests(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    filter: PrFilter,
) -> Result<Vec<PullRequest>, Error> {
    let gh = account_of(account, token)?;
    let filter = kit::convert(filter)?;
    let items = github()
        .pull_requests(&gh, &repo_of(hosted)?, filter)
        .await
        .map_err(kit::error)?;
    kit::convert(items)
}

/// Pull request qui a apporté `sha` (celle fusionnée d'abord).
pub async fn commit_pull_request(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    sha: &str,
) -> Result<Option<CommitPullRequest>, Error> {
    let gh = account_of(account, token)?;
    let pr = github()
        .commit_pull_request(&gh, &repo_of(hosted)?, sha)
        .await
        .map_err(kit::error)?;
    kit::convert(pr)
}

/// Commits demandés par requête GraphQL (alias `c0`, `c1`… dans une seule requête).
const AVATAR_BATCH: usize = 50;

/// Personnes d'un commit et leur compte GitHub : auteur, committer et co-auteurs.
const COMMIT_PEOPLE: &str =
    "author { ...p } committer { ...p } authors(first: 20) { nodes { ...p } }";
const COMMIT_PERSON: &str = "fragment p on GitActor { email user { avatarUrl(size: 96) } }";

/// Avatar de la personne de ce commit qui porte l'adresse demandée : le committer n'est pas
/// l'auteur (fusion sur GitHub, rebase), qui ne doit pas lui prêter son avatar. Adresse absente
/// du commit (réécrite par un `.mailmap`, statistiques) : c'est celle de l'auteur.
fn avatar_in(commit: &Value, email: &str) -> Option<String> {
    let people = || {
        [&commit["author"], &commit["committer"]]
            .into_iter()
            .chain(commit["authors"]["nodes"].as_array().into_iter().flatten())
    };
    people()
        .find(|p| {
            p["email"]
                .as_str()
                .is_some_and(|e| e.trim().eq_ignore_ascii_case(email.trim()))
        })
        .unwrap_or(&commit["author"])["user"]["avatarUrl"]
        .as_str()
        .map(str::to_string)
}

/// Avatars des personnes d'un commit (auteur, committer, co-auteurs) : le compte GitHub lié à
/// leur adresse.
pub async fn avatars(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    requests: &[AvatarRequest],
) -> Result<Vec<AvatarResult>, Error> {
    let gh = account_of(account, token)?;
    let mut out = Vec::new();
    for batch in requests.chunks(AVATAR_BATCH) {
        let fields: String = batch
            .iter()
            .enumerate()
            .filter(|(_, r)| r.sha.chars().all(|c| c.is_ascii_hexdigit()))
            .map(|(i, r)| {
                format!(
                    "c{i}: object(oid: \"{}\") {{ ... on Commit {{ {COMMIT_PEOPLE} }} }}\n",
                    r.sha
                )
            })
            .collect();
        let query = format!(
            "query($owner: String!, $name: String!) {{ repository(owner: $owner, name: $name) {{ {fields} }} }} {COMMIT_PERSON}"
        );
        // Données partielles admises : un commit inconnu n'empêche pas les autres.
        let reply = github()
            .graphql(
                &gh,
                &query,
                json!({ "owner": hosted.owner, "name": hosted.name }),
            )
            .await
            .map_err(kit::error)?;
        let repository = &reply.data["repository"];
        for (i, request) in batch.iter().enumerate() {
            let url = avatar_in(&repository[format!("c{i}")], &request.email);
            out.push(AvatarResult {
                email: request.email.clone(),
                url,
            });
        }
    }
    Ok(out)
}

/// Requête GraphQL de Gitsune (organisations, dépôts d'un propriétaire) : données, même
/// partielles, et erreurs par alias.
pub(crate) async fn graphql(
    account: &Account,
    token: &str,
    query: &str,
    variables: Value,
) -> Result<bestiaire_connectors::github::Graphql, Error> {
    let gh = account_of(account, token)?;
    github()
        .graphql(&gh, query, variables)
        .await
        .map_err(kit::error)
}

pub async fn upload_key(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    title: &str,
    key: &str,
) -> Result<(), Error> {
    let response = client
        .post(format!("{}/user/keys", api(account)))
        .bearer_auth(token)
        .header("Accept", "application/vnd.github+json")
        .json(&json!({ "title": title, "key": key }))
        .send()
        .await
        .map_err(net_error)?;
    // GitHub répond 404 (et non 403) quand le jeton n'a pas la portée `write:public_key`.
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(err!(MissingScope, "write:public_key"));
    }
    check_status(response).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use bestiaire_connectors::github as kit_gh;

    /// Fusion faite sur GitHub : l'auteur et le co-auteur ont un compte, le committer non.
    #[test]
    fn avatar_de_la_bonne_personne() {
        let person = |email: &str, avatar: Option<&str>| json!({ "email": email, "user": avatar.map(|a| json!({ "avatarUrl": a })) });
        let commit = json!({
            "author": person("lea@exemple.fr", Some("https://a/lea")),
            "committer": person("noreply@github.com", None),
            "authors": { "nodes": [
                person("lea@exemple.fr", Some("https://a/lea")),
                person("Bob@Exemple.fr", Some("https://a/bob")),
            ] },
        });
        let avatar = |email: &str| avatar_in(&commit, email);
        assert_eq!(avatar("Lea@exemple.fr").as_deref(), Some("https://a/lea"));
        assert_eq!(avatar("noreply@github.com"), None);
        assert_eq!(avatar("bob@exemple.fr").as_deref(), Some("https://a/bob"));
        // Adresse réécrite par un `.mailmap` : celle de l'auteur.
        assert_eq!(avatar("lea@ancien.fr").as_deref(), Some("https://a/lea"));
        // Commit inconnu de GitHub.
        assert_eq!(avatar_in(&Value::Null, "lea@exemple.fr"), None);
    }

    fn account(host: &str) -> Account {
        Account {
            id: "a1".into(),
            provider: ProviderKind::Github,
            label: "Moi".into(),
            host: host.into(),
            username: "moi".into(),
            email: None,
            organization: None,
            auth: Default::default(),
            tenant: None,
            repo_filter: None,
            ssh_key_path: None,
            avatar_url: None,
            has_token: true,
            has_ssh_passphrase: false,
            is_default: false,
        }
    }

    #[test]
    fn comptes_et_adresses() {
        let dotcom = account_of(&account("github.com"), "t").unwrap();
        assert!(!dotcom.local_network);
        assert_eq!(api(&account("github.com")), "https://api.github.com");
        let ghe = account_of(&account("ghe.acme.fr"), "t").unwrap();
        assert!(ghe.local_network, "hôte saisi par l'utilisateur");
        assert_eq!(api(&account("ghe.acme.fr")), "https://ghe.acme.fr/api/v3");
        assert_eq!(
            repo_of(&HostedRepo {
                provider: ProviderKind::Github,
                host: "github.com".into(),
                owner: "a".into(),
                name: "b".into(),
                project: None,
                web_url: String::new(),
            })
            .unwrap()
            .to_string(),
            "a/b"
        );
    }

    /// Les types du kit se lisent tels quels dans le contrat commun de Gitsune.
    #[test]
    fn types_du_kit_convertis() {
        let pr: kit_gh::PullRequest = serde_json::from_value(json!({
            "id": "PR_1", "number": 42, "title": "Ajoute le graphe", "author": "alice",
            "authorAvatar": null, "sourceBranch": "feature/graphe", "targetBranch": "main",
            "url": "u", "draft": false, "state": "open", "review": "changes-requested",
            "reviewers": [ { "name": "bob", "avatarUrl": null, "state": "changes-requested" } ],
            "checks": "failure",
            "checkRuns": [ { "name": "build", "state": "success", "url": null } ],
            "comments": 3, "additions": 120, "deletions": null,
            "createdAt": 1_790_848_800, "updatedAt": 1_790_935_200
        }))
        .unwrap();
        let ours: PullRequest = kit::convert(pr).unwrap();
        assert_eq!(ours.number, 42);
        assert_eq!(ours.review, super::super::ReviewState::ChangesRequested);
        assert_eq!(ours.checks, super::super::CheckState::Failure);
        assert_eq!(ours.check_runs[0].state, super::super::CheckState::Success);
        assert_eq!(ours.created_at, 1_790_848_800);

        let issue: kit_gh::Issue = serde_json::from_value(json!({
            "id": "I_1", "number": 7, "title": "Bogue", "state": "closed",
            "stateReason": "not-planned", "author": { "login": "bob", "avatarUrl": null },
            "labels": [ { "name": "bug", "color": "d73a4a", "description": null } ],
            "assignees": [], "comments": 0, "milestone": null, "url": "u",
            "createdAt": 1, "updatedAt": 2, "closedAt": 3
        }))
        .unwrap();
        let ours: super::super::Issue = kit::convert(issue).unwrap();
        assert_eq!(ours.state, super::super::IssueState::Closed);
        assert_eq!(
            ours.state_reason,
            Some(super::super::IssueStateReason::NotPlanned)
        );
        assert_eq!(ours.labels[0].name, "bug");
        assert_eq!(ours.work_item_type, None);

        // Dans l'autre sens : une revue de Gitsune (avec `otherLine`) pour le kit.
        let review: kit_gh::ReviewSubmission = kit::convert(json!({
            "event": "request-changes", "body": "", "commitId": "abc",
            "comments": [ { "path": "a.rs", "line": 3, "side": "left", "otherLine": 4, "body": "?" } ]
        }))
        .unwrap();
        assert_eq!(review.event, kit_gh::ReviewEvent::RequestChanges);
        assert_eq!(review.comments[0].side, kit_gh::DiffSide::Left);
    }
}
