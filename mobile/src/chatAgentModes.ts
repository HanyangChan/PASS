// Letters stay internal (research logs); people see plain words.
export const chatAgentModes = [
  { id: 'B', agent: 'full-chat', title: '빠르게', description: 'AI가 대화를 보고 선물을 골라요' },
  { id: 'C', agent: 'full-chat-feedback-2', title: '꼼꼼하게', description: 'AI가 고른 선물을 한 번 더 검토해요' },
] as const;

export type ChatAgentMode = typeof chatAgentModes[number]['agent'];
export const defaultChatAgentMode = chatAgentModes[0].agent;
