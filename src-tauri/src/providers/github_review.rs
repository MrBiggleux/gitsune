//! Revue de pull requests GitHub : détail (GraphQL pour la conversation et les fils, REST
//! pour les fichiers et leurs patchs, les deux en parallèle) et actions de revue.

use gitsune_core::types::HostedRepo;
use gitsune_core::Error;
use serde_json::{json, Value};

use super::github::{api, get, parse_pull_request};
use super::github_issues::query;
use super::review::*;
use super::{check_status, net_error, parse_time, text, ReviewState};
use crate::accounts::Account;

/// Pages de 100 fichiers lues au plus (1 000 fichiers) ; au-delà, détail signalé tronqué.
const FILE_PAGES: u32 = 10;

const DETAIL_QUERY: &str = r#"
query($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      id number title body url isDraft state createdAt updatedAt additions deletions
      changedFiles headRefName baseRefName headRefOid baseRefOid reviewDecision viewerDidAuthor
      author { login avatarUrl }
      comments(last: 100) {
        nodes { id body createdAt url author { login avatarUrl } }
      }
      reviews(last: 100) {
        nodes { id body state submittedAt url author { login avatarUrl } }
      }
      reviewThreads(first: 100) {
        pageInfo { hasNextPage }
        nodes {
          id isResolved isOutdated path line startLine originalLine diffSide
          viewerCanResolve viewerCanUnresolve viewerCanReply
          comments(first: 50) {
            nodes { id body createdAt url author { login avatarUrl } }
          }
        }
      }
      latestReviews(first: 20) { nodes { state author { login avatarUrl } } }
      reviewRequests(first: 20) {
        nodes { requestedReviewer { ... on User { login avatarUrl } ... on Team { name } } }
      }
      commits(last: 1) {
        nodes { commit { statusCheckRollup { state } } }
      }
      files(first: 100) {
        pageInfo { hasNextPage endCursor }
        nodes { path viewerViewedState }
      }
    }
  }
}"#;

/// Pages suivantes de l'état « vu » des fichiers (au-delà des 100 du détail).
const VIEWED_QUERY: &str = r#"
query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      files(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { path viewerViewedState }
      }
    }
  }
}"#;

/// États « vu » d'une page de fichiers (`files` de la requête GraphQL).
fn viewed_states(files: &Value) -> Vec<(String, FileViewed)> {
    files["nodes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|node| {
            let state = match node["viewerViewedState"].as_str()? {
                "VIEWED" => FileViewed::Viewed,
                "DISMISSED" => FileViewed::Dismissed,
                _ => FileViewed::Unviewed,
            };
            Some((text(&node["path"])?, state))
        })
        .collect()
}

fn author(node: &Value) -> (String, Option<String>) {
    (
        text(&node["author"]["login"]).unwrap_or_else(|| "ghost".into()),
        text(&node["author"]["avatarUrl"]),
    )
}

pub(crate) fn parse_comment(node: &Value) -> PrComment {
    let (author, author_avatar) = author(node);
    PrComment {
        id: text(&node["id"]).unwrap_or_default(),
        author,
        author_avatar,
        body: text(&node["body"]).unwrap_or_default(),
        created_at: parse_time(&node["createdAt"]),
        url: text(&node["url"]),
    }
}

pub(crate) fn parse_thread(node: &Value) -> PrThread {
    let line = node["line"].as_u64();
    PrThread {
        id: text(&node["id"]).unwrap_or_default(),
        path: text(&node["path"]).unwrap_or_default(),
        line,
        start_line: node["startLine"].as_u64(),
        original_line: node["originalLine"].as_u64(),
        side: if node["diffSide"] == "LEFT" {
            DiffSide::Left
        } else {
            DiffSide::Right
        },
        outdated: node["isOutdated"].as_bool().unwrap_or(false) || line.is_none(),
        resolved: node["isResolved"].as_bool().unwrap_or(false),
        can_resolve: node["viewerCanResolve"].as_bool().unwrap_or(false)
            || node["viewerCanUnresolve"].as_bool().unwrap_or(false),
        can_reply: node["viewerCanReply"].as_bool().unwrap_or(false),
        comments: node["comments"]["nodes"]
            .as_array()
            .map(|c| c.iter().map(parse_comment).collect())
            .unwrap_or_default(),
    }
}

