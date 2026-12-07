import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { Text } from './Typography';
import { chatAgentModes, type ChatAgentMode } from './chatAgentModes';
import { colors as c, fonts as f } from './theme';

type Props = { value: ChatAgentMode; onChange: (value: ChatAgentMode) => void; disabled: boolean; connected: boolean };
export function AgentModeControl({ value, onChange, disabled, connected }: Props) {
  const unavailable = disabled || !connected;
  return (
    <View style={[s.panel, disabled && s.disabled]}>
      <Text style={s.heading}>추천 방식</Text>
      <View style={s.row}>
        {chatAgentModes.map(item => {
          const selected = connected && value === item.agent;
          return (
            <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`${item.title}: ${item.description}`} accessibilityState={{ selected, disabled: unavailable }} disabled={unavailable} onPress={() => onChange(item.agent)} style={[s.option, selected && s.selected]}>
              <Text style={[s.title, selected && s.selectedText]}>{item.title}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text accessibilityLiveRegion="polite" style={s.hint}>{connected
        ? chatAgentModes.find(item => item.agent === value)?.description
        : '로그인하면 추천 방식을 선택할 수 있어요.'}</Text>
    </View>
  );
}

export function AgentModeToggle({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="추천 방식 펼치기 또는 접기" accessibilityState={{ expanded }} onPress={onToggle} hitSlop={8} style={s.toggle}>
      {expanded ? <ChevronDown size={18} color={c.muted} /> : <ChevronUp size={18} color={c.muted} />}
    </Pressable>
  );
}

export function AgentModeStatus({ value, connected, onExpand }: { value: ChatAgentMode; connected: boolean; onExpand: () => void }) {
  const mode = chatAgentModes.find(item => item.agent === value) ?? chatAgentModes[0];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={connected ? `추천 방식 ${mode.title}, 바꾸기` : '추천 방식 보기'} onPress={onExpand} style={s.status}>
      <Text style={s.statusText}>추천 방식{connected ? <Text style={s.statusMode}> {mode.title}</Text> : ' 보기'}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  panel: { marginHorizontal: 16, marginTop: 4, padding: 12, gap: 8, backgroundColor: c.white, borderRadius: 16 },
  disabled: { opacity: 0.6 },
  heading: { color: c.text, fontFamily: f.bold, fontSize: 14 },
  row: { flexDirection: 'row', gap: 6, backgroundColor: c.segment, borderRadius: 12, padding: 4 },
  option: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  selected: { backgroundColor: c.white, boxShadow: '0px 1px 3px #00000014' },
  title: { color: c.muted, fontFamily: f.medium, fontSize: 14 },
  selectedText: { color: c.primary, fontFamily: f.bold },
  hint: { color: c.muted, fontFamily: f.regular, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  toggle: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginRight: 16 },
  status: { alignSelf: 'center', paddingTop: 6, paddingHorizontal: 8, minHeight: 28 },
  statusText: { color: c.muted, fontFamily: f.regular, fontSize: 13, lineHeight: 18 },
  statusMode: { color: c.primary, fontFamily: f.medium },
});
