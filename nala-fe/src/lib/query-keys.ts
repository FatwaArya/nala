export const queryKeys = {
  provider: ['provider', 'me'] as const,
  sessions: ['sessions'] as const,
  session: (id: string) => ['sessions', id] as const,
  deepgramToken: (sessionId: string) => ['sessions', sessionId, 'deepgram-token'] as const,
  diagnose: (sessionId: string, text: string) =>
    ['diagnose', sessionId, text] as const,
  templates: ['templates'] as const,
}