/// Conversation : commentaires généraux et revues (celles qui disent quelque chose : un
/// texte, ou une décision), dans l'ordre chronologique. Les revues en attente (brouillon
/// commencé sur le web) restent privées.
pub(crate) fn parse_events(pr: &Value) -> Vec<PrEvent> {
    let mut events: Vec<PrEvent> = Vec::new();
    for c in pr["comments"]["nodes"].as_array().into_iter().flatten() {
        let (author, author_avatar) = author(c);
        events.push(PrEvent {
            id: text(&c["id"]).unwrap_or_default(),
            kind: "comment".into(),
            author,
            author_avatar,
            body: text(&c["body"]).unwrap_or_default(),
            state: None,
            created_at: parse_time(&c["createdAt"]),
            url: text(&c["url"]),
        });
    }
    for r in pr["reviews"]["nodes"].as_array().into_iter().flatten() {
        let state = r["state"].as_str().unwrap_or("");
        let body = text(&r["body"]).unwrap_or_default();
        let decision = matches!(state, "APPROVED" | "CHANGES_REQUESTED");
        if state == "PENDING" || (!decision && body.trim().is_empty()) {
            continue;
        }
        let (author, author_avatar) = author(r);
        events.push(PrEvent {
            id: text(&r["id"]).unwrap_or_default(),
            kind: "review".into(),
            author,
            author_avatar,
            body,
            state: Some(match state {
                "APPROVED" => ReviewState::Approved,
                "CHANGES_REQUESTED" => ReviewState::ChangesRequested,
                _ => ReviewState::Commented,
            }),
            created_at: parse_time(&r["submittedAt"]),
            url: text(&r["url"]),
        });
    }
    events.sort_by_key(|e| e.created_at);
    events
}

pub(crate) fn parse_file(f: &Value) -> PrFile {
    PrFile {
        path: text(&f["filename"]).unwrap_or_default(),
        previous_path: text(&f["previous_filename"]),
        status: text(&f["status"]).unwrap_or_else(|| "modified".into()),
        additions: f["additions"].as_u64().unwrap_or(0),
        deletions: f["deletions"].as_u64().unwrap_or(0),
        patch: text(&f["patch"]),
        viewed: None,
    }
}

/// Une page de 100 fichiers (REST, patchs compris).
async fn files_page(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    page: u32,
) -> Result<Vec<PrFile>, Error> {
    let url = format!(
        "{}/repos/{}/{}/pulls/{number}/files?per_page=100&page={page}",
        api(account),
        hosted.owner,
        hosted.name
    );
    let items = get(client, &url, token).await?;
    Ok(items
        .as_array()
        .map(|items| items.iter().map(parse_file).collect())
        .unwrap_or_default())
}

/// États « vu » des fichiers au-delà des 100 premiers : curseurs suivis un à un (GraphQL ne
/// permet pas de sauter à une page), au plus autant de pages que de fichiers lus.
async fn viewed_after(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    mut page: Value,
) -> Result<Vec<(String, FileViewed)>, Error> {
    let mut extra = Vec::new();
    for _ in 1..FILE_PAGES {
        if page["hasNextPage"].as_bool() != Some(true) {
            break;
        }
        let variables = json!({
            "owner": hosted.owner, "name": hosted.name, "number": number,
            "after": page["endCursor"],
        });
        let next = query(client, account, token, VIEWED_QUERY, variables, None).await?;
        let files = &next["repository"]["pullRequest"]["files"];
        extra.extend(viewed_states(files));
        page = files["pageInfo"].clone();
    }
    Ok(extra)
}

