//! Revue de merge requests GitLab (API v4) : détail (MR, approbations, diffs, discussions
//! lus en parallèle), revue publiée d'un bloc (brouillons de notes puis `bulk_publish`),
//! approbation, réponses et résolution des discussions. GitLab n'a pas de « demande de
//! changements » par l'API : la fonction est masquée.

use futures::future::join_all;
use gitsune_core::types::{HostedRepo, ProviderKind};
use gitsune_core::{err, Error};
use serde_json::{json, Value};

use super::gitlab::{api, encode_project, get, parse_merge_request};
use super::review::*;
use super::{check_status, net_error, parse_time, text, unsupported, ReviewState};
use crate::accounts::Account;

/// Pages de 100 lues au plus (fichiers, discussions) : 500 de chaque.
const PAGES: u32 = 5;

fn project_url(account: &Account, hosted: &HostedRepo) -> String {
    format!(
        "{}/projects/{}",
        api(account),
        encode_project(&format!("{}/{}", hosted.owner, hosted.name))
    )
}

fn mr_url(account: &Account, hosted: &HostedRepo, iid: u64) -> String {
    format!("{}/merge_requests/{iid}", project_url(account, hosted))
}

/// Requête d'écriture (POST, PUT, DELETE) ; renvoie le JSON de la réponse (`Null` si vide).
async fn send(
    client: &reqwest::Client,
    method: reqwest::Method,
    url: &str,
    token: &str,
    body: Option<&Value>,
) -> Result<Value, Error> {
    let mut request = client.request(method, url).header("PRIVATE-TOKEN", token);
    if let Some(body) = body {
        request = request.json(body);
    }
    let response = check_status(request.send().await.map_err(net_error)?).await?;
    let bytes = response.bytes().await.map_err(net_error)?;
    Ok(serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

/// Pages successives d'une liste (`per_page=100`) ; `truncated` si la dernière lue est pleine.
async fn pages(
    client: &reqwest::Client,
    url: &str,
    token: &str,
) -> Result<(Vec<Value>, bool), Error> {
    let mut out = Vec::new();
    let separator = if url.contains('?') { '&' } else { '?' };
    for page in 1..=PAGES {
        let items = get(
            client,
            &format!("{url}{separator}per_page=100&page={page}"),
            token,
        )
        .await?;
        let items = items.as_array().cloned().unwrap_or_default();
        let full = items.len() == 100;
        out.extend(items);
        if !full {
            return Ok((out, false));
        }
    }
    Ok((out, true))
}

fn note_author(note: &Value) -> (String, Option<String>) {
    (
        text(&note["author"]["username"]).unwrap_or_default(),
        text(&note["author"]["avatar_url"]),
    )
}

pub(crate) fn parse_note(note: &Value) -> PrComment {
    let (author, author_avatar) = note_author(note);
    PrComment {
        id: note["id"].as_u64().unwrap_or(0).to_string(),
        author,
        author_avatar,
        body: text(&note["body"]).unwrap_or_default(),
        created_at: parse_time(&note["created_at"]),
        url: None,
    }
}

/// Fichier de `GET /merge_requests/:iid/diffs` (ou `/changes`) : patch sans en-têtes.
pub(crate) fn parse_diff(d: &Value) -> PrFile {
    let patch = text(&d["diff"]).filter(|p| !p.trim().is_empty());
    let count = |sign: char| {
        patch
            .as_deref()
            .map(|p| p.lines().filter(|l| l.starts_with(sign)).count() as u64)
            .unwrap_or(0)
    };
    let renamed = d["renamed_file"].as_bool().unwrap_or(false);
    PrFile {
        path: text(&d["new_path"]).unwrap_or_default(),
        previous_path: if renamed { text(&d["old_path"]) } else { None },
        status: if d["new_file"].as_bool() == Some(true) {
            "added"
        } else if d["deleted_file"].as_bool() == Some(true) {
            "removed"
        } else if renamed {
            "renamed"
        } else {
            "modified"
        }
        .into(),
        additions: count('+'),
        deletions: count('-'),
        patch,
        viewed: None,
    }
}

/// Discussions : celles d'une ligne du diff deviennent des fils ; les autres, des
/// commentaires de la conversation ; les notes système d'approbation, des revues. Une note
/// posée sur une version antérieure (autre `head_sha`) est un fil obsolète.
pub(crate) fn parse_discussions(
    discussions: &[Value],
    head_sha: &str,
) -> (Vec<PrThread>, Vec<PrEvent>) {
    let mut threads = Vec::new();
    let mut events = Vec::new();
    for discussion in discussions {
        let notes: Vec<&Value> = discussion["notes"]
            .as_array()
            .into_iter()
            .flatten()
            .collect();
        let Some(first) = notes.first() else {
            continue;
        };
        let position = &first["position"];
        if position.is_object() && first["type"] == "DiffNote" {
            let (side, line) = match position["new_line"].as_u64() {
                Some(line) => (DiffSide::Right, line),
                None => (DiffSide::Left, position["old_line"].as_u64().unwrap_or(0)),
            };
            let outdated = text(&position["head_sha"]).is_some_and(|sha| sha != head_sha);
            threads.push(PrThread {
                id: text(&discussion["id"]).unwrap_or_default(),
                path: text(&position["new_path"])
                    .or_else(|| text(&position["old_path"]))
                    .unwrap_or_default(),
                line: (!outdated && line > 0).then_some(line),
                start_line: None,
                original_line: (line > 0).then_some(line),
                side,
                outdated,
                resolved: first["resolved"].as_bool().unwrap_or(false),
                can_resolve: first["resolvable"].as_bool().unwrap_or(false),
                can_reply: true,
                comments: notes.iter().map(|n| parse_note(n)).collect(),
            });
            continue;
        }
        // Discussion générale (hors diff) : un fil sans fichier, où l'on peut répondre.
        if discussion["individual_note"] == false && !first["system"].as_bool().unwrap_or(false) {
            threads.push(PrThread {
                id: text(&discussion["id"]).unwrap_or_default(),
                path: String::new(),
                line: None,
                start_line: None,
                original_line: None,
                side: DiffSide::Right,
                outdated: false,
                resolved: first["resolved"].as_bool().unwrap_or(false),
                can_resolve: first["resolvable"].as_bool().unwrap_or(false),
                can_reply: true,
                comments: notes.iter().map(|n| parse_note(n)).collect(),
            });
            continue;
        }
        for note in notes {
            let body = text(&note["body"]).unwrap_or_default();
            let (author, author_avatar) = note_author(note);
            let system = note["system"].as_bool().unwrap_or(false);
            let state = if !system {
                None
            } else if body.starts_with("approved this merge request") {
                Some(ReviewState::Approved)
            } else if body.starts_with("requested changes") {
                Some(ReviewState::ChangesRequested)
            } else {
                // Autres notes système (poussée, libellés…) : pas dans la conversation.
                continue;
            };
            events.push(PrEvent {
                id: note["id"].as_u64().unwrap_or(0).to_string(),
                kind: if state.is_some() { "review" } else { "comment" }.into(),
                author,
                author_avatar,
                body: if state.is_some() { String::new() } else { body },
                state,
                created_at: parse_time(&note["created_at"]),
                url: None,
            });
        }
    }
    events.sort_by_key(|e| e.created_at);
    (threads, events)
}

pub async fn pr_detail(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    iid: u64,
) -> Result<PrDetail, Error> {
    let mr_url = mr_url(account, hosted, iid);
    let user_url = format!("{}/user", api(account));
    let approvals_url = format!("{mr_url}/approvals");
    let diffs_url = format!("{mr_url}/diffs");
    let discussions_url = format!("{mr_url}/discussions");
    let (mr, approvals, user, diffs, discussions) = futures::join!(
        get(client, &mr_url, token),
        get(client, &approvals_url, token),
        get(client, &user_url, token),
        pages(client, &diffs_url, token),
        pages(client, &discussions_url, token),
    );
    let mr = mr?;
    // `/diffs` date de GitLab 15.7 : avant, `/changes` (une seule réponse).
    let (diffs, diffs_truncated) = match diffs {
        Ok(diffs) => diffs,
        Err(e) if e.code == gitsune_core::ErrorCode::ProviderNotFound => {
            let changes = get(client, &format!("{mr_url}/changes"), token).await?;
            let overflow = changes["overflow"].as_bool().unwrap_or(false);
            (
                changes["changes"].as_array().cloned().unwrap_or_default(),
                overflow,
            )
        }
        Err(e) => return Err(e),
    };
    let (discussions, discussions_truncated) = discussions?;
    let viewer = user
        .ok()
        .and_then(|u| text(&u["username"]))
        .unwrap_or_default();
    Ok(parse_detail(
        &mr,
        approvals.ok().as_ref(),
        &viewer,
        diffs.iter().map(parse_diff).collect(),
        &discussions,
        diffs_truncated || discussions_truncated,
    ))
}

pub(crate) fn parse_detail(
    mr: &Value,
    approvals: Option<&Value>,
    viewer: &str,
    files: Vec<PrFile>,
    discussions: &[Value],
    truncated: bool,
) -> PrDetail {
    let summary = parse_merge_request(mr, approvals, None);
    let head_sha = text(&mr["diff_refs"]["head_sha"])
        .or_else(|| text(&mr["sha"]))
        .unwrap_or_default();
    let (threads, events) = parse_discussions(discussions, &head_sha);
    let viewer_is_author = !viewer.is_empty() && summary.author == viewer;
    PrDetail {
        id: summary.id,
        number: summary.number,
        title: summary.title,
        body: text(&mr["description"]).unwrap_or_default(),
        url: summary.url,
        author: summary.author,
        author_avatar: summary.author_avatar,
        state: summary.state,
        draft: summary.draft,
        source_branch: summary.source_branch,
        target_branch: summary.target_branch,
        base_sha: text(&mr["diff_refs"]["base_sha"]).unwrap_or_default(),
        head_sha,
        viewer: viewer.to_string(),
        viewer_is_author,
        review: summary.review,
        reviewers: summary.reviewers,
        files,
        truncated,
        missing_commits: false,
        local_diff: None,
        events,
        threads,
        features: ReviewFeatures {
            line_comments: true,
            approve: !viewer_is_author,
            request_changes: false,
            resolve_threads: true,
            viewed_sync: false,
        },
    }
}

/// Position d'une note de ligne : nouvelle ligne (ajoutée), ancienne (supprimée), ou les
/// deux pour une ligne de contexte, comme GitLab l'exige.
pub(crate) fn note_position(comment: &NewReviewComment, refs: &Value) -> Value {
    let mut position = json!({
        "position_type": "text",
        "base_sha": refs["base_sha"],
        "start_sha": refs["start_sha"],
        "head_sha": refs["head_sha"],
        "new_path": comment.path,
        "old_path": comment.path,
    });
    match comment.side {
        DiffSide::Left => position["old_line"] = json!(comment.line),
        DiffSide::Right => {
            position["new_line"] = json!(comment.line);
            if let Some(old) = comment.other_line {
                position["old_line"] = json!(old);
            }
        }
    }
    position
}

pub async fn submit_review(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    iid: u64,
    review: &ReviewSubmission,
) -> Result<(), Error> {
    if review.event == ReviewEvent::RequestChanges {
        return Err(unsupported(ProviderKind::Gitlab));
    }
    let mr_url = mr_url(account, hosted, iid);
    if !review.comments.is_empty() || !review.body.trim().is_empty() {
        // Positions rattachées aux versions lues ici (base, départ et tête de la MR).
        let mr = get(client, &mr_url, token).await?;
        let refs = &mr["diff_refs"];
        if text(&refs["head_sha"]).is_some_and(|head| head != review.commit_id) {
            return Err(err!(ProviderApi, account.host.clone())
                .detail("la merge request a changé depuis sa lecture : actualisez-la"));
        }
        let drafts_url = format!("{mr_url}/draft_notes");
        let mut bodies: Vec<Value> = review
            .comments
            .iter()
            .map(|c| json!({ "note": c.body, "position": note_position(c, refs) }))
            .collect();
        if !review.body.trim().is_empty() {
            bodies.push(json!({ "note": review.body }));
        }
        let mut created: Vec<u64> = Vec::new();
        for body in &bodies {
            match send(
                client,
                reqwest::Method::POST,
                &drafts_url,
                token,
                Some(body),
            )
            .await
            {
                Ok(draft) => created.push(draft["id"].as_u64().unwrap_or(0)),
                Err(e) => {
                    // Rien de publié : les brouillons déjà créés sont retirés.
                    join_all(created.iter().map(|id| {
                        let url = format!("{drafts_url}/{id}");
                        async move {
                            let _ = send(client, reqwest::Method::DELETE, &url, token, None).await;
                        }
                    }))
                    .await;
                    return Err(e);
                }
            }
        }
        send(
            client,
            reqwest::Method::POST,
            &format!("{drafts_url}/bulk_publish"),
            token,
            None,
        )
        .await?;
    }
    if review.event == ReviewEvent::Approve {
        send(
            client,
            reqwest::Method::POST,
            &format!("{mr_url}/approve"),
            token,
            Some(&json!({ "sha": review.commit_id })),
        )
        .await?;
    }
    Ok(())
}

pub async fn reply_thread(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    iid: u64,
    discussion: &str,
    body: &str,
) -> Result<PrComment, Error> {
    let url = format!(
        "{}/discussions/{discussion}/notes",
        mr_url(account, hosted, iid)
    );
    let note = send(
        client,
        reqwest::Method::POST,
        &url,
        token,
        Some(&json!({ "body": body })),
    )
    .await?;
    Ok(parse_note(&note))
}

pub async fn resolve_thread(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    iid: u64,
    discussion: &str,
    resolved: bool,
) -> Result<bool, Error> {
    let url = format!(
        "{}/discussions/{discussion}?resolved={resolved}",
        mr_url(account, hosted, iid)
    );
    let updated = send(client, reqwest::Method::PUT, &url, token, None).await?;
    Ok(updated["notes"][0]["resolved"]
        .as_bool()
        .unwrap_or(resolved))
}

pub async fn comment_pr(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    iid: u64,
    body: &str,
) -> Result<PrEvent, Error> {
    let url = format!("{}/notes", mr_url(account, hosted, iid));
    let note = send(
        client,
        reqwest::Method::POST,
        &url,
        token,
        Some(&json!({ "body": body })),
    )
    .await?;
    let comment = parse_note(&note);
    Ok(PrEvent {
        id: comment.id,
        kind: "comment".into(),
        author: comment.author,
        author_avatar: comment.author_avatar,
        body: comment.body,
        state: None,
        created_at: comment.created_at,
        url: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(id: u64, body: &str, extra: Value) -> Value {
        let mut n = json!({
            "id": id, "body": body, "created_at": format!("2026-10-20T1{}:00:00Z", id % 10),
            "author": { "username": "nadia", "avatar_url": "a" }, "system": false,
        });
        for (k, v) in extra.as_object().unwrap() {
            n[k] = v.clone();
        }
        n
    }

    #[test]
    fn detail_d_une_merge_request() {
        let mr = json!({
            "id": 900, "iid": 12, "title": "Pagination", "description": "Ajoute la pagination.",
            "web_url": "https://gitlab.com/o/r/-/merge_requests/12", "state": "opened",
            "draft": false, "source_branch": "feature/pages", "target_branch": "main",
            "author": { "username": "julien" }, "sha": "abc",
            "diff_refs": { "base_sha": "b1", "start_sha": "s1", "head_sha": "abc" },
            "reviewers": [{ "username": "nadia" }]
        });
        let approvals = json!({ "approved": false, "approved_by": [] });
        let position = |line: Value, head: &str| {
            json!({ "position": { "new_path": "src/a.ts", "old_path": "src/a.ts",
                "new_line": line, "old_line": 9, "head_sha": head }, "type": "DiffNote",
                "resolvable": true, "resolved": false })
        };
        let discussions = vec![
            json!({ "id": "d1", "individual_note": false, "notes": [
                note(1, "Et si la page est vide ?", position(json!(12), "abc")),
                note(2, "Corrigé.", json!({})),
            ] }),
            json!({ "id": "d2", "individual_note": false, "notes": [
                note(3, "Ancienne remarque", position(json!(null), "old")),
            ] }),
            json!({ "id": "d3", "individual_note": true, "notes": [note(4, "Merci !", json!({}))] }),
            json!({ "id": "d4", "individual_note": true, "notes": [
                note(5, "approved this merge request", json!({ "system": true })),
            ] }),
            json!({ "id": "d5", "individual_note": true, "notes": [
                note(6, "added 1 commit", json!({ "system": true })),
            ] }),
            json!({ "id": "d6", "individual_note": false, "notes": [
                note(7, "Question générale", json!({ "resolvable": true })),
                note(8, "Réponse", json!({})),
            ] }),
        ];
        let files = vec![parse_diff(&json!({
            "old_path": "src/a.ts", "new_path": "src/a.ts", "new_file": false,
            "renamed_file": false, "deleted_file": false,
            "diff": "@@ -1,2 +1,3 @@\n a\n-b\n+c\n+d\n"
        }))];
        let detail = parse_detail(&mr, Some(&approvals), "nadia", files, &discussions, false);
        assert_eq!(detail.number, 12);
        assert_eq!(detail.head_sha, "abc");
        assert_eq!(detail.body, "Ajoute la pagination.");
        assert!(!detail.viewer_is_author && detail.features.approve);
        assert!(!detail.features.request_changes);
        assert_eq!(
            (detail.files[0].additions, detail.files[0].deletions),
            (2, 1)
        );
        assert_eq!(detail.threads.len(), 3);
        // Discussion générale : un fil sans fichier ni ligne.
        let general = &detail.threads[2];
        assert!(general.path.is_empty() && general.line.is_none() && !general.outdated);
        assert_eq!(general.comments.len(), 2);
        let current = &detail.threads[0];
        assert_eq!((current.line, current.side), (Some(12), DiffSide::Right));
        assert_eq!(current.comments.len(), 2);
        assert!(current.can_resolve && !current.outdated);
        // Posée sur une autre version, sur une ligne supprimée : obsolète, côté ancien.
        let old = &detail.threads[1];
        assert!(old.outdated && old.line.is_none());
        assert_eq!((old.side, old.original_line), (DiffSide::Left, Some(9)));
        let events: Vec<(&str, Option<ReviewState>)> = detail
            .events
            .iter()
            .map(|e| (e.kind.as_str(), e.state))
            .collect();
        assert_eq!(
            events,
            [("comment", None), ("review", Some(ReviewState::Approved))]
        );
        // Sa propre MR : pas d'approbation.
        let own = parse_detail(&mr, None, "julien", Vec::new(), &[], false);
        assert!(own.viewer_is_author && !own.features.approve);
    }

    #[test]
    fn position_des_notes() {
        let refs = json!({ "base_sha": "b", "start_sha": "s", "head_sha": "h" });
        let comment = |side, line, other| NewReviewComment {
            path: "src/a.ts".into(),
            line,
            start_line: None,
            side,
            other_line: other,
            body: "x".into(),
        };
        let context = note_position(&comment(DiffSide::Right, 13, Some(12)), &refs);
        assert_eq!(
            (context["new_line"].clone(), context["old_line"].clone()),
            (json!(13), json!(12))
        );
        assert_eq!(context["head_sha"], "h");
        let added = note_position(&comment(DiffSide::Right, 14, None), &refs);
        assert!(added.get("old_line").is_none());
        let removed = note_position(&comment(DiffSide::Left, 7, None), &refs);
        assert_eq!(removed["old_line"], 7);
        assert!(removed.get("new_line").is_none());
    }
}
