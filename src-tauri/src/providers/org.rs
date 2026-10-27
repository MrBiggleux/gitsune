//! Panneau des pull requests d'une organisation, pour tous les hébergeurs : GitHub
//! (organisations, `github_org`), GitLab (groupes, sous-groupes compris) et Azure DevOps
//! (projets d'une organisation ou d'une collection). Pour GitLab et Azure, une seule liste
//! des PR ouvertes du groupe ou du projet (quelques pages) sert à la fois au nombre de PR
//! de chaque dépôt et aux PR elles-mêmes : gardée une minute, elle n'est lue qu'une fois
//! quand l'interface demande les dépôts puis leurs PR.

use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use gitsune_core::types::{HostedRepo, ProviderKind};
use gitsune_core::{err, Error};
use serde_json::Value;

use super::github_org::{self, OrgPullRequest, OrgPullRequests, OrgRepo, OrgRepos};
use super::{azure, gitlab, parse_time, text};
use crate::accounts::Account;

/// Liste des PR ouvertes d'un groupe ou d'un projet gardée ce temps-là.
const OPEN_TTL: Duration = Duration::from_secs(60);
/// Pages de 100 lues au plus : groupes, dépôts, PR ouvertes.
const MAX_OWNER_PAGES: usize = 10;
const MAX_REPO_PAGES: usize = 100;
const MAX_PR_PAGES: usize = 20;

/// PR ouvertes lues récemment (`compte|propriétaire` → lecture, PR brutes).
type OpenCache = Mutex<HashMap<String, (Instant, Vec<Value>)>>;

fn open_cache() -> &'static OpenCache {
    static CACHE: OnceLock<OpenCache> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}

fn cache_key(account: &Account, owner: &str) -> String {
    format!("{}|{owner}", account.id)
}

fn remember(account: &Account, owner: &str, list: &[Value]) {
    if let Ok(mut cache) = open_cache().lock() {
        cache.retain(|_, (at, _)| at.elapsed() < OPEN_TTL);
        cache.insert(cache_key(account, owner), (Instant::now(), list.to_vec()));
    }
}

fn cached(account: &Account, owner: &str) -> Option<Vec<Value>> {
    let cache = open_cache().lock().ok()?;
    let (at, list) = cache.get(&cache_key(account, owner))?;
    (at.elapsed() < OPEN_TTL).then(|| list.clone())
}

/// Hébergeurs qui ont ce panneau.
pub fn supported(provider: ProviderKind) -> bool {
    matches!(
        provider,
        ProviderKind::Github | ProviderKind::Gitlab | ProviderKind::Azure
    )
}

/// Organisations (GitHub), groupes (GitLab) ou projets (Azure DevOps) du compte.
pub async fn owners(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<Vec<String>, Error> {
    match account.provider {
        ProviderKind::Github => github_org::owners(client, account, token).await,
        ProviderKind::Gitlab => gitlab_groups(client, account, token).await,
        ProviderKind::Azure => azure_projects(client, account, token).await,
        other => Err(super::unsupported(other)),
    }
}

/// Dépôts d'un propriétaire, avec leur nombre de PR ouvertes.
pub async fn repos(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    owner: &str,
) -> Result<OrgRepos, Error> {
    match account.provider {
        ProviderKind::Github => github_org::repos(client, account, token, owner).await,
        ProviderKind::Gitlab => gitlab_repos(client, account, token, owner).await,
        ProviderKind::Azure => azure_repos(client, account, token, owner).await,
        other => Err(super::unsupported(other)),
    }
}

/// PR ouvertes des dépôts donnés d'un propriétaire.
pub async fn pull_requests(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    owner: &str,
    repos: &[String],
) -> Result<OrgPullRequests, Error> {
    let list = match account.provider {
        ProviderKind::Github => {
            return github_org::pull_requests(client, account, token, owner, repos).await
        }
        ProviderKind::Gitlab => match cached(account, owner) {
            Some(list) => list,
            None => gitlab_open(client, account, token, owner).await?,
        },
        ProviderKind::Azure => match cached(account, owner) {
            Some(list) => list,
            None => azure_open(client, account, token, owner).await?,
        },
        other => return Err(super::unsupported(other)),
    };
    let wanted: HashSet<&str> = repos.iter().map(String::as_str).collect();
    let mut items: Vec<OrgPullRequest> = list
        .iter()
        .filter_map(|pr| match account.provider {
            ProviderKind::Gitlab => gitlab_item(owner, pr),
            _ => azure_item(account, pr),
        })
        .filter(|item| wanted.contains(item.repo.as_str()))
        .collect();
    items.sort_by_key(|item| std::cmp::Reverse(item.pr.updated_at));
    Ok(OrgPullRequests {
        items,
        failed: Vec::new(),
    })
}

/// Nombre de PR ouvertes par dépôt.
fn counts<'a>(names: impl Iterator<Item = String> + 'a) -> HashMap<String, u64> {
    let mut out = HashMap::new();
    for name in names {
        *out.entry(name).or_insert(0) += 1;
    }
    out
}

