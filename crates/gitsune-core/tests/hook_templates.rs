//! Modèles de hooks de l'interface (`src/lib/hookTemplates/*.sh`) exécutés pour de vrai,
//! avec `sh` et `git`, dans des dépôts temporaires : un modèle proposé aux utilisateurs doit
//! faire ce qu'il annonce, et seulement cela.
#![cfg(unix)]

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

macro_rules! template {
    ($name:literal) => {
        include_str!(concat!("../../../src/lib/hookTemplates/", $name, ".sh"))
    };
}

struct Repo {
    _dir: tempfile::TempDir,
    path: PathBuf,
}

impl Repo {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        let repo = Repo { _dir: dir, path };
        repo.git(&["init", "-q", "-b", "main"]);
        repo.git(&["config", "user.name", "Test"]);
        repo.git(&["config", "user.email", "t@example.com"]);
        repo.git(&["config", "core.autocrlf", "false"]);
        repo.write("README", "x\n");
        repo.git(&["add", "README"]);
        repo.git(&["commit", "-qm", "init"]);
        repo
    }

    fn git(&self, args: &[&str]) -> String {
        let out = Command::new("git")
            .args(args)
            .current_dir(&self.path)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?} : {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8(out.stdout).unwrap()
    }

    fn write(&self, file: &str, content: &str) {
        let path = self.path.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    fn read(&self, file: &str) -> String {
        fs::read_to_string(self.path.join(file)).unwrap()
    }

    fn stage(&self, file: &str, content: &str) {
        self.write(file, content);
        self.git(&["add", file]);
    }

    /// Contenu indexé d'un fichier.
    fn staged(&self, file: &str) -> String {
        self.git(&["show", &format!(":{file}")])
    }

    /// Lance le modèle comme Git lance un hook : depuis la racine du dépôt.
    fn run(&self, script: &str, args: &[&str], stdin: &str) -> Output {
        use std::io::Write;
        let mut child = Command::new("sh")
            .arg("-c")
            .arg(script)
            .arg("hook")
            .args(args)
            .current_dir(&self.path)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(stdin.as_bytes())
            .unwrap();
        child.wait_with_output().unwrap()
    }

    fn message(&self, text: &str) -> PathBuf {
        let path = self.path.join(".git").join("COMMIT_EDITMSG");
        fs::write(&path, text).unwrap();
        path
    }
}

