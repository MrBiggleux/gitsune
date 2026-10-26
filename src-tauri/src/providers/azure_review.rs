//! Revue de pull requests Azure DevOps (API 7.1) : détail (PR, fichiers de la dernière
//! itération, fils de discussion, utilisateur connecté, lus en parallèle), commentaires de
//! ligne (un fil par commentaire), vote (approuver, attendre l'auteur), réponses et statut
//! des fils. L'API ne fournit pas de patch : le diff est calculé dans la copie locale
//! (`pr_diff.rs`) par la commande, d'après les commits de la PR.

use futures::future::join_all;
use gitsune_core::types::HostedRepo;
use gitsune_core::{bail, err, Error};
use serde_json::{json, Value};

use super::azure::{base, encode, get, parse_pull_request, API};
use super::review::*;
use super::{check_status, net_error, parse_time, text, ReviewState};
use crate::accounts::Account;

fn repo_api(hosted: &HostedRepo) -> String {
    let project = hosted
        .project
        .clone()
        .unwrap_or_else(|| hosted.name.clone());
    format!(
        "{}/{}/_apis/git/repositories/{}",
        base(&hosted.owner),
        encode(&project),
        encode(&hosted.name)
    )
}

fn pr_api(hosted: &HostedRepo, id: u64) -> String {
    format!("{}/pullRequests/{id}", repo_api(hosted))
}

/// Requête d'écriture ; un PAT refusé renvoie souvent 203 et une page de connexion.
async fn send(
    client: &reqwest::Client,
    method: reqwest::Method,
    url: &str,
    token: &str,
    body: &Value,
) -> Result<Value, Error> {
    let response = client
        .request(method, url)
        .basic_auth("", Some(token))
        .header("Accept", "application/json")
        .json(body)
        .send()
        .await
        .map_err(net_error)?;
    if response.status().as_u16() == 203 {
        bail!(TokenRejected, "dev.azure.com");
    }
    check_status(response)
        .await?
        .json()
        .await
        .map_err(|e| err!(ProviderApi, "dev.azure.com").detail(e))
}

fn comment_of(c: &Value) -> PrComment {
    PrComment {
        id: c["id"].as_u64().unwrap_or(0).to_string(),
        author: text(&c["author"]["displayName"]).unwrap_or_default(),
        // Les avatars Azure exigent une authentification : non affichables tels quels.
        author_avatar: None,
        body: text(&c["content"]).unwrap_or_default(),
        created_at: parse_time(&c["publishedDate"]),
        url: None,
    }
}

/// Vote d'une mise à jour système (`CodeReviewVoteResult`) : 10 approuvé, 5 approuvé avec
/// suggestions, -5 attente de l'auteur, -10 refusé ; 0 (vote retiré) n'est pas montré.
fn vote_event(value: i64) -> Option<ReviewState> {
    match value {
        v if v > 0 => Some(ReviewState::Approved),
        v if v < 0 => Some(ReviewState::ChangesRequested),
        _ => None,
    }
}