pub async fn pr_detail(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
) -> Result<PrDetail, Error> {
    let variables = json!({ "owner": hosted.owner, "name": hosted.name, "number": number });
    // Détail (GraphQL) et première page de fichiers (REST) en parallèle.
    let (data, first) = futures::join!(
        query(client, account, token, DETAIL_QUERY, variables, None),
        files_page(client, account, token, hosted, number, 1)
    );
    let data = data?;
    let mut files = first?;
    // Plus de 100 fichiers : le nombre total (`changedFiles`) donne les pages restantes, lues
    // en parallèle, pendant que la chaîne des curseurs « vu » avance (avant : jusqu'à 19
    // allers-retours en série pour une PR de 1 000 fichiers).
    let changed = data["repository"]["pullRequest"]["changedFiles"]
        .as_u64()
        .unwrap_or(files.len() as u64);
    let pages = (changed.div_ceil(100) as u32).clamp(1, FILE_PAGES);
    let more_pages = files.len() == 100 && pages > 1;
    let viewed_page = data["repository"]["pullRequest"]["files"]["pageInfo"].clone();
    let (rest, extra) = futures::join!(
        async {
            if !more_pages {
                return Ok(Vec::new());
            }
            futures::future::try_join_all(
                (2..=pages).map(|page| files_page(client, account, token, hosted, number, page)),
            )
            .await
        },
        viewed_after(client, account, token, hosted, number, viewed_page)
    );
    files.extend(rest?.into_iter().flatten());
    let files_truncated = changed > u64::from(FILE_PAGES) * 100;
    let mut detail = parse_detail(&data, files, files_truncated);
    apply_viewed(&mut detail.files, extra?);
    Ok(detail)
}

/// Reporte des états « vu » sur les fichiers (par chemin).
fn apply_viewed(files: &mut [PrFile], states: Vec<(String, FileViewed)>) {
    let states: std::collections::HashMap<String, FileViewed> = states.into_iter().collect();
    for file in files {
        if let Some(state) = states.get(&file.path) {
            file.viewed = Some(*state);
        }
    }
}

/// Marque un fichier « vu » (ou plus) pour le relecteur (`markFileAsViewed`).
pub async fn set_file_viewed(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    pr_id: &str,
    file: &str,
    viewed: bool,
) -> Result<(), Error> {
    let mutation = if viewed {
        "markFileAsViewed"
    } else {
        "unmarkFileAsViewed"
    };
    let q = format!(
        "mutation($pr: ID!, $path: String!) {{ {mutation}(input: {{pullRequestId: $pr, path: $path}}) {{ clientMutationId }} }}"
    );
    query(
        client,
        account,
        token,
        &q,
        json!({ "pr": pr_id, "path": file }),
        None,
    )
    .await?;
    Ok(())
}

pub(crate) fn parse_detail(data: &Value, files: Vec<PrFile>, files_truncated: bool) -> PrDetail {
    let pr = &data["repository"]["pullRequest"];
    let summary = parse_pull_request(pr);
    let threads: Vec<PrThread> = pr["reviewThreads"]["nodes"]
        .as_array()
        .map(|t| t.iter().map(parse_thread).collect())
        .unwrap_or_default();
    let viewer_is_author = pr["viewerDidAuthor"].as_bool().unwrap_or(false);
    // Fichiers sans état connu (au-delà de la première page) : « non vu » d'ici la suite.
    let mut files = files;
    for file in &mut files {
        file.viewed = Some(FileViewed::Unviewed);
    }
    apply_viewed(&mut files, viewed_states(&pr["files"]));
    PrDetail {
        id: summary.id,
        number: summary.number,
        title: summary.title,
        body: text(&pr["body"]).unwrap_or_default(),
        url: summary.url,
        author: summary.author,
        author_avatar: summary.author_avatar,
        state: summary.state,
        draft: summary.draft,
        source_branch: summary.source_branch,
        target_branch: summary.target_branch,
        head_sha: text(&pr["headRefOid"]).unwrap_or_default(),
        base_sha: text(&pr["baseRefOid"]).unwrap_or_default(),
        viewer: text(&data["viewer"]["login"]).unwrap_or_default(),
        viewer_is_author,
        review: summary.review,
        reviewers: summary.reviewers,
        files,
        truncated: files_truncated
            || pr["reviewThreads"]["pageInfo"]["hasNextPage"].as_bool() == Some(true),
        missing_commits: false,
        local_diff: None,
        events: parse_events(pr),
        threads,
        features: ReviewFeatures {
            line_comments: true,
            approve: !viewer_is_author,
            request_changes: !viewer_is_author,
            resolve_threads: true,
            viewed_sync: true,
        },
    }
}

