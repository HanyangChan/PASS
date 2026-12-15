import React, { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { AppContent, StudyChat } from '../../App';
import { normalizeParticipantCode, studyModes } from '../../../lib/study.mjs';
import { chatAgentModes } from '../chatAgentModes';
import { chatApiUrl } from '../runtimeConfig';
import { resolveChatUrl, type ServerChatAgentMode } from '../services/serverChatService';
import { colors as c, fonts as f } from '../theme';
import { Text, TextInput } from '../Typography';
import { createStudyClient, type StudyAccess, type StudyEvent } from './studyClient';

function studyEndpoint() {
  try {
    const chat = resolveChatUrl(chatApiUrl);
    return chat ? new URL('/api/study', chat).href : undefined;
  } catch { return undefined; }
}

type ActiveSession = StudyAccess & { code: string; records: ReturnType<ReturnType<typeof createStudyClient>['session']> };
export type StudyChatProps = {
  id: string;
  authorization: string;
  code: string;
  record: (event: StudyEvent) => void;
  finish: () => void;
  retry: () => void;
  resetConversation: () => void;
  savingError: string;
  ending: boolean;
};

function StudyScreen({ agentMode }: { agentMode: ServerChatAgentMode }) {
  const client = useMemo(() => createStudyClient(studyEndpoint()), []);
  const [code, setCode] = useState('');
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [conversation, setConversation] = useState(0);
  const [completedCode, setCompletedCode] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const operation = useRef(false);
  const attempt = useRef<(StudyAccess & { code: string }) | null>(null);

  async function start() {
    if (operation.current) return;
    const normalized = normalizeParticipantCode(code);
    if (!normalized) {
      setError('참가자 코드는 영문, 숫자, 하이픈으로 3~32자 입력해주세요.');
      return;
    }
    if (attempt.current?.code !== normalized) {
      const sessionId = randomUUID();
      const token = (randomUUID() + randomUUID()).replaceAll('-', '');
      attempt.current = { sessionId, authorization: `Study ${sessionId}.${token}`, code: normalized };
    }
    const { sessionId, authorization } = attempt.current;
    const access = { sessionId, authorization };
    operation.current = true;
    setWorking(true);
    setError('');
    try {
      await client.start({ ...access, participantCode: normalized, agentMode });
      setSession({ ...access, code: normalized, records: client.session(access) });
      attempt.current = null;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '실험을 시작하지 못했어요. 다시 시도해주세요.');
    } finally {
      operation.current = false;
      setWorking(false);
    }
  }

  async function finish() {
    if (!session || operation.current) return;
    operation.current = true;
    setWorking(true);
    setError('');
    try {
      await session.records.end();
      setCompletedCode(session.code);
      setSession(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '기록을 저장하지 못했어요. 다시 시도해주세요.');
    } finally {
      operation.current = false;
      setWorking(false);
    }
  }

  if (session) return <StudyChat key={`${session.sessionId}:${conversation}`} mode={agentMode} study={{
    id: session.sessionId,
    authorization: session.authorization,
    code: session.code,
    ending: working,
    savingError: error,
    record: event => { void session.records.append(event).then(() => setError(''), () => setError('사용 기록을 저장하지 못했어요. 다시 시도해주세요.')); },
    finish: () => { void finish(); },
    retry: () => { void session.records.flush().then(() => setError(''), () => setError('사용 기록을 저장하지 못했어요. 다시 시도해주세요.')); },
    resetConversation: () => { setConversation(value => value + 1); },
  }} />;

  return (
    <SafeAreaView style={s.safe}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
        <View style={s.card}>
          <Text accessibilityRole="header" style={s.title}>{completedCode ? '실험 기록을 저장했어요' : 'PASS 사용 실험'}</Text>
          {completedCode ? <>
            <Text style={s.copy}>설문에 다음 참가자 코드를 입력해주세요.</Text>
            <Text selectable style={s.code}>{completedCode}</Text>
            <Pressable accessibilityRole="button" onPress={() => { setCompletedCode(''); setCode(''); }}><Text style={s.link}>새 실험 시작</Text></Pressable>
          </> : <>
            <Text style={s.copy}>안내받은 참가자 코드를 입력해주세요. 이 실험의 대화 내용, 응답 시간, 추천·열람·선택한 상품을 설문과 함께 분석합니다.</Text>
            <Text style={s.copy}>대화에 이름, 연락처 등 개인정보를 입력하지 마세요.</Text>
            <Text style={s.label}>참가자 코드</Text>
            <TextInput
              accessibilityLabel="참가자 코드"
              style={s.input}
              value={code}
              editable={!working}
              onChangeText={value => { setCode(value); setError(''); }}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={32}
              placeholder="예: P014"
              returnKeyType="go"
              onSubmitEditing={() => void start()}
            />
            {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
            <Pressable accessibilityRole="button" disabled={working} onPress={() => void start()} style={[s.button, working && s.disabled]}>
              <Text style={s.buttonText}>{working ? '연결 중…' : '실험 시작'}</Text>
            </Pressable>
          </>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export default function RecordingChat() {
  const { mode, recording } = useLocalSearchParams<{ mode?: string; recording?: string }>();
  const alias = typeof mode === 'string' ? mode.toUpperCase() : undefined;
  const selectedMode = chatAgentModes.find(item => item.id === alias)?.agent
    ?? studyModes.find(item => item === mode)
    ?? 'a-router';
  if (recording === '1') return <AppContent activeScreen="chat" surveyMode={selectedMode} />;
  return <StudyScreen key={selectedMode} agentMode={selectedMode} />;
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.background },
  body: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 480, padding: 22, gap: 14, borderWidth: 1, borderColor: c.border, borderRadius: 18, backgroundColor: c.white },
  title: { fontSize: 24, fontFamily: f.bold, color: c.text },
  copy: { fontSize: 14, lineHeight: 22, fontFamily: f.regular, color: c.muted },
  label: { fontSize: 15, fontFamily: f.medium, color: c.text },
  input: { padding: 14, borderWidth: 1, borderColor: c.border, borderRadius: 12, color: c.text, fontSize: 16 },
  button: { backgroundColor: c.primary, padding: 15, borderRadius: 12, alignItems: 'center' },
  buttonText: { color: c.white, fontFamily: f.bold },
  disabled: { opacity: 0.5 },
  error: { color: c.danger, fontSize: 14 },
  link: { color: c.primary, fontFamily: f.bold, paddingVertical: 8 },
  code: { color: c.text, fontFamily: f.bold, fontSize: 23 },
});