/// Fils : ceux d'un fichier (contexte de ligne), les discussions générales (sans fichier),
/// et les votes (fils système) comme revues de la conversation.
pub(crate) fn parse_threads(threads: &[Value]) -> (Vec<PrThread>, Vec<PrEvent>) {
    let mut out = Vec::new();
    let mut events = Vec::new();
    for thread in threads {
        if thread["isDeleted"].as_bool() == Some(true) {
            continue;
        }
        let comments: Vec<&Value> = thread["comments"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|c| c["isDeleted"].as_bool() != Some(true))
            .collect();
        let Some(first) = comments.first() else {
            continue;
        };
        if first["commentType"] == "system" {
            let vote = thread["properties"]["CodeReviewVoteResult"]["$value"]
                .as_str()
                .and_then(|v| v.parse::<i64>().ok());
            if let Some(state) = vote.and_then(vote_event) {
                events.push(PrEvent {
                    id: thread["id"].as_u64().unwrap_or(0).to_string(),
                    kind: "review".into(),
                    author: text(&first["author"]["displayName"]).unwrap_or_default(),
                    author_avatar: None,
                    body: String::new(),
                    state: Some(state),
                    created_at: parse_time(&first["publishedDate"]),
                    url: None,
                });
            }
            continue;
        }
        let context = &thread["threadContext"];
        let path = text(&context["filePath"])
            .map(|p| p.trim_start_matches('/').to_string())
            .unwrap_or_default();
        let (side, start, end) = if context["rightFileEnd"].is_object() {
            (
                DiffSide::Right,
                context["rightFileStart"]["line"].as_u64(),
                context["rightFileEnd"]["line"].as_u64(),
            )
        } else {
            (
                DiffSide::Left,
                context["leftFileStart"]["line"].as_u64(),
                context["leftFileEnd"]["line"].as_u64(),
            )
        };
        let status = thread["status"].as_str().unwrap_or("active");
        out.push(PrThread {
            id: thread["id"].as_u64().unwrap_or(0).to_string(),
            path: path.clone(),
            line: if path.is_empty() { None } else { end },
            start_line: start.filter(|s| end.is_some_and(|e| *s < e)),
            original_line: end,
            side,
            outdated: false,
            resolved: !matches!(status, "active" | "pending" | "unknown"),
            can_resolve: true,
            can_reply: true,
            comments: comments.iter().map(|c| comment_of(c)).collect(),
        });
    }
    events.sort_by_key(|e| e.created_at);
    (out, events)
}

/// Fichiers de la dernière itération (sans patch : il est calculé localement).
pub(crate) fn parse_changes(changes: &Value) -> Vec<PrFile> {
    changes["changeEntries"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|c| c["item"]["isFolder"].as_bool() != Some(true))
        .map(|c| {
            let kind = c["changeType"].as_str().unwrap_or("edit");
            PrFile {
                path: text(&c["item"]["path"])
                    .unwrap_or_default()
                    .trim_start_matches('/')
                    .to_string(),
                previous_path: text(&c["originalPath"])
                    .map(|p| p.trim_start_matches('/').to_string()),
                status: if kind.contains("add") {
                    "added"
                } else if kind.contains("delete") {
                    "removed"
                } else if kind.contains("rename") {
                    "renamed"
                } else {
                    "modified"
                }
                .into(),
                additions: 0,
                deletions: 0,
                patch: None,
                viewed: None,
            }
        })
        .collect()
}

pub async fn pr_detail(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    id: u64,
) -> Result<PrDetail, Error> {
    let pr_url = format!("{}?{API}", pr_api(hosted, id));
    let threads_url = format!("{}/threads?{API}", pr_api(hosted, id));
    let iterations_url = format!("{}/iterations?{API}", pr_api(hosted, id));
    let viewer_url = format!("{}/_apis/connectionData", base(&hosted.owner));
    let (pr, threads, iterations, viewer) = futures::join!(
        get(client, &pr_url, token),
        get(client, &threads_url, token),
        get(client, &iterations_url, token),
        get(client, &viewer_url, token),
    );
    let pr = pr?;
    let last = iterations?["value"]
        .as_array()
        .and_then(|i| i.last().cloned())
        .and_then(|i| i["id"].as_u64());
    let files = match last {
        Some(iteration) => {
            let url = format!(
                "{}/iterations/{iteration}/changes?$top=2000&{API}",
                pr_api(hosted, id)
            );
            parse_changes(&get(client, &url, token).await?)
        }
        None => Vec::new(),
    };
    let threads = threads?["value"].as_array().cloned().unwrap_or_default();
    let viewer = viewer.ok();
    Ok(parse_detail(&pr, hosted, viewer.as_ref(), files, &threads))
}

