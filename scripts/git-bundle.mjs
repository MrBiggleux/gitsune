// Télécharge une distribution portable de Git (avec Git LFS) dans src-tauri/resources/git,
// livrée avec l'application : libgit2 couvre l'essentiel, mais Git LFS a besoin du vrai Git.
// Source : les archives de desktop/dugite-native (celles de GitHub Desktop).
//
//   node scripts/git-bundle.mjs              télécharge (remplace l'existant)
//   node scripts/git-bundle.mjs --if-missing ne fait rien si Git est déjà là
//
// GITHUB_TOKEN (facultatif) évite la limite de requêtes anonymes de l'API GitHub.
// GITSUNE_GIT_ARCH (facultatif) : x64 ou arm64, pour une autre architecture que la machine.
// GITSUNE_GIT_TAG (facultatif) : version de dugite-native à prendre (sinon la dernière).
// L'archive est vérifiée d'après son empreinte SHA-256 publiée avec la release.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'src-tauri', 'resources', 'git');
const ifMissing = process.argv.includes('--if-missing');

/** Suffixe de l'archive pour ce système (noms des assets de dugite-native). */
function assetSuffix() {
  // GITSUNE_GIT_ARCH : architecture visée si elle diffère de la machine (compilation croisée).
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

const tag = process.env.GITSUNE_GIT_TAG;
const releaseUrl = `https://api.github.com/repos/desktop/dugite-native/releases/${
  tag ? `tags/${encodeURIComponent(tag)}` : 'latest'
}`;
const response = await fetch(releaseUrl, { headers });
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
const bytes = Buffer.from(await archive.arrayBuffer());

// Empreinte publiée à côté de l'archive (`<archive>.sha256`) : archive altérée ou tronquée
// en chemin refusée avant d'être embarquée (et signée sous macOS).
const digestAsset = release.assets.find((a) => a.name === `${asset.name}.sha256`);
if (digestAsset) {
  const digest = await fetch(digestAsset.browser_download_url, {
    headers: { 'User-Agent': headers['User-Agent'] },
  });
  if (!digest.ok) throw new Error(`Empreinte : ${digest.status} ${digest.statusText}`);
  const expected = (await digest.text()).trim().split(/\s+/)[0].toLowerCase();
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (expected !== actual)
    throw new Error(`Empreinte SHA-256 différente pour ${asset.name} : ${actual} ≠ ${expected}`);
  console.log(`Empreinte SHA-256 vérifiée (${actual.slice(0, 12)}…)`);
} else {
  console.warn(`::warning::Aucune empreinte publiée pour ${asset.name} : archive non vérifiée`);
}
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
console.log(`Git embarqué (${release.tag_name}) prêt dans ${target}`);
