import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { colors as c, fonts } from './theme';
import type { PastChat } from './chatHistory';

const date = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일`; };

export function PastChats({ chats, open, remove, busy = false }: {
  chats: PastChat[];
  open: (chat: PastChat) => Promise<void>;
  busy?: boolean;
  remove?: (id: string) => Promise<void>;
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
      <Text style={st.title}>저장된 대화 {chats.length}개</Text>
      {!!openError && <Text accessibilityRole="alert" style={st.muted}>{openError}</Text>}
      {chats.length === 0 && <Text style={st.muted}>새 대화를 시작하면 지금 대화가 여기에 남아요.</Text>}
      {chats.map(chat => {
        const up = chat.feedback.filter(f => f.helpful).length, down = chat.feedback.length - up;
        return (
          <View key={chat.id} style={st.box}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${chat.title} 이어서 대화`} disabled={busy || opening !== null} onPress={() => void resume(chat)}>
              <Text style={st.line} numberOfLines={1}>{opening === chat.id ? '대화 불러오는 중…' : chat.title}</Text>
              <Text style={st.muted}>{[date(chat.at), chat.recipients.join('·'), `👍 ${up} · 👎 ${down}`].filter(Boolean).join(' · ')}</Text>
            </Pressable>
            {remove && (deletion?.id === chat.id ? (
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
    </View>
  );
}
const st = StyleSheet.create({
  wrap: { paddingHorizontal: 20, gap: 12 },
  title: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 24, color: c.text },
  box: { backgroundColor: c.background, borderRadius: 14, padding: 16, gap: 6 },
  line: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 22, color: c.text },
  muted: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 20, color: c.muted },
  body: { marginTop: 8, gap: 6 },
});