pub(crate) fn parse_detail(
    pr: &Value,
    hosted: &HostedRepo,
    viewer: Option<&Value>,
    files: Vec<PrFile>,
    threads: &[Value],
) -> PrDetail {
    let summary = parse_pull_request(pr, None, hosted);
    let (threads, events) = parse_threads(threads);
    let viewer_id = viewer.and_then(|v| text(&v["authenticatedUser"]["id"]));
    let viewer_is_author = viewer_id.is_some() && viewer_id == text(&pr["createdBy"]["id"]);
    let head = text(&pr["lastMergeSourceCommit"]["commitId"]).unwrap_or_default();
    let target = text(&pr["lastMergeTargetCommit"]["commitId"]);
    PrDetail {
        id: summary.id,
        number: summary.number,
        title: summary.title,
        body: text(&pr["description"]).unwrap_or_default(),
        url: summary.url,
        author: summary.author,
        author_avatar: None,
        state: summary.state,
        draft: summary.draft,
        source_branch: summary.source_branch,
        target_branch: summary.target_branch,
        head_sha: head.clone(),
        base_sha: target.clone().unwrap_or_default(),
        viewer: viewer
            .and_then(|v| text(&v["authenticatedUser"]["providerDisplayName"]))
            .unwrap_or_default(),
        viewer_is_author,
        review: summary.review,
        reviewers: summary.reviewers,
        files,
        truncated: false,
        missing_commits: false,
        local_diff: target.filter(|_| !head.is_empty()).map(|t| (t, head)),
        events,
        threads,
        features: ReviewFeatures {
            line_comments: true,
            approve: !viewer_is_author,
            request_changes: !viewer_is_author,
            resolve_threads: true,
            viewed_sync: false,
        },
    }
}

/// Corps d'un nouveau fil : commentaire, et ligne (ou plage) d'un fichier s'il y en a une.
pub(crate) fn thread_body(content: &str, comment: Option<&NewReviewComment>) -> Value {
    let mut body = json!({
        "comments": [{ "parentCommentId": 0, "content": content, "commentType": 1 }],
        "status": 1,
    });
    if let Some(c) = comment {
        let start = c.start_line.filter(|s| *s < c.line).unwrap_or(c.line);
        let (from, to) = match c.side {
            DiffSide::Right => ("rightFileStart", "rightFileEnd"),
            DiffSide::Left => ("leftFileStart", "leftFileEnd"),
        };
        body["threadContext"] = json!({
            "filePath": format!("/{}", c.path.trim_start_matches('/')),
            from: { "line": start, "offset": 1 },
            to: { "line": c.line, "offset": 1 },
        });
    }
    body
}

pub async fn submit_review(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    id: u64,
    review: &ReviewSubmission,
) -> Result<(), Error> {
    let threads_url = format!("{}/threads?{API}", pr_api(hosted, id));
    let mut bodies: Vec<Value> = review
        .comments
        .iter()
        .map(|c| thread_body(&c.body, Some(c)))
        .collect();
    if !review.body.trim().is_empty() {
        bodies.push(thread_body(&review.body, None));
    }
    let results = join_all(
        bodies
            .iter()
            .map(|body| send(client, reqwest::Method::POST, &threads_url, token, body)),
    )
    .await;
    if let Some(error) = results.into_iter().find_map(Result::err) {
        return Err(error);
    }
    let vote = match review.event {
        ReviewEvent::Comment => return Ok(()),
        ReviewEvent::Approve => 10,
        // « Attendre l'auteur » : l'équivalent d'une demande de changements.
        ReviewEvent::RequestChanges => -5,
    };
    let viewer = get(
        client,
        &format!("{}/_apis/connectionData", base(&hosted.owner)),
        token,
    )
    .await?;
    let Some(me) = text(&viewer["authenticatedUser"]["id"]) else {
        bail!(TokenRejected, "dev.azure.com");
    };
    send(
        client,
        reqwest::Method::PUT,
        &format!("{}/reviewers/{me}?{API}", pr_api(hosted, id)),
        token,
        &json!({ "vote": vote }),
    )
    .await?;
    Ok(())
}

