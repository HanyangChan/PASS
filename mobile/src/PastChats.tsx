import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from './Typography';
import { ChevronRight } from 'lucide-react-native';
import { colors as c, fonts } from './theme';
import type { PastChat } from './chatHistory';
import { isDemoChatExample } from './demoChatHistory';

const date = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일`; };

// Mypage keeps the PR23 feedback switch and archived conversations.
export function PastChats({ chats, feedbackEnabled, feedbackToggleDisabled, onFeedbackChange, open, remove, busy = false, show = 'all' }: {
  chats: PastChat[];
  feedbackEnabled: boolean;
  feedbackToggleDisabled: boolean;
  onFeedbackChange: (enabled: boolean) => void;
  open: (chat: PastChat) => Promise<void>;
  busy?: boolean;
  remove?: (id: string) => Promise<void>;
  // Mypage opens the feedback switch and the chat list as separate items.
  show?: 'all' | 'feedback' | 'chats';
}) {
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState('');
  const [deletion, setDeletion] = useState<{ id: string; pending: boolean; error?: string } | null>(null);
  const resume = async (chat: PastChat) => {
    if (opening || busy) return;
    setOpening(chat.id); setOpenError('');
    try { await open(chat); }
    catch { setOpenError('대화를 불러오지 못했어요. 다시 눌러주세요.'); }
    finally { setOpening(null); }
  };
  const confirmRemoval = async (id: string) => {
    if (!remove || deletion?.pending) return;
    setDeletion({ id, pending: true });
    try {
      await remove(id);
      setDeletion(null);
    } catch {
      setDeletion({ id, pending: false, error: '대화를 삭제하지 못했어요. 다시 시도해주세요.' });
    }
  };
  return (
    <View style={st.wrap}>
      {show !== 'chats' && <View style={st.feedbackPanel}>
        <View style={st.feedbackHeader}>
          <Text style={[st.title, st.feedbackTitle]}>지난 피드백 반영</Text>
          <Switch
            accessibilityLabel="지난 피드백 반영"
            value={feedbackEnabled}
            disabled={feedbackToggleDisabled}
            onValueChange={onFeedbackChange}
            trackColor={{ false: c.border, true: c.primary }}
            {...({ activeThumbColor: c.white } as object)} /* react-native-web ignores thumbColor when on */
          />
        </View>
        <Text style={st.muted}>{feedbackEnabled
          ? '추천 카드의 👍/👎는 같은 대화의 다음 추천에만 반영돼요.'
          : '남긴 평가를 추천에 반영하지 않아요.'}</Text>
      </View>}
      {show !== 'feedback' && <>
      <Text style={[st.title, st.historyTitle]}>지난 대화 {chats.length}개</Text>
      {!!openError && <Text accessibilityRole="alert" style={st.muted}>{openError}</Text>}
      {chats.length === 0 && <Text style={st.muted}>새 대화를 시작하면 지금 대화가 여기에 남아요.</Text>}
      {chats.map(chat => {
        const up = chat.feedback.filter(f => f.helpful).length, down = chat.feedback.length - up;
        const example = isDemoChatExample(chat.id);
        const recipients = chat.recipients.map(name => name === '직장동료' ? '직장 동료' : name);
        const metadata = [date(chat.at), recipients.join(' · '), chat.feedback.length ? `👍 ${up} · 👎 ${down}` : ''].filter(Boolean).join(' · ');
        return (
          <View key={chat.id} style={st.box}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${chat.title} 이어서 대화`} disabled={busy || opening !== null} onPress={() => void resume(chat)} style={st.chatRow}>
              <View style={st.chatText}>
                {example && <Text style={st.exampleLabel}>시연 대화</Text>}
                <Text style={st.line} numberOfLines={2}>{opening === chat.id ? '대화 불러오는 중…' : chat.title}</Text>
                <Text style={st.muted}>{metadata}</Text>
              </View>
              <ChevronRight size={18} color={c.muted} />
            </Pressable>
            {remove && !example && (deletion?.id === chat.id ? (
              <View style={st.body}>
                <Text style={st.muted}>{deletion.error ?? '이 대화를 삭제할까요?'}</Text>
                <Pressable accessibilityRole="button" disabled={deletion.pending} onPress={() => void confirmRemoval(chat.id)}>
                  <Text style={st.line}>{deletion.pending ? '삭제 중…' : '삭제'}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={deletion.pending} onPress={() => setDeletion(null)}>
                  <Text style={st.muted}>취소</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable accessibilityRole="button" disabled={deletion?.pending || busy || opening !== null} onPress={() => setDeletion({ id: chat.id, pending: false })}>
                <Text style={st.muted}>대화 삭제</Text>
              </Pressable>
            ))}
          </View>
        );
      })}
      </>}
    </View>
  );
}
const st = StyleSheet.create({
  wrap: { paddingHorizontal: 20, gap: 12 },
  feedbackPanel: { backgroundColor: c.background, borderRadius: 16, padding: 16, gap: 8 },
  feedbackHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  feedbackTitle: { marginTop: 0, flexShrink: 1 },
  title: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 24, color: c.text },
  historyTitle: { marginTop: 12, marginBottom: 2 },
  box: { backgroundColor: c.white, borderColor: c.border, borderWidth: 1, borderRadius: 14, padding: 16, gap: 6 },
  chatRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  chatText: { flex: 1, minWidth: 0, gap: 3 },
  exampleLabel: { color: c.primary, fontFamily: fonts.medium, fontSize: 12, lineHeight: 18 },
  line: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 22, color: c.text },
  muted: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 20, color: c.muted },
  body: { marginTop: 8, gap: 6 },
});
