/** Messages échangés avec le worker d'orthographe (`worker.ts`). */
export type SpellRequest =
  | { type: 'check'; id: number; langs: string[]; words: string[] }
  | { type: 'suggest'; id: number; langs: string[]; word: string };

export type SpellResponse =
  | { type: 'check'; id: number; wrong: string[] }
  | { type: 'suggest'; id: number; suggestions: string[] };
