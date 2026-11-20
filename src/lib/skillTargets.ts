import type { SkillTarget, SourcesInfo } from './types';

/**
 * Dossiers de skills de l'utilisateur, valables dans tous les dépôts : celui de Claude Code,
 * celui de GitHub Copilot, et le dossier commun à plusieurs assistants (`~/.agents/skills`).
 */
export const SKILL_TARGETS: readonly SkillTarget[] = ['claude', 'copilot', 'agents'];

/** Chemin court affiché (`~/.claude/skills`…), le même sur tous les systèmes. */
export const skillDir = (target: SkillTarget) => `~/.${target}/skills`;

/** Chemin réel du dossier d'après le moteur, sinon le chemin court. */
export function targetDir(info: SourcesInfo | null, target: SkillTarget): string {
  if (!info) return skillDir(target);
  const dirs: Record<SkillTarget, string> = {
    claude: info.claudeDir,
    copilot: info.copilotDir,
    agents: info.agentsDir,
  };
  return dirs[target] || skillDir(target);
}
