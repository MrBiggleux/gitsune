//! Issues mentionnées dans un message de commit : `#12`, `owner/depot#12`, `GH-12`,
//! `AB#123` (Azure Boards) et les URL d'issues (GitHub, GitLab, Bitbucket, Azure). Lecture
//! locale, sans réseau : le graphe les affiche dans sa colonne « Issues ».

use crate::types::{IssueMention, IssueMentionKind};

/// Nombre maximal de chiffres d'un numéro (au-delà : un identifiant, pas une issue).
const MAX_DIGITS: usize = 7;

/// Mots qui ferment l'issue citée juste après (`Fixes #12`, `closes: #3`).
const CLOSING: &[&str] = &[
    "close", "closes", "closed", "fix", "fixes", "fixed", "resolve", "resolves", "resolved",
];

fn is_word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

/// Caractères d'un chemin `owner/depot` (GitLab : `groupe/sous-groupe/depot`).
fn is_path(b: u8) -> bool {
    is_word(b) || matches!(b, b'.' | b'-' | b'/')
}

/// Fin d'une URL : espace ou ponctuation qui l'entoure habituellement.
fn ends_url(b: u8) -> bool {
    b.is_ascii_whitespace() || matches!(b, b')' | b'>' | b']' | b'"' | b'\'' | b'<')
}

/// Numéro qui commence en `start` : chiffres seuls (1 à 7), suivis d'une fin de mot.
fn number_at(bytes: &[u8], start: usize) -> Option<(u64, usize)> {
    let digits = bytes[start..]
        .iter()
        .take_while(|b| b.is_ascii_digit())
        .count();
    if digits == 0 || digits > MAX_DIGITS {
        return None;
    }
    let end = start + digits;
    if bytes.get(end).is_some_and(|&b| is_word(b)) {
        return None;
    }
    let number = std::str::from_utf8(&bytes[start..end]).ok()?.parse().ok()?;
    (number > 0).then_some((number, end))
}

/// Un mot-clé de fermeture précède-t-il la mention (espaces et `:` permis entre les deux) ?
fn closes_before(bytes: &[u8], start: usize) -> bool {
    let mut end = start;
    while end > 0 && (bytes[end - 1] == b' ' || bytes[end - 1] == b'\t' || bytes[end - 1] == b':') {
        end -= 1;
    }
    if end == start {
        return false;
    }
    let mut begin = end;
    while begin > 0 && bytes[begin - 1].is_ascii_alphabetic() {
        begin -= 1;
    }
    if begin > 0 && is_word(bytes[begin - 1]) {
        return false;
    }
    let word = &bytes[begin..end];
    CLOSING
        .iter()
        .any(|k| k.as_bytes().eq_ignore_ascii_case(word))
}

/// Mention d'une URL d'issue, ou `None` (autre lien : ignoré).
fn from_url(url: &str) -> Option<(u64, Option<String>, IssueMentionKind)> {
    let rest = url.split_once("://")?.1;
    let (_, path) = rest.split_once('/')?;
    let path = path.split(['?', '#']).next().unwrap_or_default();
    let digits = |s: &str| -> Option<u64> {
        let s = s.trim_end_matches('/');
        (!s.is_empty() && s.len() <= MAX_DIGITS && s.bytes().all(|b| b.is_ascii_digit()))
            .then(|| s.parse().ok())
            .flatten()
            .filter(|n| *n > 0)
    };
    if let Some((_, id)) = path.split_once("/_workitems/edit/") {
        return Some((digits(id)?, None, IssueMentionKind::Azure));
    }
    let (repo, id) = path.rsplit_once("/issues/")?;
    let repo = repo.strip_suffix("/-").unwrap_or(repo).trim_matches('/');
    let repo = (repo.contains('/')).then(|| repo.to_string());
    Some((digits(id)?, repo, IssueMentionKind::Hash))
}

/// Mentions d'un message, sans doublon (dans l'ordre d'apparition).
pub fn mentions(message: &str) -> Vec<IssueMention> {
    let bytes = message.as_bytes();
    let mut found: Vec<IssueMention> = Vec::new();
    let mut push = |number: u64, repo: Option<String>, kind: IssueMentionKind, closes: bool| {
        let azure = kind == IssueMentionKind::Azure;
        if let Some(same) = found.iter_mut().find(|m| {
            m.number == number && m.repo == repo && (m.kind == IssueMentionKind::Azure) == azure
        }) {
            same.closes |= closes;
        } else {
            found.push(IssueMention {
                number,
                repo,
                kind,
                closes,
            });
        }
    };
    let boundary = |i: usize| i == 0 || !is_word(bytes[i - 1]);
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        // URL : une mention si c'est une issue, sinon rien (pas de `#12` d'une ancre).
        if (b == b'h' || b == b'H') && boundary(i) {
            let head = &bytes[i..bytes.len().min(i + 8)];
            if head.len() >= 7
                && (head[..7].eq_ignore_ascii_case(b"http://")
                    || head.eq_ignore_ascii_case(b"https://"))
            {
                let end = bytes[i..]
                    .iter()
                    .position(|&c| ends_url(c))
                    .map_or(bytes.len(), |p| i + p);
                if let Some((number, repo, kind)) = from_url(&message[i..end]) {
                    let closes = closes_before(bytes, i);
                    push(number, repo, kind, closes);
                }
                i = end;
                continue;
            }
        }
        // `GH-12`
        if (b == b'G' || b == b'g')
            && boundary(i)
            && bytes
                .get(i + 1)
                .is_some_and(|c| c.eq_ignore_ascii_case(&b'h'))
            && bytes.get(i + 2) == Some(&b'-')
        {
            if let Some((number, end)) = number_at(bytes, i + 3) {
                push(
                    number,
                    None,
                    IssueMentionKind::Github,
                    closes_before(bytes, i),
                );
                i = end;
                continue;
            }
        }
        if b == b'#' {
            let Some((number, end)) = number_at(bytes, i + 1) else {
                i += 1;
                continue;
            };
            let prev = (i > 0).then(|| bytes[i - 1]);
            match prev {
                // `#12` isolé (pas `&#12;`, ni `abc#12`).
                None => push(number, None, IssueMentionKind::Hash, false),
                Some(p) if !is_word(p) && p != b'&' && p != b'/' => push(
                    number,
                    None,
                    IssueMentionKind::Hash,
                    closes_before(bytes, i),
                ),
                Some(_) => {
                    // `AB#123` (Azure Boards)
                    if i >= 2 && bytes[i - 2..i].eq_ignore_ascii_case(b"AB") && boundary(i - 2) {
                        push(
                            number,
                            None,
                            IssueMentionKind::Azure,
                            closes_before(bytes, i - 2),
                        );
                    } else {
                        // `owner/depot#12`
                        let mut start = i;
                        while start > 0 && is_path(bytes[start - 1]) {
                            start -= 1;
                        }
                        let path = &message[start..i];
                        let valid = path.contains('/')
                            && !path.starts_with('/')
                            && !path.ends_with('/')
                            && !path.contains("//")
                            && (start == 0 || bytes[start - 1] != b':');
                        if valid {
                            push(
                                number,
                                Some(path.to_string()),
                                IssueMentionKind::Hash,
                                closes_before(bytes, start),
                            );
                        }
                    }
                }
            }
            i = end;
            continue;
        }
        i += 1;
    }
    found
}
