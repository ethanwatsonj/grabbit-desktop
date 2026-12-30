/**
 * When a chat was last active: its newest message, from the user or the agent.
 * Sidebar order follows this, so opening or re-saving a chat never moves it.
 */
export function lastChatActivity(messages: ReadonlyArray<{ createdAt: number }>, fallback: number): number {
  if (messages.length === 0) return fallback
  return messages.reduce((latest, m) => Math.max(latest, m.createdAt), 0)
}