pub async fn reply_thread(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    id: u64,
    thread: &str,
    body: &str,
) -> Result<PrComment, Error> {
    let url = format!("{}/threads/{thread}/comments?{API}", pr_api(hosted, id));
    let comment = send(
        client,
        reqwest::Method::POST,
        &url,
        token,
        &json!({ "content": body, "parentCommentId": 1, "commentType": 1 }),
    )
    .await?;
    Ok(comment_of(&comment))
}

pub async fn resolve_thread(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    id: u64,
    thread: &str,
    resolved: bool,
) -> Result<bool, Error> {
    let url = format!("{}/threads/{thread}?{API}", pr_api(hosted, id));
    // Statuts : 1 actif, 2 résolu (« fixed »).
    let updated = send(
        client,
        reqwest::Method::PATCH,
        &url,
        token,
        &json!({ "status": if resolved { 2 } else { 1 } }),
    )
    .await?;
    Ok(updated["status"]
        .as_str()
        .map(|s| !matches!(s, "active" | "pending" | "unknown"))
        .unwrap_or(resolved))
}

pub async fn comment_pr(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    id: u64,
    body: &str,
) -> Result<PrEvent, Error> {
    let url = format!("{}/threads?{API}", pr_api(hosted, id));
    let thread = send(
        client,
        reqwest::Method::POST,
        &url,
        token,
        &thread_body(body, None),
    )
    .await?;
    let comment = comment_of(&thread["comments"][0]);
    Ok(PrEvent {
        id: comment.id,
        kind: "comment".into(),
        author: comment.author,
        author_avatar: None,
        body: comment.body,
        state: None,
        created_at: comment.created_at,
        url: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use gitsune_core::types::ProviderKind;

    fn hosted() -> HostedRepo {
        HostedRepo {
            provider: ProviderKind::Azure,
            host: "dev.azure.com".into(),
            owner: "contoso".into(),
            name: "web".into(),
            project: Some("Site".into()),
            web_url: "https://dev.azure.com/contoso/Site/_git/web".into(),
        }
    }

    fn comment(id: u64, content: &str, kind: &str) -> Value {
        json!({ "id": id, "content": content, "commentType": kind,
            "publishedDate": format!("2026-10-20T1{id}:00:00Z"),
            "author": { "displayName": "Nadia Benali", "id": "u-nadia" } })
    }

    #[test]
    fn detail_d_une_pull_request() {
        let pr = json!({
            "pullRequestId": 31, "title": "Pagination", "description": "Ajoute la pagination.",
            "status": "active", "isDraft": false,
            "sourceRefName": "refs/heads/feature/pages", "targetRefName": "refs/heads/main",
            "createdBy": { "displayName": "Julien Dupont", "id": "u-julien" },
            "lastMergeSourceCommit": { "commitId": "head1" },
            "lastMergeTargetCommit": { "commitId": "target1" },
            "reviewers": [{ "displayName": "Nadia Benali", "vote": -5 }],
            "creationDate": "2026-10-20T08:00:00Z"
        });
        let threads = vec![
            json!({ "id": 1, "status": "active", "threadContext": {
                "filePath": "/src/a.ts",
                "rightFileStart": { "line": 10, "offset": 1 }, "rightFileEnd": { "line": 12, "offset": 4 } },
                "comments": [comment(1, "Plage à revoir", "text"), comment(2, "D'accord", "text")] }),
            json!({ "id": 2, "status": "fixed", "threadContext": {
                "filePath": "/src/b.ts",
                "leftFileStart": { "line": 7, "offset": 1 }, "leftFileEnd": { "line": 7, "offset": 9 } },
                "comments": [comment(3, "Pourquoi supprimer ?", "text")] }),
            json!({ "id": 3, "status": "active", "threadContext": null,
                "comments": [comment(4, "Question générale", "text")] }),
            json!({ "id": 4, "properties": {
                    "CodeReviewThreadType": { "$value": "VoteUpdate" },
                    "CodeReviewVoteResult": { "$value": "10" } },
                "comments": [comment(5, "Nadia Benali voted 10", "system")] }),
            json!({ "id": 5, "comments": [comment(6, "Julien updated the pull request", "system")] }),
            json!({ "id": 6, "isDeleted": true, "comments": [comment(7, "x", "text")] }),
        ];
        let changes = json!({ "changeEntries": [
            { "changeType": "edit", "item": { "path": "/src/a.ts" } },
            { "changeType": "add", "item": { "path": "/src/c.ts" } },
            { "changeType": "edit", "item": { "path": "/src", "isFolder": true } }
        ] });
        let viewer = json!({ "authenticatedUser": { "id": "u-nadia", "providerDisplayName": "Nadia Benali" } });
        let detail = parse_detail(
            &pr,
            &hosted(),
            Some(&viewer),
            parse_changes(&changes),
            &threads,
        );
        assert_eq!(detail.number, 31);
        assert_eq!(detail.source_branch, "feature/pages");
        assert_eq!(detail.local_diff, Some(("target1".into(), "head1".into())));
        assert!(!detail.viewer_is_author && detail.features.request_changes);
        assert_eq!(detail.review, ReviewState::ChangesRequested);
        let files: Vec<(&str, &str)> = detail
            .files
            .iter()
            .map(|f| (f.path.as_str(), f.status.as_str()))
            .collect();
        assert_eq!(files, [("src/a.ts", "modified"), ("src/c.ts", "added")]);
        assert_eq!(detail.threads.len(), 3);
        let range = &detail.threads[0];
        assert_eq!(
            (range.path.as_str(), range.line, range.start_line),
            ("src/a.ts", Some(12), Some(10))
        );
        assert_eq!(range.side, DiffSide::Right);
        assert!(!range.resolved && range.comments.len() == 2);
        let left = &detail.threads[1];
        assert_eq!(
            (left.side, left.line, left.start_line),
            (DiffSide::Left, Some(7), None)
        );
        assert!(left.resolved);
        let general = &detail.threads[2];
        assert!(general.path.is_empty() && general.line.is_none());
        let events: Vec<Option<ReviewState>> = detail.events.iter().map(|e| e.state).collect();
        assert_eq!(events, [Some(ReviewState::Approved)]);

        // Sa propre PR : ni vote d'approbation ni attente de l'auteur.
        let author = json!({ "authenticatedUser": { "id": "u-julien" } });
        let own = parse_detail(&pr, &hosted(), Some(&author), Vec::new(), &[]);
        assert!(own.viewer_is_author && !own.features.approve && !own.features.request_changes);
    }

    #[test]
    fn corps_des_fils() {
        let new = |side, line, start| NewReviewComment {
            path: "src/a.ts".into(),
            line,
            start_line: start,
            side,
            other_line: None,
            body: "x".into(),
        };
        let range = thread_body("Plage", Some(&new(DiffSide::Right, 14, Some(12))));
        assert_eq!(range["threadContext"]["filePath"], "/src/a.ts");
        assert_eq!(range["threadContext"]["rightFileStart"]["line"], 12);
        assert_eq!(range["threadContext"]["rightFileEnd"]["line"], 14);
        assert_eq!(range["comments"][0]["content"], "Plage");
        let left = thread_body("Ligne supprimée", Some(&new(DiffSide::Left, 7, None)));
        assert_eq!(left["threadContext"]["leftFileStart"]["line"], 7);
        assert!(left["threadContext"].get("rightFileEnd").is_none());
        let general = thread_body("Synthèse", None);
        assert!(general.get("threadContext").is_none());
        assert_eq!(general["status"], 1);
        assert_eq!(vote_event(5), Some(ReviewState::Approved));
        assert_eq!(vote_event(-10), Some(ReviewState::ChangesRequested));
        assert_eq!(vote_event(0), None);
    }
}
