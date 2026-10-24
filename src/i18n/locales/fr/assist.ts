/** Aides IA : réglages (fournisseur, modèle, clé) et rédaction des messages de commit. */
export const assist = {
  intro:
    'Gitsune peut rédiger vos messages de commit avec Claude, le modèle d’Anthropic. Rien n’est envoyé tant que vous ne le demandez pas : pour un message de commit, seuls le diff indexé et les résumés des derniers commits partent vers l’API d’Anthropic, avec votre clé.',
  provider: 'Fournisseur',
  providerDesc: 'Désactivées, les aides IA n’envoient rien.',
  off: 'Désactivées',
  anthropic: 'Claude (Anthropic)',
  model: 'Modèle',
  modelDesc:
    'Prix par million de jetons (entrée / sortie), facturés par Anthropic sur votre compte. Un message de commit en utilise quelques milliers.',
  modelHints: {
    'claude-haiku-5-5': 'Le plus rapide et le moins cher',
    'claude-sonnet-5-5': 'Rapide et plus fin',
    'claude-opus-5-5': 'Le plus capable',
  },
  key: 'Clé d’API',
  keyDesc: 'Rangée dans le trousseau du système, jamais dans un fichier.',
  keySaved: 'Clé enregistrée dans le trousseau',
  keyPlaceholder: 'sk-ant-…',
  createKey: 'Créer une clé',
  save: 'Enregistrer',
  verify: 'Vérifier',
  remove: 'Supprimer la clé',
  verified: 'Clé valide',
  saved: 'Clé enregistrée',
  removed: 'Clé supprimée',
  checkFailed: 'Clé non vérifiée',
  saveFailed: 'Enregistrement de la clé impossible',
  commit: {
    generate: 'Rédiger le message avec l’IA',
    stop: 'Rédaction en cours : cliquer pour arrêter',
    setup: 'Aides IA à configurer (Réglages › IA)',
    nothingStaged: 'Indexez d’abord des modifications',
    failed: 'Rédaction du message impossible',
    replaceTitle: 'Remplacer le message ?',
    replaceMessage: 'Le message déjà saisi sera remplacé par celui que propose l’IA.',
    replace: 'Remplacer',
    truncated: {
      one: 'Diff trop long : {count} fichier n’a été envoyé qu’en résumé ({files})',
      other: 'Diff trop long : {count} fichiers n’ont été envoyés qu’en résumé ({files})',
    },
  },
};
