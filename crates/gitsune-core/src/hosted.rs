//! Reconnaissance de l'hébergeur d'après l'URL d'un remote (HTTPS, SSH, scp-like).

use crate::types::{HostedRepo, ProviderKind};

/// Hôte, chemin (sans `.git` ni `/` aux extrémités) et protocole SSH d'une URL de remote.
fn split_url(url: &str) -> Option<(String, String, bool)> {
    let url = url.trim();
    if let Some((scheme, rest)) = url.split_once("://") {
        let ssh = scheme.eq_ignore_ascii_case("ssh") || scheme.eq_ignore_ascii_case("git+ssh");
        let (authority, path) = rest.split_once('/').unwrap_or((rest, ""));
        let host = authority.rsplit('@').next().unwrap_or(authority);
        let host = host.split(':').next().unwrap_or(host);
        return Some((host.to_ascii_lowercase(), clean_path(path), ssh));
    }
    // Forme scp : git@github.com:owner/repo.git
    let (authority, path) = url.split_once(':')?;
    if authority.contains('/') || authority.is_empty() {
        return None; // chemin local (C:\… est filtré par la présence de '\')
    }
    if path.starts_with('\\') {
        return None;
    }
    let host = authority.rsplit('@').next().unwrap_or(authority);
    Some((host.to_ascii_lowercase(), clean_path(path), true))
}

fn clean_path(path: &str) -> String {
    let path = path.trim_matches('/');
    let path = path.strip_suffix(".git").unwrap_or(path);
    decode(path.trim_end_matches('/'))
}

