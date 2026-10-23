// Télécharge une distribution portable de Git (avec Git LFS) dans src-tauri/resources/git,
// livrée avec l'application : libgit2 couvre l'essentiel, mais Git LFS a besoin du vrai Git.
// Source : les archives de desktop/dugite-native (celles de GitHub Desktop).
//
//   node scripts/git-bundle.mjs              télécharge (remplace l'existant)
//   node scripts/git-bundle.mjs --if-missing ne fait rien si Git est déjà là
//
// GITHUB_TOKEN (facultatif) évite la limite de requêtes anonymes de l'API GitHub.
// GITSUNE_GIT_ARCH (facultatif) : x64 ou arm64, pour une autre architecture que la machine.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'src-tauri', 'resources', 'git');
const ifMissing = process.argv.includes('--if-missing');

/** Suffixe de l'archive pour ce système (noms des assets de dugite-native). */
function assetSuffix() {
  // GITSUNE_GIT_ARCH : architecture visée si elle diffère de la machine (macOS Intel depuis
  // un Mac Apple Silicon, en CI).
  const platform = process.platform;
  const arch = process.env.GITSUNE_GIT_ARCH || process.arch;
  const cpu = { x64: 'x64', arm64: 'arm64', ia32: 'x86', arm: 'arm' }[arch];
  const os = { win32: 'windows', darwin: 'macOS', linux: 'ubuntu' }[platform];
  if (!cpu || !os) throw new Error(`Système non pris en charge : ${platform}/${arch}`);
  return `-${os}-${cpu}.tar.gz`;
}

const gitPresent = () =>
  existsSync(join(target, 'cmd', 'git.exe')) || existsSync(join(target, 'bin', 'git'));

if (ifMissing && gitPresent()) {
  console.log('Git embarqué déjà présent :', target);
  process.exit(0);
}

const headers = { 'User-Agent': 'gitsune-git-bundle', Accept: 'application/vnd.github+json' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

const response = await fetch('https://api.github.com/repos/desktop/dugite-native/releases/latest', {
  headers,
});
if (!response.ok) throw new Error(`API GitHub : ${response.status} ${response.statusText}`);
const release = await response.json();
const suffix = assetSuffix();
const asset = release.assets.find((a) => a.name.endsWith(suffix));
if (!asset) throw new Error(`Aucune archive « *${suffix} » dans ${release.tag_name}`);

console.log(`Téléchargement de ${asset.name} (${(asset.size / 1e6).toFixed(1)} Mo)…`);
const archive = await fetch(asset.browser_download_url, {
  headers: { 'User-Agent': headers['User-Agent'] },
});
if (!archive.ok) throw new Error(`Téléchargement : ${archive.status} ${archive.statusText}`);
const file = join(tmpdir(), asset.name);
writeFileSync(file, Buffer.from(await archive.arrayBuffer()));

// Vide le dossier en gardant le README (suivi par Git).
mkdirSync(target, { recursive: true });
for (const entry of readdirSync(target)) {
  if (entry !== 'README.md') rmSync(join(target, entry), { recursive: true, force: true });
}
// `tar` est fourni par Windows 10+, macOS et Linux.
execFileSync('tar', ['-xzf', file, '-C', target], { stdio: 'inherit' });
rmSync(file, { force: true });

if (!gitPresent()) throw new Error('Archive extraite, mais git est introuvable dedans');
console.log(`Git embarqué (${release.tag_name}) prêt dans ${target}`);