fn text(out: &Output) -> String {
    format!(
        "{}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    )
}

const UNSORTED: &str = "using Zeta.Tools;\nusing System.Linq;\n\nusing System;\nusing Acme.Core;\nusing static System.Math;\nusing Alias = Acme.Core.Thing;\nglobal using Acme.Shared;\nusing System.Linq;\n\nnamespace Acme;\n\nclass A\n{\n    void M()\n    {\n        using (var s = Open()) { }\n        using var t = Open();\n    }\n}\n";

const SORTED: &str = "global using Acme.Shared;\nusing System;\nusing System.Linq;\nusing Acme.Core;\nusing Zeta.Tools;\nusing static System.Math;\nusing Alias = Acme.Core.Thing;\n\nnamespace Acme;\n\nclass A\n{\n    void M()\n    {\n        using (var s = Open()) { }\n        using var t = Open();\n    }\n}\n";

#[test]
fn tri_des_using() {
    let r = Repo::new();
    r.stage("src/A.cs", UNSORTED);
    r.stage("src/B.cs", SORTED);
    r.stage("notes.txt", "using Zeta;\nusing Alpha;\n");
    let out = r.run(template!("sort-usings"), &[], "");
    assert!(out.status.success(), "{}", text(&out));
    assert_eq!(r.staged("src/A.cs"), SORTED);
    assert_eq!(r.read("src/A.cs"), SORTED, "copie de travail alignée");
    let report = text(&out);
    assert!(report.contains("src/A.cs"));
    assert!(!report.contains("src/B.cs"), "fichier déjà trié : intact");
    assert_eq!(r.staged("notes.txt"), "using Zeta;\nusing Alpha;\n");

    // Fins de ligne CRLF conservées.
    let crlf = UNSORTED.replace('\n', "\r\n");
    r.stage("src/C.cs", &crlf);
    assert!(r.run(template!("sort-usings"), &[], "").status.success());
    assert_eq!(r.staged("src/C.cs"), SORTED.replace('\n', "\r\n"));

    // Fichier partiellement indexé : trié dans l'index, copie de travail laissée.
    r.stage("src/D.cs", UNSORTED);
    let edited = format!("{UNSORTED}// en cours\n");
    r.write("src/D.cs", &edited);
    assert!(r.run(template!("sort-usings"), &[], "").status.success());
    assert_eq!(r.staged("src/D.cs"), SORTED);
    assert_eq!(r.read("src/D.cs"), edited);
}

#[test]
fn tri_des_elements_du_projet() {
    let r = Repo::new();
    let project = "<Project Sdk=\"Microsoft.NET.Sdk\">\n  <ItemGroup>\n    <PackageReference Include=\"Serilog\" Version=\"4.0.0\" />\n    <ProjectReference Include=\"..\\Core\\Core.csproj\" />\n    <PackageReference Include=\"AutoMapper\" Version=\"13.0.1\" />\n    <PackageReference Include=\"Serilog\" Version=\"4.0.0\" />\n  </ItemGroup>\n  <ItemGroup>\n    <None Include=\"z.json\" />\n    <None Include=\"a.json\">\n      <CopyToOutputDirectory>Always</CopyToOutputDirectory>\n    </None>\n  </ItemGroup>\n</Project>\n";
    let sorted = "<Project Sdk=\"Microsoft.NET.Sdk\">\n  <ItemGroup>\n    <PackageReference Include=\"AutoMapper\" Version=\"13.0.1\" />\n    <PackageReference Include=\"Serilog\" Version=\"4.0.0\" />\n    <ProjectReference Include=\"..\\Core\\Core.csproj\" />\n  </ItemGroup>\n  <ItemGroup>\n    <None Include=\"z.json\" />\n    <None Include=\"a.json\">\n      <CopyToOutputDirectory>Always</CopyToOutputDirectory>\n    </None>\n  </ItemGroup>\n</Project>\n";
    r.stage("App/App.csproj", project);
    let out = r.run(template!("sort-csproj"), &[], "");
    assert!(out.status.success(), "{}", text(&out));
    assert_eq!(r.staged("App/App.csproj"), sorted);
    assert_eq!(r.read("App/App.csproj"), sorted);
    // Déjà trié : rien à dire.
    let again = r.run(template!("sort-csproj"), &[], "");
    assert!(!text(&again).contains("triés"));
}

#[test]
fn reference_de_ticket() {
    let r = Repo::new();
    let check = |msg: &str| {
        let file = r.message(msg);
        r.run(template!("ticket-reference"), &[file.to_str().unwrap()], "")
            .status
            .success()
    };
    assert!(check("ABC-123 : pagination des issues\n"));
    assert!(check("AB#42 corrige le tri\n"));
    assert!(check("#7 doc\n"));
    assert!(check("Merge branch 'feature/x'\n"));
    assert!(check("fixup! ABC-1 truc\n"));
    assert!(!check("fix: pas de ticket\n"));
    assert!(!check("corrige ABC-123 au milieu\n"));
    r.git(&["config", "gitsune.ticketPattern", "^PROJ-[0-9]+"]);
    assert!(check("PROJ-9 fait\n"));
    assert!(!check("ABC-123 autre projet\n"));
}

#[test]
fn ticket_tire_de_la_branche() {
    let r = Repo::new();
    r.git(&["checkout", "-qb", "feature/ABC-42-pagination"]);
    let file = r.message("Pagination des issues\n");
    let path = file.to_str().unwrap();
    assert!(r
        .run(template!("ticket-from-branch"), &[path, "message"], "")
        .status
        .success());
    assert_eq!(
        fs::read_to_string(&file).unwrap(),
        "ABC-42 Pagination des issues\n"
    );
    // Déjà présent, ou fusion : inchangé.
    assert!(r
        .run(template!("ticket-from-branch"), &[path, "message"], "")
        .status
        .success());
    assert_eq!(
        fs::read_to_string(&file).unwrap(),
        "ABC-42 Pagination des issues\n"
    );
    let merge = r.message("Merge branch 'main'\n");
    assert!(r
        .run(
            template!("ticket-from-branch"),
            &[merge.to_str().unwrap(), "merge"],
            ""
        )
        .status
        .success());
    assert_eq!(fs::read_to_string(&merge).unwrap(), "Merge branch 'main'\n");
}

#[test]
fn messages_et_qualite() {
    let r = Repo::new();
    let conventional = |msg: &str| {
        let file = r.message(msg);
        r.run(
            template!("conventional-commits"),
            &[file.to_str().unwrap()],
            "",
        )
        .status
        .success()
    };
    assert!(conventional("feat(ui): bouton\n"));
    assert!(conventional("fix!: rupture\n"));
    assert!(!conventional("Ajoute un bouton\n"));

    r.stage("a.txt", "propre\n");
    assert!(r.run(template!("diff-check"), &[], "").status.success());
    r.stage("b.txt", "espaces   \n");
    assert!(!r.run(template!("diff-check"), &[], "").status.success());
    r.git(&["reset", "-q", "b.txt"]);

    r.git(&["config", "gitsune.maxFileSize", "10"]);
    r.stage("gros.bin", "0123456789abcdef");
    let out = r.run(template!("large-files"), &[], "");
    assert!(!out.status.success());
    assert!(text(&out).contains("gros.bin"));
    r.git(&["reset", "-q", "gros.bin"]);
    assert!(r.run(template!("large-files"), &[], "").status.success());

    r.stage("config.js", "const key = 'AKIAABCDEFGHIJKLMNOP';\n");
    let out = r.run(template!("secrets"), &[], "");
    assert!(!out.status.success());
    assert!(
        !text(&out).contains("AKIAABCDEFGHIJKLMNOP"),
        "secret jamais affiché en entier"
    );
    r.git(&["reset", "-q", "config.js"]);
    assert!(r.run(template!("secrets"), &[], "").status.success());
}

#[test]
fn branches_protegees_et_dependances() {
    let r = Repo::new();
    let line = |remote: &str| format!("refs/heads/x {0} {remote} {0}\n", "1".repeat(40));
    let push = |stdin: &str| r.run(template!("protect-branches"), &["origin", "url"], stdin);
    assert!(!push(&line("refs/heads/main")).status.success());
    assert!(push(&line("refs/heads/feature/a")).status.success());
    r.git(&["config", "gitsune.protectedPushBranches", "develop"]);
    assert!(push(&line("refs/heads/main")).status.success());
    assert!(!push(&line("refs/heads/develop")).status.success());

    // post-merge : sans ORIG_HEAD, rien à signaler, et jamais d'échec.
    let out = r.run(template!("dependencies-changed"), &["0"], "");
    assert!(out.status.success());
    let _ = Path::new("");
}

/// Corps d'un modèle ajouté à un hook existant, comme le fait l'interface (`addTemplate` de
/// `src/lib/hookTemplates.ts`) : sans `#!` ni `exit 0` final, dans un sous-shell.
fn section(script: &str) -> String {
    let body = script.split_once('\n').map_or(script, |(_, rest)| rest);
    let body = body.trim_end();
    let body = body.strip_suffix("exit 0").unwrap_or(body).trim_end();
    format!("(\n{body}\n) || exit 1\n")
}

#[test]
fn modeles_combines_dans_un_hook() {
    let r = Repo::new();
    let hook = format!(
        "#!/bin/sh\n{}{}exit 0\n",
        section(template!("ticket-reference")),
        section(template!("conventional-commits"))
    );
    let check = |msg: &str| {
        let file = r.message(msg);
        r.run(&hook, &[file.to_str().unwrap()], "").status.success()
    };
    // Chaque modèle s'applique : il faut les deux conditions.
    r.git(&[
        "config",
        "gitsune.ticketPattern",
        "^(feat|fix)\\(ABC-[0-9]+\\)",
    ]);
    assert!(check("feat(ABC-12): pagination\n"));
    assert!(!check("feat: sans ticket\n"), "premier modèle");
    r.git(&["config", "gitsune.ticketPattern", "ABC-[0-9]+"]);
    assert!(!check("ABC-12 pas conventionnel\n"), "second modèle");
    // Les deux tris dans un même pre-commit.
    let pre_commit = format!(
        "#!/bin/sh\n{}{}exit 0\n",
        section(template!("sort-usings")),
        section(template!("sort-csproj"))
    );
    r.stage("A.cs", UNSORTED);
    r.stage("A.csproj", "<Project>\n  <ItemGroup>\n    <None Include=\"b\" />\n    <None Include=\"a\" />\n  </ItemGroup>\n</Project>\n");
    assert!(r.run(&pre_commit, &[], "").status.success());
    assert_eq!(r.staged("A.cs"), SORTED);
    assert!(r
        .staged("A.csproj")
        .contains("<None Include=\"a\" />\n    <None Include=\"b\" />"));
}
