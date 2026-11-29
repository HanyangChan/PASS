import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { AppContent } from '../../App';
import type { ServerChatAgentMode } from '../services/serverChatService';

/**
 * Recording-only wrapper around the existing chat screen.
 * The research operator selects the backend before recording using a URL query.
 * Do not display the URL or browser controls in participant-facing footage.
 */
const supportedModes: readonly ServerChatAgentMode[] = [
  'a-router',
  'full-chat',
  'full-chat-feedback-2',
];

export default function RecordingChat() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const selectedMode = supportedModes.find(item => item === mode) ?? 'a-router';
  return <AppContent activeScreen="chat" surveyMode={selectedMode} />;
}