async fn post(
    client: &reqwest::Client,
    url: &str,
    token: &str,
    body: &Value,
) -> Result<Value, Error> {
    let response = client
        .post(url)
        .bearer_auth(token)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .json(body)
        .send()
        .await
        .map_err(net_error)?;
    check_status(response)
        .await?
        .json()
        .await
        .map_err(net_error)
}

/// Corps de `POST /pulls/{n}/reviews` : décision, synthèse et commentaires de ligne.
pub(crate) fn review_body(review: &ReviewSubmission) -> Value {
    let side = |s: DiffSide| if s == DiffSide::Left { "LEFT" } else { "RIGHT" };
    let comments: Vec<Value> = review
        .comments
        .iter()
        .map(|c| {
            let mut item = json!({
                "path": c.path,
                "body": c.body,
                "line": c.line,
                "side": side(c.side),
            });
            if let Some(start) = c.start_line.filter(|s| *s < c.line) {
                item["start_line"] = json!(start);
                item["start_side"] = json!(side(c.side));
            }
            item
        })
        .collect();
    let mut body = json!({
        "commit_id": review.commit_id,
        "event": match review.event {
            ReviewEvent::Comment => "COMMENT",
            ReviewEvent::Approve => "APPROVE",
            ReviewEvent::RequestChanges => "REQUEST_CHANGES",
        },
        "comments": comments,
    });
    if !review.body.trim().is_empty() {
        body["body"] = json!(review.body);
    }
    body
}

pub async fn submit_review(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    review: &ReviewSubmission,
) -> Result<(), Error> {
    let url = format!(
        "{}/repos/{}/{}/pulls/{number}/reviews",
        api(account),
        hosted.owner,
        hosted.name
    );
    match post(client, &url, token, &review_body(review)).await {
        // 422 « Can not approve your own pull request » (ou refuser) : erreur dédiée.
        Err(e)
            if e.detail
                .as_deref()
                .is_some_and(|d| d.contains("your own pull request")) =>
        {
            Err(gitsune_core::err!(OwnPullRequest))
        }
        other => other.map(|_| ()),
    }
}

pub async fn reply_thread(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    thread_id: &str,
    body: &str,
) -> Result<PrComment, Error> {
    const Q: &str = r#"mutation($thread: ID!, $body: String!) {
      addPullRequestReviewThreadReply(input: {pullRequestReviewThreadId: $thread, body: $body}) {
        comment { id body createdAt url author { login avatarUrl } }
      }
    }"#;
    let data = query(
        client,
        account,
        token,
        Q,
        json!({ "thread": thread_id, "body": body }),
        None,
    )
    .await?;
    Ok(parse_comment(
        &data["addPullRequestReviewThreadReply"]["comment"],
    ))
}

