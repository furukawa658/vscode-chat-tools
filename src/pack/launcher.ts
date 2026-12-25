export interface ChatLifecycleChoice {
  label: string;
  description: string;
  command: string;
  extensionId: string;
}

export const chatLifecycleChoices: ChatLifecycleChoice[] = [
  {
    label: '$(history) Hand off this chat',
    description: 'Tsugi: preserve the goal and decisions in a fresh chat',
    command: 'tsugi.handoff',
    extensionId: 'ShunsukeF.tsugi',
  },
  {
    label: '$(play) Continue unattended work',
    description: 'NightCap: resume stalled chats, enforce limits, and keep rollback checkpoints',
    command: 'eien.start',
    extensionId: 'ShunsukeF.eien',
  },
  {
    label: '$(note) Save repeated guidance as rules',
    description: 'Ne: analyze repeated corrections and review a reusable instruction',
    command: 'ne.analyze',
    extensionId: 'ShunsukeF.ne-memory',
  },
];
