//! Filtre des noms de dépôts d'un compte (même syntaxe que `src/lib/repoPattern.ts`) :
//! motifs séparés par des espaces, virgules ou points-virgules ; `*` pour « n'importe
//! quoi » (`equipe-*`, `*-api`), sinon le nom doit contenir le texte ; `!motif` exclut. Sans
//! motif positif, tout passe (sauf les exclusions). Casse ignorée.

/// Motif découpé en morceaux littéraux (entre les `*`).
#[derive(Debug, Clone)]
struct Glob {
    parts: Vec<String>,
    /// Sans `*` : le nom contient le texte ; avec : le motif couvre tout le nom.
    anchored: bool,
}

impl Glob {
    fn new(text: &str) -> Self {
        let lower = text.to_lowercase();
        Glob {
            anchored: lower.contains('*'),
            parts: lower.split('*').map(str::to_string).collect(),
        }
    }

    fn matches(&self, name: &str) -> bool {
        if !self.anchored {
            return name.contains(&self.parts[0]);
        }
        let (first, last) = (&self.parts[0], &self.parts[self.parts.len() - 1]);
        if !name.starts_with(first.as_str()) || name.len() < first.len() + last.len() {
            return false;
        }
        if !name.ends_with(last.as_str()) {
            return false;
        }
        // Morceaux du milieu, dans l'ordre, entre le début et la fin imposés.
        let mut rest = &name[first.len()..name.len() - last.len()];
        for part in &self.parts[1..self.parts.len() - 1] {
            match rest.find(part.as_str()) {
                Some(at) => rest = &rest[at + part.len()..],
                None => return false,
            }
        }
        true
    }
}

#[derive(Debug, Clone, Default)]
pub struct RepoFilter {
    include: Vec<Glob>,
    exclude: Vec<Glob>,
}

impl RepoFilter {
    pub fn parse(text: &str) -> Self {
        let mut filter = RepoFilter::default();
        for term in text.split(|c: char| c.is_whitespace() || c == ',' || c == ';') {
            let term = term.trim();
            if term.is_empty() || term == "!" {
                continue;
            }
            match term.strip_prefix('!') {
                Some(rest) => filter.exclude.push(Glob::new(rest)),
                None => filter.include.push(Glob::new(term)),
            }
        }
        filter
    }

    /// Aucun motif : rien n'est filtré.
    pub fn is_empty(&self) -> bool {
        self.include.is_empty() && self.exclude.is_empty()
    }

    pub fn matches(&self, name: &str) -> bool {
        let name = name.to_lowercase();
        if self.exclude.iter().any(|g| g.matches(&name)) {
            return false;
        }
        self.include.is_empty() || self.include.iter().any(|g| g.matches(&name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NAMES: [&str; 5] = [
        "equipe-api",
        "equipe-web",
        "equipe-web-legacy",
        "paie-api",
        "outils",
    ];

    fn pick(text: &str) -> Vec<&'static str> {
        let filter = RepoFilter::parse(text);
        NAMES.into_iter().filter(|n| filter.matches(n)).collect()
    }

    #[test]
    fn meme_syntaxe_que_l_interface() {
        assert_eq!(pick(""), NAMES);
        assert!(RepoFilter::parse(" , ").is_empty());
        assert_eq!(pick("web"), ["equipe-web", "equipe-web-legacy"]);
        assert_eq!(
            pick("equipe-*"),
            ["equipe-api", "equipe-web", "equipe-web-legacy"]
        );
        assert_eq!(pick("*-api"), ["equipe-api", "paie-api"]);
        assert_eq!(pick("EQUIPE-API"), ["equipe-api"]);
        assert_eq!(pick("equipe-* !*legacy"), ["equipe-api", "equipe-web"]);
        assert_eq!(pick("e*w*y"), ["equipe-web-legacy"]);
        assert_eq!(pick("a*a"), Vec::<&str>::new());
        assert!(RepoFilter::parse("a.b").matches("x-a.b"));
        assert!(!RepoFilter::parse("a.b").matches("axb"));
    }
}
