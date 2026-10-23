/** Système de l'utilisateur, vu de l'interface (pour les options propres à Windows). */
export const isWindows =
  typeof navigator !== 'undefined' &&
  /Win/i.test(
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
      navigator.platform ??
      navigator.userAgent,
  );
