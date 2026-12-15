import React, { useEffect, useRef, useState } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, View, Text as InlineText } from 'react-native';
import { Text, TextInput } from './Typography';
import { Mic, Square, X, Gift, ChevronDown, ChevronUp, Plus, Pencil } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent, type ExpoSpeechRecognitionErrorCode } from 'expo-speech-recognition';
import { colors as c, fonts as f } from './theme';
import { sheetStyles } from './sheetStyles';
import { Chip } from './components';
import { createVoiceSession } from './voiceSession.mjs';
import { giftOccasions } from '../../lib/single-gift.mjs';
import { CATEGORIES } from '../../lib/catalog.mjs';
import { RELATIONS } from '../../lib/price-bands.mjs';
import { budgetLabel } from './budgetLabel';
import { normalizeGiftOccasion } from '../../lib/condition-compat.mjs';

import { conditionLabel as toLabel, normalizeEditedConditions } from './services/conditionLabels';
import type { Conditions } from './domain';
type Option = { value: string; label: string };
type Draft = {
  recipients: string[]; occasion: string; amount: number | null; excluded_ingredients: string[];
  preferences: string[]; excluded_categories: string[]; packaging: string | null; delivery_by: string | null; brand: string;
};
const opt = (value: string): Option => ({ value, label: toLabel(value) });
// Buttons first; typing is only a fallback behind "직접 쓰기".
const recipientOptions = RELATIONS.filter(r => r !== '기타').map(opt);
const amountOptions = [10000, 30000, 50000, 100000, 200000, 300000].map(n => ({ value: String(n), label: `${n / 10000}만 원` }));
const allergyOptions = ['땅콩', '견과류', '우유', '알류', '밀', '대두', '새우', '게', '복숭아', '조개류'].map(opt);
const preferenceOptions = ['type:tea', 'type:coffee', 'type:bouquet', 'less_sweet', 'avoid_fragrance', ...CATEGORIES.map(x => `category:${x}`)].map(opt);
const excludeOptions = CATEGORIES.map(opt);
const packagingOptions = [{ value: '', label: '상관없어요' }, opt('basic'), opt('formal')];
const shippingOptions = [{ value: null, label: '상관없어요' }, { value: true, label: '네, 포함해요' }, { value: false, label: '아니요' }] as const;
const addDays = (days: number) => { const d = new Date(Date.now() + 9 * 3600e3 + days * 864e5); return d.toISOString().slice(0, 10); };
const dateLabel = (iso: string) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일까지`;
const withSelected = (options: Option[], selected: string[]) => [...selected.filter(v => v && !options.some(o => o.value === v)).map(opt), ...options];
const toggle = (list: string[], value: string) => list.includes(value) ? list.filter(v => v !== value) : [...list, value];
function Choices({ options, isSelected, onPress, limit = 8, children }: { options: Option[]; isSelected: (v: string) => boolean; onPress: (v: string) => void; limit?: number; children?: React.ReactNode }) {
  const [all, setAll] = useState(false);
  const shown = all ? options : options.slice(0, Math.max(limit, options.filter(o => isSelected(o.value)).length));
  return <View style={s.tools}>
    {shown.map(o => <Chip key={o.label} label={o.label} selected={isSelected(o.value)} onPress={() => onPress(o.value)}/>)}
    {options.length > shown.length && <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={s.more}><Text style={s.moreText}>더 보기</Text><ChevronDown size={16} color={c.muted}/></Pressable>}
    {children}
  </View>;
}
// One small text box, opened only on demand.
function TypeIn({ label, onAdd, numeric }: { label: string; onAdd: (v: string) => void; numeric?: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const add = () => { if (text.trim()) onAdd(text.trim()); setText(''); setOpen(false); };
  if (!open) return <Pressable accessibilityRole="button" accessibilityLabel={`${label} 직접 쓰기`} onPress={() => setOpen(true)} style={s.more}><Pencil size={14} color={c.muted}/><Text style={s.moreText}>직접 쓰기</Text></Pressable>;
  return <View style={s.typeRow}>
    <TextInput autoFocus accessibilityLabel={label} value={text} onChangeText={setText} onSubmitEditing={add} returnKeyType="done" keyboardType={numeric ? 'numeric' : 'default'} placeholder={numeric ? '예: 70000' : '여기에 적어주세요'} placeholderTextColor={placeholderColor} style={[s.input, s.flex]}/>
    <Pressable accessibilityRole="button" onPress={add} style={s.addButton}><Text style={s.addText}>넣기</Text></Pressable>
  </View>;
}
// Examples are placeholders in a light color; confirmed values are dark and stay editable.
const placeholderColor = '#8B95A1';
const voiceErrors: Partial<Record<ExpoSpeechRecognitionErrorCode, string>> = {
  'no-speech': '말소리를 듣지 못했어요. 다시 말하거나 아래에 직접 입력해주세요.',
  'speech-timeout': '말소리를 듣지 못했어요. 다시 말하거나 아래에 직접 입력해주세요.',
  'not-allowed': '마이크 또는 음성 인식 권한이 없어요. 기기 설정에서 허용하거나 아래에 직접 입력해주세요.',
  'service-not-allowed': '이 기기에서 음성 인식을 사용할 수 없어요. iOS는 Siri 및 받아쓰기 설정을 확인해주세요. 아래에 직접 입력할 수 있어요.',
  'language-not-supported': '이 기기의 음성 인식이 한국어를 지원하지 않아요. 아래에 직접 입력해주세요.',
  network: '네트워크 문제로 인식하지 못했어요. 연결을 확인한 뒤 다시 말하거나 아래에 직접 입력해주세요.',
  'audio-capture': '마이크를 사용할 수 없어요. 다른 앱이 마이크를 쓰고 있는지 확인하거나 아래에 직접 입력해주세요.',
  busy: '음성 인식이 이미 사용 중이에요. 잠시 후 다시 말하거나 아래에 직접 입력해주세요.',
};
const voiceErrorFallback = '음성을 인식하지 못했어요. 다시 말하거나 아래에 직접 입력해주세요.';
const webMicDenied = '주소창 왼쪽의 사이트 설정에서 마이크를 허용한 뒤 다시 말하기를 눌러주세요.';
const embeddedMicDenied = 'VibeHub 안에서 마이크 접근이 차단됐어요. 새 탭에서 PASS를 열고 마이크를 허용해 주세요.';
const webIsEmbedded = () => Platform.OS === 'web' && window.top !== window.self;
// The app keeps audio on the device; browsers have no on-device mode, so the web demo uses browser recognition.
const onDeviceOnly = Platform.OS !== 'web';
const onDeviceUnsupported = '이 기기는 기기 안에서만 처리하는 음성 인식을 지원하지 않아요. 아래에 직접 입력해주세요.';
const koreanModelMissing = '기기 안에서 인식하려면 한국어 음성 인식 모델이 필요해요. 모델을 받은 뒤 다시 말하거나 아래에 직접 입력해주세요.';
const modelDownloadNotes = {
  opened_dialog: '모델 다운로드 창을 열었어요. 받은 뒤 다시 말하기를 눌러주세요.',
  download_success: '한국어 모델을 받았어요. 다시 말하기를 눌러주세요.',
  download_scheduled: '다운로드가 예약됐어요. Wi-Fi 연결 등 조건이 맞으면 진행돼요. 완료 후 다시 말하기를 눌러주세요.',
} as const;
const hasKorean = (locales: string[]) => locales.some(locale => locale.toLowerCase().startsWith('ko'));
export function ChatTools({ conditions, onApply, onVoice, mode = 'conditions', pending = false, requestError = '' }: {
  mode?: 'conditions' | 'voice'; conditions: Conditions; onApply?: (patch: Partial<Conditions>) => Promise<boolean | null>; onVoice: (text: string) => void;
  pending?: boolean; requestError?: string;
}) {
  const [expanded, setExpanded] = useState(true);
  const [panel, setPanel] = useState<'voice' | 'conditions' | null>(null);
  const [stage, setStage] = useState<'ready' | 'recording' | 'review'>('ready');
  const [transcript, setTranscript] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [shipping, setShipping] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [permissionAction, setPermissionAction] = useState<'newTab' | 'settings' | null>(null);
  const [permissionNote, setPermissionNote] = useState('');
  const [stopping, setStopping] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [needsModel, setNeedsModel] = useState(false);
  const [modelNote, setModelNote] = useState('');
  // App.tsx mounts two ChatTools at once; only the instance that started recognition handles events.
  const listeningRef = useRef(false);
  const voiceSessionRef = useRef(createVoiceSession());
  const heardRef = useRef('');
  const webMicGranted = useRef(false);
  useSpeechRecognitionEvent('result', event => {
    if (!listeningRef.current) return;
    heardRef.current = event.results[0]?.transcript ?? '';
    setTranscript(heardRef.current);
  });
  useSpeechRecognitionEvent('error', event => {
    if (!listeningRef.current || event.error === 'aborted') return;
    if (!onDeviceOnly && (event.error === 'not-allowed' || event.error === 'service-not-allowed')) {
      webMicGranted.current = false;
      if (webIsEmbedded()) setPermissionAction('newTab');
      setVoiceError(webIsEmbedded() ? embeddedMicDenied : event.error === 'not-allowed' ? webMicDenied : '이 브라우저에서 음성 인식을 사용할 수 없어요. 아래에 직접 입력할 수 있어요.');
      return;
    }
    if (onDeviceOnly && Platform.OS === 'android' && event.error === 'language-not-supported') {
      setNeedsModel(true); setVoiceError(koreanModelMissing); return;
    }
    setVoiceError(voiceErrors[event.error] ?? voiceErrorFallback);
  });
  useSpeechRecognitionEvent('end', () => {
    if (!listeningRef.current) return;
    listeningRef.current = false;
    setStopping(false);
    if (!heardRef.current.trim()) setVoiceError(old => old || voiceErrorFallback);
    setStage('review');
  });
  useEffect(() => () => {
    voiceSessionRef.current.close();
    if (listeningRef.current) { listeningRef.current = false; ExpoSpeechRecognitionModule.abort(); }
  }, []);
  const failVoice = (message: string) => { setVoiceError(message); setStage('review'); };
  const startListening = async () => {
    if (listeningRef.current) return;
    const session = voiceSessionRef.current;
    const requestId = session.begin();
    if (requestId === null) return;
    setPreparing(true);
    setTranscript(''); heardRef.current = ''; setVoiceError(''); setStopping(false); setNeedsModel(false); setModelNote('');
    setPermissionAction(null); setPermissionNote('');
    try {
      if (!onDeviceOnly) {
        const doc = document as Document & { permissionsPolicy?: { allowsFeature(name: string): boolean }; featurePolicy?: { allowsFeature(name: string): boolean } };
        if (webIsEmbedded() && (doc.permissionsPolicy ?? doc.featurePolicy)?.allowsFeature('microphone') === false) {
          setPermissionAction('newTab');
          return failVoice(embeddedMicDenied);
        }
      }
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) return failVoice(onDeviceOnly ? voiceErrors['service-not-allowed']! : '이 브라우저에서 음성 인식을 지원하지 않아요. 아래에 직접 입력할 수 있어요.');
      // iOS support is locale-specific. The native patch forces on-device recognition for ko-KR.
      if (Platform.OS === 'android' && !ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) return failVoice(onDeviceUnsupported);
      if (onDeviceOnly && Platform.OS === 'android') {
        // Query the same on-device service used by start(); let start() report lookup failures.
        const locales = await ExpoSpeechRecognitionModule.getSupportedLocales({}).catch(() => null);
        if (!session.isCurrent(requestId)) return;
        if (locales && !hasKorean(locales.installedLocales)) { setNeedsModel(true); return failVoice(koreanModelMissing); }
      }
      if (onDeviceOnly) {
        const permission = await ExpoSpeechRecognitionModule.requestMicrophonePermissionsAsync();
        if (!session.isCurrent(requestId)) return;
        if (!permission.granted) {
          if (!permission.canAskAgain) setPermissionAction('settings');
          return failVoice(voiceErrors['not-allowed']!);
        }
      } else if (!webMicGranted.current) {
        if (!navigator.mediaDevices?.getUserMedia) return failVoice('이 화면에서 브라우저 마이크에 접근할 수 없어요. 아래에 직접 입력할 수 있어요.');
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach(track => track.stop());
        } catch (error) {
          if (!session.isCurrent(requestId)) return;
          if (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
            if (webIsEmbedded()) setPermissionAction('newTab');
            return failVoice(webIsEmbedded() ? embeddedMicDenied : webMicDenied);
          }
          return failVoice(voiceErrors['audio-capture']!);
        }
        if (!session.isCurrent(requestId)) return;
        webMicGranted.current = true;
        if (navigator.userActivation?.isActive === false) {
          setStage('ready');
          setPermissionNote('마이크가 연결됐어요. 말하기 시작을 눌러주세요.');
          return;
        }
      }
      listeningRef.current = true;
      setStage('recording');
      ExpoSpeechRecognitionModule.start({ lang: 'ko-KR', interimResults: true, continuous: false, requiresOnDeviceRecognition: onDeviceOnly });
    } catch {
      if (session.isCurrent(requestId)) {
        listeningRef.current = false;
        failVoice(voiceErrorFallback);
      }
    } finally {
      if (session.finish(requestId)) setPreparing(false);
    }
  };
  const stopListening = () => { setStopping(true); ExpoSpeechRecognitionModule.stop(); };
  const downloadKoreanModel = async () => {
    try {
      const result = await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({ locale: 'ko-KR' });
      setModelNote(modelDownloadNotes[result.status]);
    } catch {
      setModelNote('모델을 받지 못했어요. 아래에 직접 입력해주세요.');
    }
  };
  const openVoice = () => {
    voiceSessionRef.current.open();
    setPreparing(false);
    setStage('ready'); setTranscript(''); setVoiceError(''); setStopping(false); setNeedsModel(false); setModelNote('');
    setPermissionAction(null); setPermissionNote(''); webMicGranted.current = false; setPanel('voice');
  };
  const openConditions = () => {
    setDraft({
      recipients: conditions.recipients, occasion: conditions.occasion ?? '', amount: conditions.budget.amount_krw,
      excluded_ingredients: conditions.excluded_ingredients, preferences: conditions.preferences, excluded_categories: conditions.excluded_categories,
      packaging: conditions.packaging, delivery_by: conditions.delivery_by, brand: conditions.brand ?? '',
    });
    setMoreOpen(!!(conditions.preferences.length || conditions.excluded_categories.length || conditions.packaging || conditions.delivery_by || conditions.brand || conditions.budget.shipping_included !== null));
    setShipping(conditions.budget.shipping_included); setError(''); setSaveFailed(false); setPanel('conditions');
  };
  const edit = (patch: Partial<Draft>) => { setDraft(old => old && ({ ...old, ...patch })); setError(''); };
  const close = () => {
    voiceSessionRef.current.close();
    setPreparing(false);
    // abort() also emits an 'aborted' error and 'end'; clearing the guard first makes this instance ignore them.
    if (listeningRef.current) { listeningRef.current = false; ExpoSpeechRecognitionModule.abort(); }
    setStopping(false); setPanel(null);
  };
  const apply = async () => {
    if (pending || !onApply || !draft) return;
    setSaveFailed(false);
    const patch: Partial<Conditions> = {
      recipients: draft.recipients, occasion: draft.occasion.trim() || null, budget: { amount_krw: draft.amount, shipping_included: shipping },
      excluded_ingredients: draft.excluded_ingredients, preferences: draft.preferences, excluded_categories: draft.excluded_categories,
      packaging: draft.packaging || null, delivery_by: draft.delivery_by, brand: draft.brand.trim() || null,
    };
    let normalized: ReturnType<typeof normalizeEditedConditions>;
    try {
      normalized = normalizeEditedConditions({ ...conditions, ...patch, budget: { ...conditions.budget, ...patch.budget } });
    } catch {
      setError('알레르기 칸에 적은 말을 다시 확인해주세요.');
      return;
    }
    // Let the user review broader legacy category mappings before applying them.
    if (normalized.notices.length) {
      const { preferences, excluded_categories, excluded_ingredients } = normalized.state;
      edit({ preferences, excluded_categories, excluded_ingredients });
      setError(`${normalized.notices.join(' ')} 확인한 뒤 다시 눌러주세요.`);
      return;
    }
    setError('');
    const saved = await onApply(normalized.state);
    if (saved) close();
    else setSaveFailed(true);
  };
  const summary = [
    ['받는 분', conditions.recipients.join(' · ')],
    ['받는 분 정보', conditions.preferences.filter(value => /^(?:age|gender):/.test(value)).map(toLabel).join(' · ')],
    ['어떤 날', normalizeGiftOccasion(conditions.occasion) ?? ''],
    ['예산', conditions.budget.amount_krw ? budgetLabel(conditions.budget.amount_krw) : ''],
    ['알레르기', conditions.excluded_ingredients.join(' · ')],
    ['좋아하는 것', conditions.preferences.filter(value => !/^(?:avoid_|age:|gender:)/.test(value)).map(toLabel).join(' · ')],
    ['제외', [...conditions.excluded_categories.map(toLabel), ...conditions.preferences.filter(value => value.startsWith('avoid_')).map(value => toLabel(value).replace(/ 제외$/, ''))].join(' · ')],
    ['배송비', conditions.budget.shipping_included === null ? '' : conditions.budget.shipping_included ? '예산에 포함' : '따로'],
  ].filter(([, value]) => value);
  return <>
    {mode === 'conditions' ? <View style={s.conditionCard}>
      <Pressable accessibilityRole="button" accessibilityLabel="선물 조건 펼치기 또는 접기" accessibilityState={{ expanded }} onPress={() => setExpanded(old => !old)} style={s.conditionHeader}>
        <Gift size={20} color={c.primary}/><Text style={s.conditionTitle}>선물 조건</Text>{expanded ? <ChevronUp size={20} color={c.muted}/> : <ChevronDown size={20} color={c.muted}/>}
      </Pressable>
      {expanded && <View style={s.summary}>
        {!summary.length && <Text style={[s.note, s.emptyNote]}>대화하면서 정한 조건이 여기에 모여요.</Text>}
        {summary.map(([label, value]) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label} ${value} 바꾸기`} onPress={openConditions} style={s.summaryChip}>
          <Text style={s.note}>{label} <InlineText style={s.summaryValue}>{value}</InlineText></Text>
        </Pressable>)}
        <Pressable accessibilityRole="button" accessibilityLabel="조건 고르기" onPress={openConditions} style={s.addChip}><Plus size={16} color={c.primary}/><Text style={s.addChipText}>조건 고르기</Text></Pressable>
      </View>}
    </View> : <Pressable accessibilityRole="button" accessibilityLabel="음성 입력" onPress={openVoice} style={s.micButton}><Mic size={22} color={c.primary}/></Pressable>}
    <Modal visible={panel !== null} transparent animationType="slide" onRequestClose={close}>
      <View style={[s.overlay, sheetStyles.overlay]}>
        <SafeAreaView edges={['bottom', 'left', 'right']} style={[s.sheet, sheetStyles.sheet]}>
          <View style={s.header}><Text style={s.title}>{panel === 'voice' ? '말로 입력하기' : '선물 조건 고르기'}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={close} style={s.close}><X size={22} color={c.text}/></Pressable>
          </View>
          <ScrollView style={sheetStyles.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
            {panel === 'voice' ? <>
              <Text style={s.note}>{onDeviceOnly
                ? '음성을 외부 서버로 보내지 않도록 기기 안에서만 한국어 말을 글자로 바꿔요. 결과는 바로 보내지 않고, 확인·수정한 뒤 입력창에 넣어요.'
                : '브라우저의 음성 인식으로 한국어 말을 글자로 바꿔요. 브라우저에 따라 음성이 인식 서비스 서버로 전송될 수 있어요. 결과는 바로 보내지 않고, 확인·수정한 뒤 입력창에 넣어요.'}</Text>
              <View style={s.voice}><Mic size={48} color={c.primary}/><Text style={s.title}>{stage === 'ready' ? '어떤 선물을 찾고 있나요?' : stage === 'recording' ? (stopping ? '인식을 마무리하고 있어요…' : '듣고 있어요…') : '입력 내용을 확인해주세요'}</Text>
                {stage === 'recording' && !!transcript && <Text accessibilityLiveRegion="polite" style={s.live}>{transcript}</Text>}
                <Text style={s.note}>{stage === 'recording' ? '말하기를 마친 뒤 완료를 눌러주세요.' : '예: 부모님께 드릴 5만 원 이하 선물'}</Text></View>
              {!!voiceError && <Text accessibilityRole="alert" style={s.error}>{voiceError}</Text>}
              {!!permissionNote && <Text accessibilityLiveRegion="polite" style={s.note}>{permissionNote}</Text>}
              {permissionAction === 'newTab' && <Pressable accessibilityRole="link" onPress={() => window.open(window.location.href, '_blank', 'noopener,noreferrer')} style={s.secondary}><Text style={s.toolText}>새 탭에서 PASS 열기</Text></Pressable>}
              {permissionAction === 'settings' && <Pressable accessibilityRole="button" onPress={() => { void Linking.openSettings().catch(() => setVoiceError('설정 앱에서 PASS의 마이크 접근을 허용해 주세요.')); }} style={s.secondary}><Text style={s.toolText}>기기 설정 열기</Text></Pressable>}
              {needsModel && <Pressable accessibilityRole="button" onPress={() => void downloadKoreanModel()} style={s.secondary}><Text style={s.toolText}>한국어 음성 인식 모델 받기</Text></Pressable>}
              {!!modelNote && <Text accessibilityLiveRegion="polite" style={s.note}>{modelNote}</Text>}
              {stage === 'review' && <TextInput accessibilityLabel="음성 인식 내용" multiline value={transcript} onChangeText={setTranscript} placeholder="찾는 선물을 직접 입력할 수 있어요." style={s.transcript}/>}
              {stage !== 'review' ? <>
                <Pressable accessibilityRole="button" disabled={preparing || stopping} onPress={() => { if (stage === 'ready') void startListening(); else stopListening(); }} style={[s.primary, (preparing || stopping) && { opacity: 0.4 }]}><Square size={16} color={c.white}/><Text style={s.white}>{preparing ? '음성 입력을 준비하고 있어요…' : stage === 'ready' ? '말하기 시작' : '말하기 완료'}</Text></Pressable>
                {stage === 'ready' && <Pressable accessibilityRole="button" disabled={preparing} onPress={() => setStage('review')} style={s.secondary}><Text style={s.toolText}>글로 입력하기</Text></Pressable>}
              </> : <>
                <Pressable accessibilityRole="button" disabled={!transcript.trim()} onPress={() => { onVoice(transcript); close(); }} style={[s.primary, !transcript.trim() && { opacity: 0.4 }]}><Text style={s.white}>입력창에 적용</Text></Pressable>
                <Pressable accessibilityRole="button" disabled={preparing} onPress={() => void startListening()} style={[s.secondary, preparing && { opacity: 0.4 }]}><Text style={s.toolText}>다시 말하기</Text></Pressable>
              </>}
              <Pressable accessibilityRole="button" onPress={close} style={s.secondary}><Text style={s.note}>취소</Text></Pressable>
            </> : <>
              <Text style={s.note}>버튼을 눌러 고르세요. 안 골라도 괜찮아요.</Text>
              {draft && <>
                <Text style={s.label}>누구에게 드리나요?</Text>
                <Choices options={withSelected(recipientOptions, draft.recipients)} isSelected={v => draft.recipients.includes(v)} onPress={v => edit({ recipients: toggle(draft.recipients, v) })}>
                  <TypeIn label="받는 분" onAdd={v => edit({ recipients: draft.recipients.includes(v) ? draft.recipients : [...draft.recipients, v] })}/>
                </Choices>
                <Text style={s.label}>어떤 날이에요?</Text>
                <Choices options={withSelected(giftOccasions.map(o => ({ value: o, label: o })), [draft.occasion])} isSelected={v => draft.occasion === v} onPress={v => edit({ occasion: draft.occasion === v ? '' : v })}>
                  <TypeIn label="어떤 날" onAdd={v => edit({ occasion: v })}/>
                </Choices>
                <Text style={s.label}>얼마 정도 생각하세요?</Text>
                <Choices options={withSelected(amountOptions, draft.amount ? [String(draft.amount)] : []).map(o => o.label === o.value ? { ...o, label: `${Number(o.value).toLocaleString('ko-KR')}원` } : o)} isSelected={v => String(draft.amount) === v} onPress={v => edit({ amount: String(draft.amount) === v ? null : Number(v) })}>
                  <TypeIn label="예산 (원)" numeric onAdd={v => { const n = Number(v.replace(/[^0-9]/g, '')); if (n > 0) edit({ amount: n }); else setError('예산은 숫자로 적어주세요. 예: 70000'); }}/>
                </Choices>
                <Text style={s.label}>알레르기나 못 먹는 것이 있나요?</Text>
                <Choices options={withSelected(allergyOptions, draft.excluded_ingredients)} isSelected={v => draft.excluded_ingredients.includes(v)} onPress={v => edit({ excluded_ingredients: toggle(draft.excluded_ingredients, v) })} limit={6}>
                  <TypeIn label="알레르기" onAdd={v => edit({ excluded_ingredients: draft.excluded_ingredients.includes(v) ? draft.excluded_ingredients : [...draft.excluded_ingredients, v] })}/>
                </Choices>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: moreOpen }} onPress={() => setMoreOpen(o => !o)} style={s.moreHeader}>
                  <Text style={s.label}>더 자세히 고르기</Text>{moreOpen ? <ChevronUp size={20} color={c.muted}/> : <ChevronDown size={20} color={c.muted}/>}
                </Pressable>
                {moreOpen && <>
                  <Text style={s.label}>좋아하는 것</Text>
                  <Choices options={withSelected(preferenceOptions, draft.preferences)} isSelected={v => draft.preferences.includes(v)} onPress={v => edit({ preferences: toggle(draft.preferences, v) })} limit={6}/>
                  <Text style={s.label}>빼고 싶은 선물</Text>
                  <Choices options={withSelected(excludeOptions, draft.excluded_categories)} isSelected={v => draft.excluded_categories.includes(v)} onPress={v => edit({ excluded_categories: toggle(draft.excluded_categories, v) })} limit={6}/>
                  <Text style={s.label}>언제까지 받아야 하나요?</Text>
                  <Choices options={[{ value: '', label: '상관없어요' }, ...withSelected([3, 7, 14].map(d => ({ value: addDays(d), label: d === 3 ? '3일 안에' : `${d / 7}주 안에` })), draft.delivery_by ? [draft.delivery_by] : []).map(o => o.label === o.value ? { ...o, label: dateLabel(o.value) } : o)]} isSelected={v => (draft.delivery_by ?? '') === v} onPress={v => edit({ delivery_by: v || null })}/>
                  <Text style={s.label}>포장</Text>
                  <Choices options={packagingOptions} isSelected={v => (draft.packaging ?? '') === v} onPress={v => edit({ packaging: v || null })}/>
                  <Text style={s.label}>예산에 배송비도 넣을까요?</Text>
                  <View style={s.tools}>{shippingOptions.map(item => <Chip key={item.label} label={item.label} selected={shipping === item.value} onPress={() => setShipping(item.value)}/>)}</View>
                  <Text style={s.label}>원하는 브랜드</Text>
                  {!!draft.brand && <View style={s.tools}><Chip label={draft.brand} selected onPress={() => edit({ brand: '' })}/></View>}
                  <TypeIn label="브랜드" onAdd={v => edit({ brand: v })}/>
                </>}
              </>}
            </>}
          </ScrollView>
          {panel === 'conditions' && <View style={s.footer}>
            {(error || saveFailed) && <Text accessibilityRole="alert" style={s.error}>{error || requestError || '조건을 바꾸지 못했어요. 다시 눌러주세요.'}</Text>}
            <Pressable accessibilityRole="button" disabled={pending} onPress={() => void apply()} style={[s.primary, pending && { opacity: 0.4 }]}>
              <Text style={s.white}>{pending ? '선물을 찾고 있어요…' : '이 조건으로 찾기'}</Text>
            </Pressable>
          </View>}
        </SafeAreaView>
      </View>
    </Modal>
  </>;
}
const s = StyleSheet.create({
  conditionCard: {
    marginHorizontal: 16, marginTop: 12, marginBottom: 4, borderRadius: 18, backgroundColor: c.white, overflow: 'hidden',
    ...(Platform.OS === 'web' ? { userSelect: 'none' } : {}),
  },
  conditionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, minHeight: 48 },
  conditionTitle: { flex: 1, fontFamily: f.bold, fontSize: 16, color: c.text },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 12, paddingBottom: 12 },
  summaryChip: { borderRadius: 24, backgroundColor: c.segment, paddingHorizontal: 12, paddingVertical: 6, maxWidth: '100%' },
  summaryValue: { fontFamily: f.bold, color: c.text },
  addChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: c.tint, borderRadius: 24, paddingHorizontal: 12, paddingVertical: 6 },
  addChipText: { fontFamily: f.medium, fontSize: 13, color: c.primary }, emptyNote: { width: '100%', paddingHorizontal: 4 },
  more: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', borderRadius: 24, paddingHorizontal: 12, minHeight: 40, backgroundColor: c.segment },
  moreText: { fontFamily: f.medium, fontSize: 14, color: c.muted },
  moreHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderTopWidth: 1, borderColor: c.border, marginTop: 4 },
  typeRow: { flexDirection: 'row', gap: 8, alignItems: 'center', width: '100%' }, flex: { flex: 1 },
  addButton: { minHeight: 44, paddingHorizontal: 16, borderRadius: 10, backgroundColor: c.primary, justifyContent: 'center' }, addText: { color: c.white, fontFamily: f.medium, fontSize: 15 },
  micButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, tool: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 12, backgroundColor: c.tint, borderRadius: 12 },
  toolText: { color: c.primary, fontFamily: f.medium, fontSize: 13 }, overlay: { flex: 1, backgroundColor: '#00000066' },
  sheet: {
    backgroundColor: c.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20,
  },
  footer: { gap: 8, paddingVertical: 12, borderTopWidth: 1, borderTopColor: c.border },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 16 }, close: { padding: 12 },
  title: { fontFamily: f.bold, fontSize: 18, color: c.text }, content: { gap: 14, paddingBottom: 20 }, note: { fontFamily: f.regular, fontSize: 13, lineHeight: 21, color: c.muted },
  voice: { alignItems: 'center', gap: 16, paddingVertical: 24 }, live: { fontFamily: f.medium, fontSize: 16, lineHeight: 24, color: c.text, textAlign: 'center' }, transcript: { borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 16, minHeight: 100, fontFamily: f.regular, color: c.text },
  primary: { minHeight: 48, padding: 14, borderRadius: 12, backgroundColor: c.primary, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  white: { color: c.white, fontFamily: f.medium, fontSize: 15 }, secondary: { padding: 12, alignItems: 'center' }, field: { gap: 6 }, label: { fontFamily: f.bold, color: c.text, fontSize: 16 },
  input: { borderWidth: 1, borderColor: c.border, borderRadius: 10, padding: 12, fontFamily: f.regular, color: c.text },
  error: { color: c.danger, fontFamily: f.regular },
});
