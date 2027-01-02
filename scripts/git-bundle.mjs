// Télécharge une distribution portable de Git (avec Git LFS) dans src-tauri/resources/git,
// livrée avec l'application : libgit2 couvre l'essentiel, mais Git LFS a besoin du vrai Git.
// Source : les archives de desktop/dugite-native (celles de GitHub Desktop).
//
//   node scripts/git-bundle.mjs              télécharge (remplace l'existant)
//   node scripts/git-bundle.mjs --if-missing ne fait rien si Git est déjà là
//   node scripts/git-bundle.mjs --lock       note les empreintes des archives des quatre
//                                            systèmes dans scripts/git-bundle.lock.json
//
// GITHUB_TOKEN (facultatif) évite la limite de requêtes anonymes de l'API GitHub.
// GITSUNE_GIT_ARCH (facultatif) : x64 ou arm64, pour une autre architecture que la machine.
// GITSUNE_GIT_TAG (facultatif) : autre version que celle figée dans git-bundle.lock.json
// (refusée sur GitHub Actions, où une empreinte figée est exigée).
// Version figée et empreintes attendues : scripts/git-bundle.lock.json, versionné. Une
// empreinte notée là est exigée (une release modifiée après coup est refusée) ; l'empreinte
// publiée avec la release est vérifiée aussi.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'src-tauri', 'resources', 'git');
const ifMissing = process.argv.includes('--if-missing');
const lockMode = process.argv.includes('--lock');
const lockFile = join(root, 'scripts', 'git-bundle.lock.json');
const lock = JSON.parse(readFileSync(lockFile, 'utf8'));

/** Suffixe de l'archive pour ce système (noms des assets de dugite-native). */
function assetSuffix(
  platform = process.platform,
  arch = process.env.GITSUNE_GIT_ARCH || process.arch,
) {
  // GITSUNE_GIT_ARCH : architecture visée si elle diffère de la machine (compilation croisée).
  const cpu = { x64: 'x64', arm64: 'arm64', ia32: 'x86', arm: 'arm' }[arch];
  const os = { win32: 'windows', darwin: 'macOS', linux: 'ubuntu' }[platform];
  if (!cpu || !os) throw new Error(`Système non pris en charge : ${platform}/${arch}`);
  return `-${os}-${cpu}.tar.gz`;
}

const gitPresent = () =>
  existsSync(join(target, 'cmd', 'git.exe')) || existsSync(join(target, 'bin', 'git'));

/**
 * Commandes que Git lance par leur nom à l'autre bout d'un transfert (clone ou push d'un
 * dépôt local) : gardées, comme le fait Git compilé avec `SKIP_DASHED_BUILT_INS`.
 */
const KEPT_LINKS = ['git', 'git-receive-pack', 'git-upload-archive', 'git-upload-pack'];

/**
 * macOS et Linux : retire de `libexec/git-core` les liens `git-add`, `git-commit`… vers `git`,
 * qui contient déjà ces commandes. Tauri copie les ressources en suivant les liens : chacun
 * devenait une copie entière de `git`, plus de 500 Mo en tout dans l'application.
 */
function removeBuiltinLinks() {
  const core = join(target, 'libexec', 'git-core');
  if (!existsSync(join(core, 'git'))) return;
  const programs = [join(core, 'git'), join(target, 'bin', 'git')].map((p) => realpathSync(p));
  let removed = 0;
  for (const name of readdirSync(core)) {
    const path = join(core, name);
    if (KEPT_LINKS.includes(name) || !lstatSync(path).isSymbolicLink()) continue;
    if (!programs.includes(realpathSync(path))) continue;
    rmSync(path);
    removed++;
  }
  // Archive organisée autrement : à revoir, plutôt que de livrer les copies sans le voir.
  if (!removed) throw new Error('Aucun lien vers git dans libexec/git-core');
  console.log(`Liens vers git retirés : ${removed}`);
}

if (ifMissing && !lockMode && gitPresent()) {
  console.log('Git embarqué déjà présent :', target);
  process.exit(0);
}

