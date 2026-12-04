// Letters stay internal (research logs); people see plain words.
export const chatAgentModes = [
  { id: 'A', agent: 'a-router', title: '빠르게', description: '정해진 순서로 빨리 골라요' },
  { id: 'B', agent: 'full-chat', title: '꼼꼼하게', description: 'AI가 대화를 보고 골라요' },
  { id: 'C', agent: 'full-chat-feedback-2', title: '한 번 더 확인', description: 'AI가 고른 뒤 다시 살펴봐요' },
] as const;

export type ChatAgentMode = typeof chatAgentModes[number]['agent'];
