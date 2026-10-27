/**
 * Programmes lancés par Gitsune (terminal, outil de fusion) : le moteur ne lance que ceux
 * approuvés dans une confirmation native (src-tauri/src/programs.rs). Les Réglages gardent
 * ce que l'utilisateur a saisi ; avant de lancer, on fait approuver ce choix s'il a changé
 * (ou s'il date d'une version précédente).
 */
import type { MergeToolConfig } from './types';
import { backend } from './backend';

/** Commande du terminal approuvée telle que saisie (vide : terminal du système). */
export async function ensureTerminal(command: string): Promise<boolean> {
  const wanted = command.trim();
  const approved = await backend.programs();
  if ((approved.terminal ?? '') === wanted) return true;
  return backend.setTerminalCommand(wanted);
}

/** Outil de fusion approuvé tel que choisi (`null` : aucun). */
export async function ensureMergeTool(tool: MergeToolConfig | null): Promise<boolean> {
  const wanted = tool?.path.trim() ? { path: tool.path, args: tool.args } : null;
  const approved = (await backend.programs()).mergeTool;
  if (approved?.path === wanted?.path && approved?.args === wanted?.args) return true;
  return backend.setMergeTool(wanted);
}
