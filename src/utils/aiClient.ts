import { ChatMessage } from '../types/scene'

/**
 * Local-only studio build: cloud LLM providers and Ollama have been removed.
 * This minimal helper is retained for project/chat history compression compatibility.
 */
export function compressChatMessages(messages: ChatMessage[], maxKeep = 20): ChatMessage[] {
  if (messages.length <= maxKeep) return messages
  return messages.slice(messages.length - maxKeep)
}