pub async fn resolve_thread(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    thread_id: &str,
    resolved: bool,
) -> Result<bool, Error> {
    let mutation = if resolved {
        "resolveReviewThread"
    } else {
        "unresolveReviewThread"
    };
    let q = format!(
        "mutation($thread: ID!) {{ {mutation}(input: {{threadId: $thread}}) {{ thread {{ isResolved }} }} }}"
    );
    let data = query(
        client,
        account,
        token,
        &q,
        json!({ "thread": thread_id }),
        None,
    )
    .await?;
    Ok(data[mutation]["thread"]["isResolved"]
        .as_bool()
        .unwrap_or(resolved))
}

pub async fn comment_pr(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    body: &str,
) -> Result<PrEvent, Error> {
    let url = format!(
        "{}/repos/{}/{}/issues/{number}/comments",
        api(account),
        hosted.owner,
        hosted.name
    );
    let c = post(client, &url, token, &json!({ "body": body })).await?;
    Ok(PrEvent {
        id: text(&c["node_id"]).unwrap_or_default(),
        kind: "comment".into(),
        author: text(&c["user"]["login"]).unwrap_or_default(),
        author_avatar: text(&c["user"]["avatar_url"]),
        body: text(&c["body"]).unwrap_or_default(),
        state: None,
        created_at: parse_time(&c["created_at"]),
        url: text(&c["html_url"]),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Réponse GraphQL (forme réelle, abrégée) : conversation, revues et fils.
    fn sample() -> Value {
        serde_json::from_str(
            r#"{
            "viewer": { "login": "relecteur" },
            "repository": { "pullRequest": {
                "id": "PR_1", "number": 42, "title": "Pagination", "body": "Ajoute la pagination.",
                "url": "https://github.com/o/r/pull/42", "isDraft": false, "state": "OPEN",
                "headRefName": "feature/pages", "baseRefName": "main", "headRefOid": "abc123",
                "reviewDecision": "REVIEW_REQUIRED", "viewerDidAuthor": false,
                "author": { "login": "autrice", "avatarUrl": "a" },
                "comments": { "nodes": [
                    { "id": "IC_2", "body": "Merci !", "createdAt": "2026-10-20T12:00:00Z",
                      "url": "u2", "author": { "login": "relecteur" } }
                ] },
                "reviews": { "nodes": [
                    { "id": "R_1", "body": "", "state": "COMMENTED",
                      "submittedAt": "2026-10-20T10:00:00Z", "author": { "login": "x" } },
                    { "id": "R_2", "body": "", "state": "APPROVED",
                      "submittedAt": "2026-10-20T11:00:00Z", "author": { "login": "y" } },
                    { "id": "R_3", "body": "brouillon", "state": "PENDING",
                      "submittedAt": null, "author": { "login": "relecteur" } }
                ] },
                "reviewThreads": { "pageInfo": { "hasNextPage": false }, "nodes": [
                    { "id": "T_1", "isResolved": false, "isOutdated": false, "path": "src/a.ts",
                      "line": 12, "startLine": null, "originalLine": 12, "diffSide": "RIGHT",
                      "viewerCanResolve": true, "viewerCanUnresolve": false,
                      "viewerCanReply": true,
                      "comments": { "nodes": [
                          { "id": "C_1", "body": "Et si la page est vide ?",
                            "createdAt": "2026-10-20T09:00:00Z", "author": { "login": "x" } }
                      ] } },
                    { "id": "T_2", "isResolved": true, "isOutdated": true, "path": "src/b.ts",
                      "line": null, "originalLine": 3, "diffSide": "LEFT",
                      "viewerCanResolve": false, "viewerCanUnresolve": true,
                      "viewerCanReply": true, "comments": { "nodes": [] } }
                ] },
                "latestReviews": { "nodes": [] }, "reviewRequests": { "nodes": [] },
                "commits": { "nodes": [] }
            } }
        }"#,
        )
        .unwrap()
    }

    #[test]
    fn detail_d_une_pr() {
        let files = vec![parse_file(&json!({
            "filename": "src/a.ts", "status": "modified", "additions": 3, "deletions": 1,
            "patch": "@@ -1,2 +1,4 @@\n a\n+b"
        }))];
        let detail = parse_detail(&sample(), files, false);
        assert_eq!(detail.number, 42);
        assert_eq!(detail.head_sha, "abc123");
        assert_eq!(detail.viewer, "relecteur");
        assert!(detail.features.approve);
        // Revue vide sans décision et brouillon écartés ; ordre chronologique.
        let kinds: Vec<&str> = detail.events.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(kinds, ["R_2", "IC_2"]);
        assert_eq!(detail.events[0].state, Some(ReviewState::Approved));
        assert_eq!(detail.threads.len(), 2);
        assert_eq!(detail.threads[0].line, Some(12));
        assert!(detail.threads[0].can_resolve && !detail.threads[0].outdated);
        assert!(detail.threads[1].outdated && detail.threads[1].resolved);
        assert_eq!(detail.threads[1].side, DiffSide::Left);
        assert_eq!(
            detail.files[0].patch.as_deref(),
            Some("@@ -1,2 +1,4 @@\n a\n+b")
        );

        // État « vu » : celui de GitHub, « non vu » à défaut ; « modifié depuis » gardé.
        assert!(detail.features.viewed_sync);
        assert_eq!(detail.files[0].viewed, Some(FileViewed::Unviewed));
        let mut seen = sample();
        seen["repository"]["pullRequest"]["files"] = json!({
            "nodes": [
                { "path": "src/a.ts", "viewerViewedState": "VIEWED" },
                { "path": "src/b.ts", "viewerViewedState": "DISMISSED" }
            ]
        });
        let files = ["src/a.ts", "src/b.ts", "src/c.ts"]
            .map(|f| parse_file(&json!({ "filename": f, "status": "modified" })))
            .to_vec();
        let states: Vec<_> = parse_detail(&seen, files, false)
            .files
            .iter()
            .map(|f| f.viewed)
            .collect();
        assert_eq!(
            states,
            [
                Some(FileViewed::Viewed),
                Some(FileViewed::Dismissed),
                Some(FileViewed::Unviewed)
            ]
        );

        // Sa propre PR : ni approbation ni demande de changements.
        let mut own = sample();
        own["repository"]["pullRequest"]["viewerDidAuthor"] = json!(true);
        let detail = parse_detail(&own, Vec::new(), false);
        assert!(!detail.features.approve && !detail.features.request_changes);
    }

    #[test]
    fn corps_de_la_revue() {
        let review = ReviewSubmission {
            event: ReviewEvent::RequestChanges,
            body: "Quelques points.".into(),
            commit_id: "abc123".into(),
            comments: vec![
                NewReviewComment {
                    path: "src/a.ts".into(),
                    line: 14,
                    start_line: Some(12),
                    side: DiffSide::Right,
                    other_line: None,
                    body: "Plage".into(),
                },
                NewReviewComment {
                    path: "src/b.ts".into(),
                    line: 3,
                    start_line: Some(3),
                    side: DiffSide::Left,
                    other_line: None,
                    body: "Ligne supprimée".into(),
                },
            ],
        };
        let body = review_body(&review);
        assert_eq!(body["event"], "REQUEST_CHANGES");
        assert_eq!(body["commit_id"], "abc123");
        assert_eq!(body["body"], "Quelques points.");
        assert_eq!(body["comments"][0]["start_line"], 12);
        assert_eq!(body["comments"][0]["side"], "RIGHT");
        // Plage d'une seule ligne : pas de start_line (GitHub la refuserait).
        assert!(body["comments"][1].get("start_line").is_none());
        assert_eq!(body["comments"][1]["side"], "LEFT");
        // Approbation sans texte : pas de champ body.
        let approve = review_body(&ReviewSubmission {
            event: ReviewEvent::Approve,
            body: " ".into(),
            commit_id: "abc".into(),
            comments: Vec::new(),
        });
        assert!(approve.get("body").is_none());
    }
}