/* ── GitLab ─────────────────────────────────────────────────────────────────── */

/// Lit les pages d'une liste de l'API v4 (100 éléments par page).
async fn gitlab_pages(
    client: &reqwest::Client,
    token: &str,
    url: &str,
    max: usize,
) -> Result<(Vec<Value>, bool), Error> {
    let mut out = Vec::new();
    for page in 1..=max {
        let sep = if url.contains('?') { '&' } else { '?' };
        let list = gitlab::get(
            client,
            &format!("{url}{sep}per_page=100&page={page}"),
            token,
        )
        .await?;
        let items = list.as_array().cloned().unwrap_or_default();
        let last = items.len() < 100;
        out.extend(items);
        if last {
            return Ok((out, false));
        }
    }
    Ok((out, true))
}

/// Groupes dont le compte est membre (sous-groupes compris), par chemin.
async fn gitlab_groups(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<Vec<String>, Error> {
    let url = format!(
        "{}/groups?min_access_level=10&order_by=path&sort=asc",
        gitlab::api(account)
    );
    let (groups, _) = gitlab_pages(client, token, &url, MAX_OWNER_PAGES).await?;
    let mut out: Vec<String> = groups
        .iter()
        .filter_map(|g| text(&g["full_path"]))
        .collect();
    out.sort_by_key(|g| g.to_lowercase());
    Ok(out)
}

/// Chemin d'un projet relatif au groupe (`sous-groupe/projet`), sa clé dans le panneau.
fn relative(group: &str, full_path: &str) -> String {
    full_path
        .strip_prefix(group)
        .and_then(|rest| rest.strip_prefix('/'))
        .unwrap_or(full_path)
        .to_string()
}

async fn gitlab_open(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    group: &str,
) -> Result<Vec<Value>, Error> {
    let url = format!(
        "{}/groups/{}/merge_requests?state=opened&scope=all&order_by=updated_at",
        gitlab::api(account),
        gitlab::encode_project(group)
    );
    let (list, _) = gitlab_pages(client, token, &url, MAX_PR_PAGES).await?;
    remember(account, group, &list);
    Ok(list)
}

async fn gitlab_repos(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    group: &str,
) -> Result<OrgRepos, Error> {
    let projects_url = format!(
        "{}/groups/{}/projects?include_subgroups=true&archived=false&simple=true&order_by=path&sort=asc",
        gitlab::api(account),
        gitlab::encode_project(group)
    );
    let viewer = async {
        if account.username.is_empty() {
            gitlab::get(client, &format!("{}/user", gitlab::api(account)), token)
                .await
                .map(|u| text(&u["username"]).unwrap_or_default())
        } else {
            Ok(account.username.clone())
        }
    };
    let (projects, open, viewer) = futures::join!(
        gitlab_pages(client, token, &projects_url, MAX_REPO_PAGES),
        gitlab_open(client, account, token, group),
        viewer,
    );
    let (projects, truncated) = projects.map_err(|e| not_found(e, group))?;
    let open = counts(open?.iter().filter_map(|mr| gitlab_repo_of(group, mr)));
    let mut repos: Vec<OrgRepo> = projects
        .iter()
        .filter_map(|p| {
            let name = relative(group, &text(&p["path_with_namespace"])?);
            Some(OrgRepo {
                open_prs: open.get(&name).copied().unwrap_or(0),
                private: p["visibility"].as_str() != Some("public"),
                pushed_at: parse_time(&p["last_activity_at"]),
                name,
            })
        })
        .collect();
    repos.sort_by_key(|r| r.name.to_lowercase());
    Ok(OrgRepos {
        owner: group.to_string(),
        viewer: viewer.unwrap_or_default(),
        repos,
        truncated,
    })
}

/// Groupe inexistant ou inaccessible : dit lequel.
fn not_found(error: Error, owner: &str) -> Error {
    if error.code == gitsune_core::ErrorCode::ProviderNotFound {
        err!(NotFound, owner)
    } else {
        error
    }
}

/// Projet d'une merge request (`groupe/sous/projet!12` → `sous/projet`).
fn gitlab_repo_of(group: &str, mr: &Value) -> Option<String> {
    let full = text(&mr["references"]["full"])?;
    let path = full.rsplit_once('!').map(|(p, _)| p).unwrap_or(&full);
    Some(relative(group, path))
}

fn gitlab_item(group: &str, mr: &Value) -> Option<OrgPullRequest> {
    Some(OrgPullRequest {
        repo: gitlab_repo_of(group, mr)?,
        pr: gitlab::parse_merge_request(mr, None, None),
    })
}

/* ── Azure DevOps ───────────────────────────────────────────────────────────── */

/// Projets de l'organisation (ou de la collection), par nom.
async fn azure_projects(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<Vec<String>, Error> {
    let base = azure::account_base(account)?;
    let mut out = Vec::new();
    for page in 0..MAX_OWNER_PAGES {
        let data = azure::get(
            client,
            &format!(
                "{base}/_apis/projects?stateFilter=wellFormed&$top=100&$skip={}&{}",
                page * 100,
                azure::API
            ),
            token,
        )
        .await?;
        let items = data["value"].as_array().cloned().unwrap_or_default();
        out.extend(items.iter().filter_map(|p| text(&p["name"])));
        if items.len() < 100 {
            break;
        }
    }
    out.sort_by_key(|p| p.to_lowercase());
    Ok(out)
}

fn project_base(account: &Account, project: &str) -> Result<String, Error> {
    Ok(format!(
        "{}/{}",
        azure::account_base(account)?,
        azure::encode(project)
    ))
}

async fn azure_open(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    project: &str,
) -> Result<Vec<Value>, Error> {
    let base = project_base(account, project)?;
    let mut out = Vec::new();
    for page in 0..MAX_PR_PAGES {
        let data = azure::get(
            client,
            &format!(
                "{base}/_apis/git/pullrequests?searchCriteria.status=active&$top=100&$skip={}&{}",
                page * 100,
                azure::API
            ),
            token,
        )
        .await?;
        let items = data["value"].as_array().cloned().unwrap_or_default();
        let last = items.len() < 100;
        out.extend(items);
        if last {
            break;
        }
    }
    remember(account, project, &out);
    Ok(out)
}

async fn azure_repos(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    project: &str,
) -> Result<OrgRepos, Error> {
    let base = project_base(account, project)?;
    let repos_url = format!("{base}/_apis/git/repositories?{}", azure::API);
    let me_url = format!(
        "{}/_apis/connectionData?api-version=7.1-preview",
        azure::account_base(account)?
    );
    let (list, open, me) = futures::join!(
        azure::get(client, &repos_url, token),
        azure_open(client, account, token, project),
        azure::get(client, &me_url, token),
    );
    let list = list.map_err(|e| not_found(e, project))?;
    let open = counts(
        open?
            .iter()
            .filter_map(|pr| text(&pr["repository"]["name"])),
    );
    let mut repos: Vec<OrgRepo> = list["value"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| r["isDisabled"].as_bool() != Some(true))
        .filter_map(|r| {
            let name = text(&r["name"])?;
            Some(OrgRepo {
                open_prs: open.get(&name).copied().unwrap_or(0),
                private: r["project"]["visibility"].as_str() != Some("public"),
                pushed_at: parse_time(&r["project"]["lastUpdateTime"]),
                name,
            })
        })
        .collect();
    repos.sort_by_key(|r| r.name.to_lowercase());
    // Auteurs et relecteurs sont désignés par leur nom affiché : le filtre « à relire par
    // moi » compare à celui du compte.
    let viewer = me
        .ok()
        .and_then(|m| text(&m["authenticatedUser"]["providerDisplayName"]))
        .unwrap_or_default();
    Ok(OrgRepos {
        owner: project.to_string(),
        viewer,
        repos,
        truncated: false,
    })
}

fn azure_item(account: &Account, pr: &Value) -> Option<OrgPullRequest> {
    let repo = &pr["repository"];
    let name = text(&repo["name"])?;
    let project = text(&repo["project"]["name"]).unwrap_or_else(|| name.clone());
    let org = account.organization.clone().unwrap_or_default();
    let hosted = HostedRepo {
        provider: ProviderKind::Azure,
        host: account.host.clone(),
        owner: org.clone(),
        name: name.clone(),
        project: Some(project.clone()),
        web_url: format!(
            "{}/{}/_git/{}",
            azure::base(&account.host, &org),
            azure::encode(&project),
            azure::encode(&name)
        ),
    };
    Some(OrgPullRequest {
        repo: name,
        pr: azure::parse_pull_request(pr, None, &hosted),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn projets_gitlab_relatifs_au_groupe() {
        assert_eq!(relative("equipe", "equipe/paie/api"), "paie/api");
        assert_eq!(relative("equipe/paie", "equipe/paie/api"), "api");
        // Préfixe sans séparateur : pas un sous-chemin.
        assert_eq!(relative("equipe", "equipe2/api"), "equipe2/api");
        let mr = json!({ "iid": 4, "references": { "full": "equipe/paie/api!4" } });
        assert_eq!(gitlab_repo_of("equipe", &mr).as_deref(), Some("paie/api"));
        let item = gitlab_item("equipe/paie", &mr).unwrap();
        assert_eq!(item.repo, "api");
        assert_eq!(item.pr.number, 4);
    }

    #[test]
    fn comptes_par_depot() {
        let c = counts(["a", "b", "a"].into_iter().map(String::from));
        assert_eq!(c["a"], 2);
        assert_eq!(c["b"], 1);
    }

    #[test]
    fn pr_azure_avec_adresse_du_serveur() {
        let account = Account {
            id: "x".into(),
            provider: ProviderKind::Azure,
            label: "Serveur".into(),
            host: "tfs.contoso.local".into(),
            username: String::new(),
            email: None,
            organization: Some("tfs/DefaultCollection".into()),
            auth: crate::accounts::AccountAuth::Windows,
            tenant: None,
            repo_filter: None,
            ssh_key_path: None,
            avatar_url: None,
            has_token: true,
            has_ssh_passphrase: false,
            is_default: false,
        };
        let pr = json!({
            "pullRequestId": 12, "title": "Export", "status": "active",
            "createdBy": { "displayName": "Léa Martin" },
            "repository": { "name": "api", "project": { "name": "Paie" } },
            "reviewers": [{ "displayName": "Moi", "vote": 0 }]
        });
        let item = azure_item(&account, &pr).unwrap();
        assert_eq!(item.repo, "api");
        assert_eq!(
            item.pr.url,
            "https://tfs.contoso.local/tfs/DefaultCollection/Paie/_git/api/pullrequest/12"
        );
    }
}
