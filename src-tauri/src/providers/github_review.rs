//! Revue des pull requests GitHub par le module partagé du kit du Bestiaire
//! (`bestiaire_connectors::github`) : détail (GraphQL et fichiers REST en parallèle, états
//! « vu »), revue d'un bloc avec ses commentaires de ligne, réponses et résolution des fils,
//! commentaire de la conversation. Enveloppe seulement : types et erreurs du kit convertis
//! vers le contrat commun (`review.rs`). Une approbation de sa propre PR donne
//! `ownPullRequest` (GitHub met ce refus dans `errors[]`, que le kit lit).

use gitsune_core::types::HostedRepo;
use gitsune_core::Error;

use super::github::{account_of, github, repo_of};
use super::{PrComment, PrDetail, PrEvent, ReviewSubmission};
use crate::accounts::Account;
use crate::kit;

pub async fn pr_detail(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
) -> Result<PrDetail, Error> {
    let gh = account_of(account, token)?;
    let detail = github()
        .pull_request(&gh, &repo_of(hosted)?, number)
        .await
        .map_err(kit::error)?;
    kit::convert(detail)
}

/// Marque un fichier comme vu (ou non) chez GitHub (`pr_id` : identifiant GraphQL de la PR).
pub async fn set_file_viewed(
    account: &Account,
    token: &str,
    pr_id: &str,
    file: &str,
    viewed: bool,
) -> Result<(), Error> {
    let gh = account_of(account, token)?;
    github()
        .set_file_viewed(&gh, pr_id, file, viewed)
        .await
        .map_err(kit::error)
}

pub async fn submit_review(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    review: &ReviewSubmission,
) -> Result<(), Error> {
    let gh = account_of(account, token)?;
    github()
        .submit_review(&gh, &repo_of(hosted)?, number, &kit::convert(review)?)
        .await
        .map_err(kit::error)
}

pub async fn reply_thread(
    account: &Account,
    token: &str,
    thread_id: &str,
    body: &str,
) -> Result<PrComment, Error> {
    let gh = account_of(account, token)?;
    let comment = github()
        .reply_thread(&gh, thread_id, body)
        .await
        .map_err(kit::error)?;
    kit::convert(comment)
}

pub async fn resolve_thread(
    account: &Account,
    token: &str,
    thread_id: &str,
    resolved: bool,
) -> Result<bool, Error> {
    let gh = account_of(account, token)?;
    github()
        .resolve_thread(&gh, thread_id, resolved)
        .await
        .map_err(kit::error)
}

pub async fn comment_pr(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    body: &str,
) -> Result<PrEvent, Error> {
    let gh = account_of(account, token)?;
    let event = github()
        .comment_pull_request(&gh, &repo_of(hosted)?, number, body)
        .await
        .map_err(kit::error)?;
    kit::convert(event)
}