const headers = { 'User-Agent': 'gitsune-git-bundle', Accept: 'application/vnd.github+json' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

// Version figée (git-bundle.lock.json), sauf demande explicite d'une autre.
const tag = process.env.GITSUNE_GIT_TAG || lock.tag;
const pinned = tag === lock.tag;
const releaseUrl = `https://api.github.com/repos/desktop/dugite-native/releases/${
  tag ? `tags/${encodeURIComponent(tag)}` : 'latest'
}`;
const response = await fetch(releaseUrl, { headers });
if (!response.ok) throw new Error(`API GitHub : ${response.status} ${response.statusText}`);
const release = await response.json();
/** Télécharge une archive de la release et la vérifie ; renvoie ses octets et son empreinte. */
async function download(suffix) {
  const asset = release.assets.find((a) => a.name.endsWith(suffix));
  if (!asset) throw new Error(`Aucune archive « *${suffix} » dans ${release.tag_name}`);
  console.log(`Téléchargement de ${asset.name} (${(asset.size / 1e6).toFixed(1)} Mo)…`);
  const archive = await fetch(asset.browser_download_url, {
    headers: { 'User-Agent': headers['User-Agent'] },
  });
  if (!archive.ok) throw new Error(`Téléchargement : ${archive.status} ${archive.statusText}`);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const actual = createHash('sha256').update(bytes).digest('hex');

  // Empreinte publiée à côté de l'archive (`<archive>.sha256`) : archive altérée ou tronquée
  // en chemin refusée avant d'être embarquée (et signée sous macOS).
  const digestAsset = release.assets.find((a) => a.name === `${asset.name}.sha256`);
  if (digestAsset) {
    const digest = await fetch(digestAsset.browser_download_url, {
      headers: { 'User-Agent': headers['User-Agent'] },
    });
    if (!digest.ok) throw new Error(`Empreinte : ${digest.status} ${digest.statusText}`);
    const expected = (await digest.text()).trim().split(/\s+/)[0].toLowerCase();
    if (expected !== actual)
      throw new Error(`Empreinte SHA-256 différente pour ${asset.name} : ${actual} ≠ ${expected}`);
  } else {
    console.warn(`::warning::Aucune empreinte publiée pour ${asset.name}`);
  }
  // Empreinte figée dans le dépôt : protège aussi d'une release remplacée après coup.
  const locked = pinned ? lock.sha256?.[suffix] : undefined;
  if (locked && locked !== actual)
    throw new Error(`Empreinte différente de git-bundle.lock.json pour ${asset.name} : ${actual}`);
  if (!locked && !lockMode) {
    const message = `Empreinte de ${asset.name} absente de git-bundle.lock.json (lancer --lock) : ${actual}`;
    // Sur GitHub Actions (installateurs publiés), une archive sans empreinte figée est
    // refusée : autre version demandée (GITSUNE_GIT_TAG) ou verrou incomplet.
    if (process.env.GITHUB_ACTIONS) throw new Error(message);
    console.warn(`::warning::${message}`);
  }
  console.log(`Empreinte SHA-256 vérifiée (${actual.slice(0, 12)}…)`);
  return { asset, bytes, actual };
}

if (lockMode) {
  // Archives livrées : Windows x64, macOS Apple Silicon, Linux x64 et ARM64.
  const suffixes = [
    assetSuffix('win32', 'x64'),
    assetSuffix('darwin', 'arm64'),
    assetSuffix('linux', 'x64'),
    assetSuffix('linux', 'arm64'),
  ];
  const sha256 = {};
  for (const suffix of suffixes) sha256[suffix] = (await download(suffix)).actual;
  writeFileSync(
    lockFile,
    `${JSON.stringify({ ...lock, tag: release.tag_name, sha256 }, null, 2)}\n`,
  );
  console.log(`git-bundle.lock.json : ${release.tag_name}, ${suffixes.length} empreintes`);
  process.exit(0);
}

const { asset, bytes } = await download(assetSuffix());
const file = join(tmpdir(), asset.name);
writeFileSync(file, bytes);

// Vide le dossier en gardant le README (suivi par Git).
mkdirSync(target, { recursive: true });
for (const entry of readdirSync(target)) {
  if (entry !== 'README.md') rmSync(join(target, entry), { recursive: true, force: true });
}
// `tar` est fourni par Windows 10+, macOS et Linux.
execFileSync('tar', ['-xzf', file, '-C', target], { stdio: 'inherit' });
rmSync(file, { force: true });

if (!gitPresent()) throw new Error('Archive extraite, mais git est introuvable dedans');
removeBuiltinLinks();
console.log(`Git embarqué (${release.tag_name}) prêt dans ${target}`);