/// Décodage des `%XX` (noms de projets Azure DevOps avec espaces…).
fn decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
            if let Ok(v) = u8::from_str_radix(hex, 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn encode_segment(s: &str) -> String {
    s.replace(' ', "%20")
}

/// Hôte d'une URL de remote (pour associer un compte).
pub fn url_host(url: &str) -> Option<String> {
    split_url(url).map(|(host, _, _)| host)
}

/// Dépôt hébergé décrit par l'URL ; `None` pour un chemin local ou une URL illisible.
pub fn parse_remote_url(url: &str) -> Option<HostedRepo> {
    let (host, path, _ssh) = split_url(url)?;
    if host.is_empty() || path.is_empty() {
        return None;
    }
    let segments: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();

    // Azure DevOps : dev.azure.com/org/project/_git/repo, org.visualstudio.com/project/_git/repo,
    // ssh.dev.azure.com:v3/org/project/repo, vs-ssh.visualstudio.com:v3/org/project/repo.
    if host == "ssh.dev.azure.com" || host == "vs-ssh.visualstudio.com" {
        if let ["v3", org, project, repo] = segments.as_slice() {
            return Some(azure(org, project, repo));
        }
        return None;
    }
    if host == "dev.azure.com" || host.ends_with(".visualstudio.com") {
        let git = segments.iter().position(|s| *s == "_git")?;
        let repo = segments.get(git + 1)?;
        let before = &segments[..git];
        let (org, project) = if host == "dev.azure.com" {
            match before {
                [org, project] => (org.to_string(), project.to_string()),
                // dev.azure.com/org/_git/repo : projet du même nom que le dépôt
                [org] => (org.to_string(), repo.to_string()),
                _ => return None,
            }
        } else {
            let org = host.trim_end_matches(".visualstudio.com").to_string();
            let rest: Vec<&&str> = before
                .iter()
                .filter(|s| **s != "DefaultCollection")
                .collect();
            match rest.as_slice() {
                [project] => (org, project.to_string()),
                [] => (org, repo.to_string()),
                _ => return None,
            }
        };
        return Some(azure(&org, &project, repo));
    }

    // Azure DevOps Server : https://serveur/tfs/DefaultCollection/Projet/_git/Dépôt (le
    // chemin de la collection tient lieu d'organisation), ou ssh://serveur:22/….
    if let Some(git) = segments.iter().position(|s| *s == "_git") {
        let repo = segments.get(git + 1)?;
        let (collection, project) = match &segments[..git] {
            [] => return None,
            [collection] => (collection.to_string(), repo.to_string()),
            [collection @ .., project] => (collection.join("/"), project.to_string()),
        };
        let authority = web_authority(url).unwrap_or_else(|| host.clone());
        return Some(azure_server(&host, &authority, &collection, &project, repo));
    }

    if segments.len() < 2 {
        return None;
    }
    let name = segments[segments.len() - 1].to_string();
    let owner = segments[..segments.len() - 1].join("/");
    let provider = if host == "github.com" || host.contains("github") {
        ProviderKind::Github
    } else if host == "gitlab.com" || host.contains("gitlab") {
        ProviderKind::Gitlab
    } else if host == "bitbucket.org" {
        ProviderKind::Bitbucket
    } else {
        ProviderKind::Generic
    };
    // GitHub et Bitbucket : propriétaire/dépôt ; GitLab accepte des sous-groupes.
    let owner = match provider {
        ProviderKind::Github | ProviderKind::Bitbucket => {
            if segments.len() != 2 {
                return generic(&host, &path);
            }
            owner
        }
        _ => owner,
    };
    Some(HostedRepo {
        provider,
        web_url: format!("https://{host}/{owner}/{name}"),
        host,
        owner,
        name,
        project: None,
    })
}

/// Hôte et port d'une URL HTTPS (`serveur:8443`), pour l'adresse web d'un serveur ; `None`
/// pour SSH (le port y est celui de SSH).
fn web_authority(url: &str) -> Option<String> {
    let (scheme, rest) = url.trim().split_once("://")?;
    if !scheme.eq_ignore_ascii_case("https") {
        return None;
    }
    let authority = rest.split('/').next()?;
    Some(
        authority
            .rsplit('@')
            .next()
            .unwrap_or(authority)
            .to_ascii_lowercase(),
    )
}

fn azure_server(
    host: &str,
    authority: &str,
    collection: &str,
    project: &str,
    repo: &str,
) -> HostedRepo {
    let (collection, project, repo) = (decode(collection), decode(project), decode(repo));
    HostedRepo {
        provider: ProviderKind::Azure,
        host: host.to_string(),
        web_url: format!(
            "https://{authority}/{}/{}/_git/{}",
            encode_segment(&collection),
            encode_segment(&project),
            encode_segment(&repo)
        ),
        owner: collection,
        name: repo,
        project: Some(project),
    }
}

/// Même dépôt hébergé (hôte sans port, propriétaire, projet et nom, casse ignorée).
pub fn same_repo(a: &HostedRepo, b: &HostedRepo) -> bool {
    let host = |h: &str| h.split(':').next().unwrap_or(h).to_ascii_lowercase();
    let eq = |x: &str, y: &str| x.eq_ignore_ascii_case(y);
    a.provider == b.provider
        && host(&a.host) == host(&b.host)
        && eq(&a.owner, &b.owner)
        && eq(&a.name, &b.name)
        && match (&a.project, &b.project) {
            (Some(x), Some(y)) => eq(x, y),
            _ => true,
        }
}

/// Premier dépôt local (parmi `paths`, dans cet ordre) dont un remote désigne `target` :
/// clone où relire une pull request. Seule la configuration de chaque dépôt est lue, en
/// parallèle ; un chemin illisible est ignoré.
pub fn find_clone(paths: &[String], target: &HostedRepo) -> Option<String> {
    let found = crate::stats::in_parallel(paths, |path| {
        let repo = git2::Repository::open(path).ok()?;
        let names = crate::repo::strings(&repo.remotes().ok()?);
        let matches = names.iter().any(|name| {
            repo.find_remote(name)
                .ok()
                .and_then(|r| r.url().ok().map(str::to_string))
                .and_then(|url| parse_remote_url(&url))
                .is_some_and(|h| same_repo(&h, target))
        });
        matches.then(|| path.to_string())
    });
    found.into_iter().flatten().next()
}

fn generic(host: &str, path: &str) -> Option<HostedRepo> {
    let (owner, name) = path.rsplit_once('/')?;
    Some(HostedRepo {
        provider: ProviderKind::Generic,
        host: host.to_string(),
        owner: owner.to_string(),
        name: name.to_string(),
        project: None,
        web_url: format!("https://{host}/{path}"),
    })
}

fn azure(org: &str, project: &str, repo: &str) -> HostedRepo {
    let (org, project, repo) = (decode(org), decode(project), decode(repo));
    HostedRepo {
        provider: ProviderKind::Azure,
        host: "dev.azure.com".into(),
        web_url: format!(
            "https://dev.azure.com/{}/{}/_git/{}",
            encode_segment(&org),
            encode_segment(&project),
            encode_segment(&repo)
        ),
        owner: org,
        name: repo,
        project: Some(project),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(url: &str) -> HostedRepo {
        parse_remote_url(url).unwrap_or_else(|| panic!("non reconnu : {url}"))
    }

    #[test]
    fn github() {
        for url in [
            "https://github.com/MrBiggleux/gitsune.git",
            "https://github.com/MrBiggleux/gitsune",
            "https://token@github.com/MrBiggleux/gitsune/",
            "git@github.com:MrBiggleux/gitsune.git",
            "ssh://git@github.com/MrBiggleux/gitsune.git",
            "ssh://git@github.com:22/MrBiggleux/gitsune.git",
        ] {
            let r = p(url);
            assert_eq!(r.provider, ProviderKind::Github, "{url}");
            assert_eq!(
                (r.owner.as_str(), r.name.as_str()),
                ("MrBiggleux", "gitsune")
            );
            assert_eq!(r.web_url, "https://github.com/MrBiggleux/gitsune");
        }
        let ghe = p("https://github.example.com/team/app.git");
        assert_eq!(ghe.provider, ProviderKind::Github);
        assert_eq!(ghe.host, "github.example.com");
    }

    #[test]
    fn azure_devops() {
        for url in [
            "https://org@dev.azure.com/org/Mon%20Projet/_git/api",
            "https://dev.azure.com/org/Mon%20Projet/_git/api",
            "git@ssh.dev.azure.com:v3/org/Mon%20Projet/api",
            "https://org.visualstudio.com/Mon%20Projet/_git/api",
            "https://org.visualstudio.com/DefaultCollection/Mon%20Projet/_git/api",
            "org@vs-ssh.visualstudio.com:v3/org/Mon%20Projet/api",
        ] {
            let r = p(url);
            assert_eq!(r.provider, ProviderKind::Azure, "{url}");
            assert_eq!(r.owner, "org", "{url}");
            assert_eq!(r.project.as_deref(), Some("Mon Projet"), "{url}");
            assert_eq!(r.name, "api", "{url}");
            assert_eq!(r.web_url, "https://dev.azure.com/org/Mon%20Projet/_git/api");
        }
    }

    #[test]
    fn gitlab_et_autres() {
        let r = p("git@gitlab.com:groupe/sous-groupe/projet.git");
        assert_eq!(r.provider, ProviderKind::Gitlab);
        assert_eq!(r.owner, "groupe/sous-groupe");
        assert_eq!(r.name, "projet");
        let r = p("https://bitbucket.org/equipe/depot.git");
        assert_eq!(r.provider, ProviderKind::Bitbucket);
        let r = p("https://git.example.org/a/b/c.git");
        assert_eq!(r.provider, ProviderKind::Generic);
        assert_eq!(r.owner, "a/b");
    }

    #[test]
    fn chemins_locaux() {
        assert!(parse_remote_url("/srv/git/depot.git").is_none());
        assert!(parse_remote_url("file:///srv/git/depot.git").is_none());
        assert!(parse_remote_url("C:\\depots\\x").is_none());
        assert!(parse_remote_url("../autre").is_none());
        assert_eq!(
            url_host("git@github.com:a/b").as_deref(),
            Some("github.com")
        );
        assert_eq!(
            url_host("https://u@Dev.Azure.com/o/p/_git/r").as_deref(),
            Some("dev.azure.com")
        );
    }

    #[test]
    fn azure_devops_server() {
        let h = parse_remote_url("https://tfs.contoso.local/tfs/DefaultCollection/Paie/_git/api")
            .unwrap();
        assert_eq!(h.provider, ProviderKind::Azure);
        assert_eq!(h.host, "tfs.contoso.local");
        assert_eq!(h.owner, "tfs/DefaultCollection");
        assert_eq!(h.project.as_deref(), Some("Paie"));
        assert_eq!(h.name, "api");
        assert_eq!(
            h.web_url,
            "https://tfs.contoso.local/tfs/DefaultCollection/Paie/_git/api"
        );
        let port =
            parse_remote_url("https://moi@devops.local:8443/Coll/Mon%20Projet/_git/web").unwrap();
        assert_eq!(port.host, "devops.local");
        assert_eq!(port.owner, "Coll");
        assert_eq!(port.project.as_deref(), Some("Mon Projet"));
        assert_eq!(
            port.web_url,
            "https://devops.local:8443/Coll/Mon%20Projet/_git/web"
        );
        let ssh = parse_remote_url("ssh://devops.local:22/Coll/Projet/_git/web").unwrap();
        assert_eq!(ssh.web_url, "https://devops.local/Coll/Projet/_git/web");
    }

    #[test]
    fn meme_depot_heberge() {
        let a = parse_remote_url("https://github.com/Contoso/Paie-API.git").unwrap();
        let b = parse_remote_url("git@github.com:contoso/paie-api.git").unwrap();
        assert!(same_repo(&a, &b));
        let other = parse_remote_url("https://github.com/contoso/paie-web").unwrap();
        assert!(!same_repo(&a, &other));
        let azure = parse_remote_url("https://contoso.visualstudio.com/Paie/_git/api").unwrap();
        let cloud = parse_remote_url("https://dev.azure.com/contoso/Paie/_git/api").unwrap();
        assert!(same_repo(&azure, &cloud));
        let projet = parse_remote_url("https://dev.azure.com/contoso/Autre/_git/api").unwrap();
        assert!(!same_repo(&projet, &cloud));
    }
}
