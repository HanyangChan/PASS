import { chatApiUrl, localDemo } from './src/runtimeConfig';
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useMemo,
  useState,
  useCallback,
} from 'react';
import { useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Animated,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  useWindowDimensions,
  type TextInput as NativeTextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { NotoSansKR_400Regular } from '@expo-google-fonts/noto-sans-kr/400Regular';
import { NotoSansKR_500Medium } from '@expo-google-fonts/noto-sans-kr/500Medium';
import { NotoSansKR_700Bold } from '@expo-google-fonts/noto-sans-kr/700Bold';
import {
  Home,
  Sparkles,
  Trophy,
  User,
  Gift as GiftIcon,
  ArrowLeft,
  Heart,
  Share2,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Check,
  CircleUser,
  MessageCircle,
  Brain,
  ToggleLeft,
  ALargeSmall,
  Settings,
  CircleHelp,
  Star,
  Calendar as CalendarIcon,
  Clock3,
  Cake,
  Gem,
  GraduationCap,
  Users,
  Puzzle,
  Briefcase,
  HandHeart,
} from 'lucide-react-native';
import SearchIcon from './assets/figma/search.svg';
import FilterIcon from './assets/figma/filter.svg';
import { colors as c, fonts as f } from './src/theme';
import { sheetStyles } from './src/sheetStyles';
import { LargeTextSwitch, Text, TextInput, useLargeText, useTextSize } from './src/Typography';
import { CalendarScreen, ddayLabel, eventEmoji } from './src/CalendarScreen';
import { ChatTools } from './src/ChatTools';
import { ChoiceSummary, memoryNotes, ThinkingSteps } from './src/ThinkingSteps';
import { AgentModeControl, AgentModeStatus, AgentModeToggle } from './src/AgentModeControl';
import { defaultChatAgentMode, type ChatAgentMode } from './src/chatAgentModes';
import { AttachmentPicker, type PhotoAttachment } from './src/AttachmentPicker';
import { recordStorage } from './src/services/recordStorage';
import { accountLabel } from './src/services/authService';
import { memoryContext, personalizeSession, emptyPersonalization, assertSameRecipient, protectRememberedAllergies, withoutRecalledConditions, rememberTurn, createPersonalizationRepository, createCloudPersonalization } from './src/services/personalization';
import { usesRecipientMemory } from '../lib/memory.mjs';
import { usePersonalization } from './src/usePersonalization';
import { useAuth } from './src/auth/AuthProvider';
import { categoryNames, Gift, rankingOccasionOptions, rankingRecipientOptions, rankGifts, selectGifts } from './src/catalog';
import { giftRepository, productRepository, calendarRepository, feedbackRepository, feedbackPreference, historyRepository } from './src/services/localServices';
import { chatTitle, HISTORY_RECOMMENDATION_LIMIT, rankingFeedback, restoreHistorySession, type FeedbackSignal, type PastChat } from './src/chatHistory';
import { demoChatHistory, isDemoChatExample } from './src/demoChatHistory';
import { cardReason } from './src/cardReason';
import { PastChats } from './src/PastChats';
import { PersonalizationPanel } from './src/PersonalizationPanel';
import { RecentGiftList } from './src/RecentGiftList';
import { stampConversation, type CardFeedback } from './src/cardFeedback';
import { createLocalChatService } from './src/services/chatService';
import { createCloudRecords } from './src/services/cloudRecords';
import { createSnapshotPersistence } from './src/services/snapshotPersistence';
import { supabase } from './src/auth/client';
import { randomUUID } from './src/randomId';
import { createDemoChatService, createServerChatService, createStudyChatService, resolveChatUrl, type ServerChatAgentMode } from './src/services/serverChatService';
import type { StudyChatProps } from './src/survey/RecordingChat';
import type { StudyTurn } from './src/survey/studyClient';
import { christmasEvent, daysUntil, upcomingWithin, withDefaultCalendarEvents } from './src/services/calendarDates';
import type { ChatSession, ChatMessage, EngineProduct, CalendarEvent, CalendarEventKind } from './src/domain';
import {
  Chip,
  GiftCard,
  GiftImage,
  ProductImagesContext,
  Tile,
  SectionHeader,
  won,
} from './src/components';
let chatConfigurationError = '';
const chatEndpoint = (() => {
  if (localDemo) return null;
  try { return resolveChatUrl(chatApiUrl); }
  catch (error) { chatConfigurationError = (error as Error).message; return null; }
})();
type Screen = 'home' | 'chat' | 'ranking' | 'calendar' | 'mypage';
const conditionComparisonEnabled = false;
const navItemHeight = 68;
const defaultRankingFilters = {
  recipient: '전체',
  occasion: '전체',
  filter: '전체',
  sort: '인기순',
  priceLimit: null as number | null,
};
const nav = [
  { key: 'home', label: '홈', Icon: Home },
  { key: 'chat', label: 'AI 추천', Icon: Sparkles },
  { key: 'ranking', label: '선물 랭킹', Icon: Trophy },
  { key: 'calendar', label: '캘린더', Icon: CalendarIcon },
  { key: 'mypage', label: '마이페이지', Icon: User },
] as const;
// Two rows that match how people think: who it is for, then which day.
// Home labels are short; the ranking filter uses its own recipient names.
const sortOptions = ['인기순', '낮은 가격순', '높은 가격순'] as const;
const sortHints: Record<string, string> = { 인기순: '후기가 많은 순', '낮은 가격순': '싼 것부터', '높은 가격순': '비싼 것부터' };
const homeRecipient: Record<string, string> = { 부모님: '부모님', 아이: '아이', 연인: '연인', 직장: '직장동료' };
const homeCategories = [
  { title: '누구에게', items: [{ label: '부모님', Icon: Users }, { label: '아이', Icon: Puzzle }, { label: '연인', Icon: Heart }, { label: '직장', Icon: Briefcase }] },
  { title: '어떤 날', items: [{ label: '생일', Icon: Cake }, { label: '결혼', Icon: Gem }, { label: '졸업', Icon: GraduationCap }, { label: '감사', Icon: HandHeart }] },
];
// Secondary or repeated actions use the soft tone so each view keeps one strong button.
function Button({ label, onPress, soft = false, disabled = false }: { label: string; onPress: () => void; soft?: boolean; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.button, soft && s.softButton, disabled && s.disabled]}>
      <Text style={[s.buttonText, soft && s.softButtonText]}>{label}</Text>
    </Pressable>
  );
}
type MyPanel = 'saved' | 'recent' | 'chats' | 'memory' | 'feedback' | 'help';
const myPanelTitles: Record<MyPanel, string> = { saved: '찜한 선물', recent: '최근 본 선물', chats: '지난 대화', memory: 'AI가 기억한 정보', feedback: '지난 피드백 반영', help: '도움말' };
// A list row that opens one item; the value on the right shows the current state before opening it.
function MenuRow({ Icon, label, value, onPress }: { Icon: React.ComponentType<{ size?: number; color?: string }>; label: string; value?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label} onPress={onPress} style={({ pressed }) => [s.menuRow, pressed && s.menuRowPressed]}>
      <Icon size={20} color={c.muted} />
      <Text style={[s.menuLabel, s.flex]}>{label}</Text>
      {!!value && <Text style={s.small}>{value}</Text>}
      <ChevronRight size={18} color={c.muted} />
    </Pressable>
  );
}
function PassBrand() {
  return (
    <View style={s.brand}>
      <View style={s.brandIcon}>
        <GiftIcon size={16} color={c.white} />
      </View>
      <Text style={s.logo}>PASS</Text>
    </View>
  );
}
export function AppContent({
  activeScreen,
  detailPage = false,
  resultPage = false,
  surveyMode,
  study,
  initialMyPanel = null,
}: {
  activeScreen?: Screen;
  detailPage?: boolean;
  resultPage?: boolean;
  surveyMode?: ServerChatAgentMode;
  study?: StudyChatProps;
  initialMyPanel?: MyPanel | null;
}) {
  const state = useContext(PassContext);
  const largeText = useLargeText();
  if (!state) throw new Error('PassProvider is required');
  const {
    screen: baseScreen,
    setScreen,
    chatTabsHidden,
    setChatTabsHidden,
    detail: selectedDetail,
    recordGiftView,
    saved,
    setSaved,
    recent,
    removeRecentGifts,
    events,
    setEvents,
    eventsReady,
    calendarLoadError,
    retryCalendarLoad,
    ready,
    notice,
    conditionMigrationNotice,
    dismissMigrationNotice,
    setNotice,
    syncFailed,
    retrySave,
    recommendation,
    chatPending,
    pendingText,
    pendingNotes,
    agentMode,
    changeAgentMode,
    agentConnected,
    chatError,
    sendChat,
    changeChatConditions,
    resetChat,
    pastChats,
    feedbackEnabled,
    feedbackToggleDisabled,
    changeFeedbackEnabled,
    resumePastChat,
    restoredRecommendations,
    deletePastChat,
    memory,
    heroFailed,
    setHeroFailed,
    recipient,
    setRecipient,
    occasion,
    setOccasion,
    priceLimit,
    setPriceLimit,
    search,
    setSearch,
    filter,
    setFilter,
    showFilter,
    setShowFilter,
    sort,
    setSort,
    session,
    messages,
    setMessages,
    input,
    setInput,
    comparisonId,
    setComparisonId,
    allSaved,
    setAllSaved,
    allRecent,
    setAllRecent,
    chatService,
    rankingProducts,
    rankingByRecipient,
    popularGifts,
    catalogError,
    retryCatalog,
  } = state;
  const router = useRouter();
  const { user } = useAuth();
  const loggedIn = user !== null;
  const profileCaption = user ? accountLabel(user) : '로그인하면 다른 기기에서도 볼 수 있어요';
  const [photo, setPhoto] = useState<PhotoAttachment | null>(null);
  const [draftFilters, setDraftFilters] = useState(defaultRankingFilters);
  const [composerFocused, setComposerFocused] = useState(false);
  // The mode picker starts folded so the chat has room.
  const [agentPanelOpen, setAgentPanelOpen] = useState(false);
  const [studyDetail, setStudyDetail] = useState<{ turnId: string | null } | null>(null);
  const [studyChoice, setStudyChoice] = useState<string | null>(null);
  const studyTurnId = useRef<string | null>(null);
  const reportStudyTurn = study ? (event: StudyTurn) => {
    if (event.outcome === 'ok') studyTurnId.current = event.id;
    study.record(event);
  } : undefined;
  const screen = activeScreen ?? baseScreen;
  const detail = detailPage || studyDetail ? selectedDetail : null;
  const resultsOpen = resultPage;
  const chatRef = useRef<ScrollView>(null),
    inputRef = useRef<NativeTextInput>(null);
  // Keep the bottom menu in chat; only the survey hides it while a reply is pending.
  const hideNavigation = screen === 'chat' && surveyMode && chatPending;
  const [navigationHeight, setNavigationHeight] = useState(navItemHeight + 1);
  const [navigationProgress] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const animation = Animated.timing(navigationProgress, {
      toValue: hideNavigation ? 0 : 1,
      duration: 180,
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [hideNavigation, navigationProgress]);
  useEffect(() => {
    if (Platform.OS === 'web' || screen !== 'chat') return;
    const listener = Keyboard.addListener('keyboardDidHide', () => inputRef.current?.blur());
    return () => listener.remove();
  }, [screen]);
  const followChatEnd = useRef(true);
  const lastChatOffset = useRef(0);
  const chatScrollFrame = useRef<number | null>(null);
  const scrollChatToEnd = useCallback(() => {
    if (!chatRef.current || !followChatEnd.current || chatScrollFrame.current !== null) return;
    chatScrollFrame.current = requestAnimationFrame(() => {
      chatScrollFrame.current = null;
      if (followChatEnd.current) chatRef.current?.scrollToEnd({ animated: false });
    });
  }, []);
  useEffect(() => () => {
    if (chatScrollFrame.current !== null) cancelAnimationFrame(chatScrollFrame.current);
    chatScrollFrame.current = null;
  }, []);
  const followLatestChat = () => {
    followChatEnd.current = true;
    scrollChatToEnd();
  };
  const onChatScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    const offset = contentOffset.y;
    const nearEnd = contentSize.height - layoutMeasurement.height - offset <= 40;
    // Growth alone does not mean the user moved away from the latest message.
    if (nearEnd || offset < lastChatOffset.current) followChatEnd.current = nearEnd;
    lastChatOffset.current = offset;
  };
  const close = (fallback: '/' | '/chat') =>
    router.canGoBack() ? router.back() : router.replace(fallback);
  const setResultsOpen = (open: boolean) => {
    if (open && conditionComparisonEnabled) router.push('/results');
    else if (open) return;
    else close('/chat');
  };
  useEffect(() => {
    if (detailPage && !selectedDetail) router.replace('/');
  }, [detailPage, selectedDetail, router]);
  const navigate = (next: Screen) => {
    setScreen(next);
    setChatTabsHidden(next === 'chat');
    router.replace(
      next === 'home'
        ? '/'
        : next === 'chat'
          ? '/chat'
          : next === 'ranking'
            ? '/ranking'
            : next === 'calendar'
              ? '/calendar'
              : '/mypage',
    );
    setSearch('');
    setFilter('전체');
    setOccasion('전체');
    setPriceLimit(null);
    setAllSaved(false);
    setAllRecent(false);
  };
  const open = (g: Gift) => {
    if (study?.ending) return;
    recordGiftView(g);
    if (study) {
      const turnId = studyTurnId.current;
      study.record({ id: randomUUID(), kind: 'product_opened', productId: g.id, turnId });
      setStudyDetail({ turnId });
    } else router.push('/gift');
  };
  const liked = (g: Gift) => saved.some((p) => p.id === g.id);
  const save = (g: Gift) =>
    setSaved((old) =>
      old.some((p) => p.id === g.id)
        ? old.filter((p) => p.id !== g.id)
        : [...old, g],
    );
  const addEvent = (title: string, date: string, kind: CalendarEventKind) =>
    setEvents((old) => [...old, { id: randomUUID(), title: title.trim(), date, kind }]);
  const removeEvent = (id: string) =>
    setEvents((old) => old.filter((e) => e.id !== id));
  const calendarEvents = useMemo(() => withDefaultCalendarEvents(events), [events]);
  const upcomingEvents = upcomingWithin(calendarEvents, 7);
  const displayedRecommendation = recommendation?.key === JSON.stringify(session)
    && (recommendation.agentMode === (surveyMode ?? agentMode) || recommendation.agentMode === 'local') ? recommendation : null;
  const { question, result, comparison } = displayedRecommendation?.view ?? chatService.view(session);
  const toGift = (product: Parameters<typeof chatService.toGift>[0]): Gift =>
    chatService.toGift(product, session.state);
  const send = (text: string, source: 'typed' | 'quick_reply' = 'typed', fresh?: ChatSession, attachment?: PhotoAttachment) => {
    if ((!text.trim() && !attachment) || study?.ending) return;
    if (!surveyMode) setChatTabsHidden(true);
    followLatestChat();
    // Clear optimistically so a slow (e.g. LLM) round trip can't let further typing
    // pile onto the just-sent text; restore it only if the send actually fails.
    if (source === 'typed') setInput('');
    void sendChat(text, source, fresh, surveyMode, reportStudyTurn, attachment?.dataUrl).then(ok => {
      if (ok) {
        setComparisonId(null);
        if (attachment) setPhoto(current => current === attachment ? null : current);
      }
      else if (ok === false && source === 'typed') setInput(text);
    });
  };
  const chat = (label?: string) => {
    navigate('chat');
    if (label)
      send(label === '부모님' ? '부모님' : `${label} 선물을 찾고 있어요`);
  };
  // Calendar entry: end the current conversation, then send the first message on the fresh session
  // (passed explicitly because setState from resetChat hasn't been applied yet).
  const chatNew = (text: string) => {
    const fresh = resetChat();
    setInput(''); setPhoto(null); setComparisonId(null);
    navigate('chat');
    send(text, 'typed', fresh);
  };
  // Home categories open the matching gift list (what people expect from a category), not a new chat.
  const browseCategory = (label: string) => {
    const who = homeRecipient[label];
    navigate('ranking'); // clears search and filters; set the category after it
    setSort('인기순');
    setRecipient(who ?? '전체');
    setOccasion(who ? '전체' : label);
  };
  const submitComposer = () => {
    if (!chatPending) send(input, 'typed', undefined, photo ?? undefined);
  };
  const onComposerKeyPress = (e: any) => {
    const ev = e.nativeEvent ?? {};
    if (ev.key === 'Escape' && Platform.OS === 'web') {
      inputRef.current?.blur();
      return;
    }
    if (ev.key !== 'Enter' || ev.shiftKey) return;
    if (ev.isComposing || ev.keyCode === 229) return; // Korean IME composition in progress
    if (Platform.OS === 'web') e.preventDefault?.(); // keep Enter from inserting a newline
    submitComposer();
  };
  const changeBudget = (a: any) => {
    if (study?.ending) return;
    void changeChatConditions(a.patch, `예산을 ${won(a.amount)}으로 변경해줘.`, false, surveyMode, reportStudyTurn).then(ok => { if (ok) setComparisonId(null); });
  };
  const cards = (gifts: Gift[], ranked = false, hideDetails = false) =>
    gifts.map((g, i) => (
      <GiftCard
        key={g.id}
        gift={g}
        rank={ranked ? i + 1 : undefined}
        saved={liked(g)}
        onSave={() => save(g)}
        onOpen={() => open(g)}
        hideDetails={hideDetails}
      />
    ));
  const tiles = (gifts: Gift[]) => (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={s.horizontal}
    >
      {gifts.map((g) => (
        <Tile key={g.id} gift={g} onOpen={() => open(g)} saved={liked(g)} onSave={() => save(g)} />
      ))}
    </ScrollView>
  );
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [sortAnchor, setSortAnchor] = useState<{ top: number; bottom: number; right: number } | null>(null);
  const [sortMenuHeight, setSortMenuHeight] = useState<number | null>(null);
  const sortButtonRef = useRef<View>(null);
  const openSortMenu = () => {
    if (sortAnchor) { setSortAnchor(null); return; }
    sortButtonRef.current?.measureInWindow((x, y, width, height) => {
      setSortMenuHeight(null);
      setSortAnchor({ top: y, bottom: y + height, right: x + width });
    });
  };
  const menuInset = 8;
  const menuGap = 4;
  const menuWidth = Math.min(168, Math.max(0, windowWidth - 2 * menuInset));
  const menuMaxHeight = Math.max(0, windowHeight - 2 * menuInset);
  const menuHeight = Math.min(menuMaxHeight, sortMenuHeight ?? sortOptions.length * 44 + 14);
  const menuPosition = sortAnchor && {
    width: menuWidth,
    maxHeight: menuMaxHeight,
    left: Math.max(menuInset, Math.min(sortAnchor.right - menuWidth, windowWidth - menuWidth - menuInset)),
    top: Math.max(menuInset, sortAnchor.bottom + menuGap + menuHeight <= windowHeight - menuInset
      ? sortAnchor.bottom + menuGap
      : Math.min(sortAnchor.top - menuGap - menuHeight, windowHeight - menuInset - menuHeight)),
  };
  const [myPanel, setMyPanel] = useState<MyPanel | null>(initialMyPanel);
  useEffect(() => { if (screen !== 'mypage') setMyPanel(null); }, [screen]);
  const textSize = useTextSize();
  const rankingTitle = [recipient, occasion].filter(v => v !== '전체').join(' · ') + (recipient === '전체' && occasion === '전체' ? '인기 선물' : ' 선물');
  // Show 20 at a time; a new filter starts from the top again.
  const [rankingShown, setRankingShown] = useState(20);
  useEffect(() => setRankingShown(20), [recipient, occasion, search, filter, priceLimit, sort]);
  const ranked = useMemo(() => selectGifts(rankingProducts, { recipient, occasion, search, filter, priceLimit, sort }),
    [rankingProducts, recipient, occasion, search, filter, priceLimit, sort]);
  const filterCategories = useMemo(() => [
    '전체',
    ...new Set(rankingProducts.map(product => categoryNames[product.category] ?? product.category)),
  ], [rankingProducts]);
  const hasRankingFilters = recipient !== '전체' || occasion !== '전체' || filter !== '전체' || priceLimit !== null;
  const sweetnessLabel: Record<string, string> = { unsweetened: '단맛 없음', naturally_sweet: '자연 단맛', sweet: '단맛 있음' };
  const demoValue = (field: string, text: string) => (detail?.demoFields?.includes(field) ? `${text} · 데모 값` : text);
  const info =
    detail?.source === 'engine'
      ? [
          ...(detail.brand ? [['브랜드', detail.brand]] : []),
          ...(detail.nameEn ? [['원제품명', detail.nameEn]] : []),
          ...(detail.sweetness && detail.sweetness !== 'unknown' ? [['단맛', sweetnessLabel[detail.sweetness] ?? detail.sweetness]] : []),
          ['알레르기', detail.allergensDeclared?.length ? `${detail.allergensDeclared.join(', ')} 포함 (상품명 기준 추정)` : '상품명에 표시된 알레르기 성분 없음 · 구매 전 성분표 확인'],
          ['포장', demoValue('packaging', detail.packaging || '기본 포장')],
          ['배송', demoValue('arrival_days', `도착 예정 ${detail.arrival}`)],
          ['배송비', demoValue('shipping_fee_krw', detail.shippingIncluded ? '표시 금액에 포함' : '상품값에서 별도')],
          ['구매', 'PASS에서는 구매할 수 없어요'],
        ]
      : [
          ['배송', '무료배송 · 2–3일 내 출고 (데모)'],
          ['포장', '프리미엄 선물 박스 기본 포함 (데모)'],
          ['교환·반품', '수령 후 7일 이내 가능 (데모)'],
          ['원산지', '국내산 (데모 정보)'],
        ];
  if (!ready || (detailPage && !detail))
    return (
      <View style={s.loading}>
        <ActivityIndicator color={c.primary} />
      </View>
    );
  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar style="dark" />
      {catalogError ? (
        <Pressable accessibilityRole="button" onPress={retryCatalog} style={s.catalogBanner}>
          <Text style={s.catalogBannerText}>상품 정보를 불러오지 못했어요 · 다시 시도</Text>
        </Pressable>
      ) : null}
      <KeyboardAvoidingView
        style={s.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {notice !== '' && (
          <Text accessibilityRole="alert" style={s.note}>
            {notice}
          </Text>
        )}
        {!!conditionMigrationNotice && <View><Text style={s.note}>{conditionMigrationNotice}</Text><Pressable accessibilityRole="button" onPress={dismissMigrationNotice}><Text style={s.note}>확인</Text></Pressable></View>}
        {syncFailed && <Pressable accessibilityRole="button" onPress={retrySave}><Text style={s.note}>기록 저장 다시 시도</Text></Pressable>}
        {study && <View style={[s.brandHeader, s.studyBar]}>
          <Text style={s.small}>참가자 {study.code}</Text>
          <Pressable accessibilityRole="button" disabled={chatPending || study.ending} onPress={study.finish} style={s.reset}>
            <Text style={s.small}>{study.ending ? '저장 중…' : '실험 종료'}</Text>
          </Pressable>
        </View>}
        {!!study?.savingError && <Pressable accessibilityRole="button" disabled={study.ending} onPress={study.retry}>
          <Text accessibilityRole="alert" style={s.note}>{study.savingError} · 기록 저장 다시 시도</Text>
        </Pressable>}
        {detail ? (
          <>
            <ScrollView style={s.flex} contentContainerStyle={s.bottom}>
              <View style={s.hero}>
                {detail.image && !heroFailed ? (
                  <Image
                    accessibilityLabel={detail.name}
                    source={{ uri: detail.image }}
                    style={s.heroImage}
                    resizeMode="cover"
                    onError={() => setHeroFailed(true)}
                  />
                ) : (
                  <View style={s.heroPlaceholder}>
                    {heroFailed ? (
                      <GiftIcon size={48} color={c.subtle} />
                    ) : (
                      <GiftImage gift={detail} size={160} />
                    )}
                  </View>
                )}
                <View style={s.heroTop}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="상세 닫기"
                    onPress={() => study ? setStudyDetail(null) : close('/')}
                    style={s.circle}
                  >
                    <ArrowLeft size={18} color={c.text} />
                  </Pressable>
                  <View style={s.row}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="상세 찜 토글"
                      accessibilityState={{ selected: liked(detail) }}
                      onPress={() => save(detail)}
                      style={s.circle}
                    >
                      <Heart
                        size={18}
                        color={liked(detail) ? c.primary : c.text}
                        fill={liked(detail) ? c.primary : 'none'}
                      />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="선물 공유"
                      onPress={() => {
                        Share.share({
                          message: `PASS 데모 선물: ${detail.name} · ${won(detail.price)}\n${detail.description}\n실제 판매 상품 정보가 아닙니다.`,
                        }).catch(() => setNotice('공유를 열지 못했어요.'));
                      }}
                      style={s.circle}
                    >
                      <Share2 size={18} color={c.text} />
                    </Pressable>
                  </View>
                </View>
                <View style={s.heroTag}>
                  <Text style={s.small}>{detail.category}</Text>
                </View>
              </View>
              <View style={s.detailBody}>
                {detail.rating && (
                  <View style={s.row}>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Star
                        key={i}
                        size={14}
                        color="#F59E0B"
                        fill={
                          i <= Math.round(detail.rating!) ? '#F59E0B' : 'none'
                        }
                      />
                    ))}
                    <Text style={s.small}>{detail.rating}{detail.source === 'engine' ? (detail.ratingCount ? ` · 리뷰 ${detail.ratingCount.toLocaleString('ko-KR')}개` : '') : ' · 연습용 평점'}</Text>
                  </View>
                )}
                <Text style={s.title}>{detail.name}</Text>
                <Text style={s.subtitle}>{detail.description}</Text>
                <Text style={s.detailPrice}>{won(detail.price)}</Text>
                <View style={s.divider} />
                <Text style={s.sectionTitle}>상품 정보</Text>
                {info.map(([label, value]) => (
                  <View key={label} style={s.infoRow}>
                    <Text style={[s.small, s.infoLabel]}>{label}</Text>
                    <Text style={[s.small, s.flex]}>{value}</Text>
                  </View>
                ))}
                {detail.likeCount !== undefined && (
                  <View style={s.banner}>
                    <Heart size={16} color={c.primary} fill={c.primary} />
                    <Text style={[s.small, s.flex]}>
                      {detail.likeCount.toLocaleString()}명이 선택한 선물 · 데모
                      데이터
                    </Text>
                  </View>
                )}
                {detail.link && (
                  <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(detail.link!)}>
                    <Text style={s.sourceLink}>{detail.id.startsWith('searchapi-') ? '원본 상품 보기' : 'Amazon에서 보기'}</Text>
                  </Pressable>
                )}
                <Text style={s.small}>
                  {detail.id.startsWith('searchapi-') ? '국내 쇼핑 검색 결과의 상품 정보예요. 실제 가격과 배송비는 판매처에서 확인해 주세요.' : detail.source === 'engine'
                    ? '평점·가격은 연습용 자료예요. (출처: Kaggle Amazon Products Dataset, Lokesh Parab, CC BY-NC 4.0)'
                    : '상품·가격·평점은 연습용 자료예요. 실제로 살 수는 없어요.'}
                </Text>
              </View>
            </ScrollView>
            <View style={s.detailActions}>
              <View style={s.flex}>
                {study ? <Button label={studyChoice === detail.id ? '선택한 상품' : '이 상품 선택'} disabled={study.ending || studyChoice === detail.id}
                  onPress={() => {
                    study.record({ id: randomUUID(), kind: 'product_selected', productId: detail.id, turnId: studyDetail?.turnId ?? null });
                    setStudyChoice(detail.id);
                  }} /> : <Button
                  label="선물하기"
                  onPress={() =>
                    router.push('/gift-confirm')
                  }
                />}
              </View>
              <Button
                label={liked(detail) ? '찜 해제' : '찜하기'}
                onPress={() => save(detail)}
              />
            </View>
          </>
        ) : resultsOpen ? (
          <>
            <View style={s.header}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="대화로 돌아가기"
                onPress={() => setResultsOpen(false)}
                style={s.iconButton}
              >
                <ArrowLeft size={24} color={c.text} />
              </Pressable>
              <Text style={[s.title, s.flex]}>AI 추천 결과</Text>
            </View>
            <ScrollView style={s.flex} contentContainerStyle={s.bottom}>
              <Text style={s.note}>
                {session.state.recipients.join(' · ')} · 선물 하나{' '}
                {won(session.state.budget.amount_krw || 0)} 이하
              </Text>
              <Text style={s.note}>
                {question.key ? question.text : result.message}
              </Text>
              {!question.key && cards(result.items.map(toGift), true)}
              {!question.key && conditionComparisonEnabled && (
                <View style={s.comparison}>
                  <Text style={s.sectionTitle}>조건을 바꿔보면?</Text>
                  <Text style={s.subtitle}>{comparison.message}</Text>
                  {comparison.alternatives.map((a: any) => (
                    <View key={a.id} style={s.comparisonItem}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ expanded: comparisonId === a.id }}
                        onPress={() =>
                          setComparisonId(comparisonId === a.id ? null : a.id)
                        }
                        style={s.comparisonToggle}
                      >
                        <Text style={[s.small, s.flex]}>
                          예산을 {won(a.delta)} 올리면
                        </Text>
                        <ChevronDown size={18} color={c.primary} />
                      </Pressable>
                      {comparisonId === a.id && (
                        <View style={s.comparisonBody}>
                          <Text style={s.sectionTitle}>
                            {won(a.amount - a.delta)} → {won(a.amount)}
                          </Text>
                          <Text style={s.subtitle}>{a.effectText}</Text>
                          <Text style={s.small}>
                            새 후보: {a.target.name.replace('가상 ', '')} · 전체
                            후보 중 {a.targetRank}위
                          </Text>
                          <Text style={s.small}>
                            {a.exclusionReason.replaceAll(
                              '세트당 예산',
                              '선물 하나 예산',
                            )}
                          </Text>
                          <Text style={s.small}>{a.rankingReason}</Text>
                          <Button
                            label={`예산 ${won(a.amount)}으로 적용`}
                            onPress={() => changeBudget(a)}
                          />
                        </View>
                      )}
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          </>
        ) : (
          <>
            {screen === 'home' ? (
              <ScrollView style={s.flex} contentContainerStyle={s.bottom}>
                <View style={s.brandHeader}>
                  <PassBrand />
                  <View style={s.row}>
                    <LargeTextSwitch />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={loggedIn ? '마이 페이지 열기' : '로그인하기'}
                      onPress={() => loggedIn ? navigate('mypage') : router.push('/login')}
                      style={s.profile}
                    >
                      <User size={18} color={c.muted} />
                    </Pressable>
                  </View>
                </View>
                <View style={s.greeting}>
                  <Text style={s.subtitle}>안녕하세요 👋</Text>
                  <Text style={s.headline}>
                    어떤 선물을{'\n'}찾고 계신가요?
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => chat()}
                    style={s.button}
                  >
                    <Sparkles size={16} color={c.white} />
                    <Text style={s.buttonText}>선물 추천받기</Text>
                  </Pressable>
                </View>
                {upcomingEvents.length > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="다가오는 이벤트, 캘린더 열기"
                    onPress={() => navigate('calendar')}
                    style={s.eventBanner}
                  >
                    <Text style={s.eventBannerEmoji}>{eventEmoji(upcomingEvents[0])}</Text>
                    <View style={s.flex}>
                      <Text style={s.eventBannerText}>
                        {upcomingEvents.length === 1
                          ? `${upcomingEvents[0].title} · ${ddayLabel(daysUntil(upcomingEvents[0].date))}`
                          : `다가오는 이벤트가 ${upcomingEvents.length}개 있어요`}
                      </Text>
                    </View>
                    <ChevronRight size={18} color={c.primary} />
                  </Pressable>
                )}
                <View style={s.homeSection}>
                  <SectionHeader title="이런 선물을 찾고 있나요?" />
                  {homeCategories.map(group => <View key={group.title}>
                  <Text style={s.categoryGroup}>{group.title}</Text>
                  <View style={s.categoryGrid}>
                    {group.items.map(({ label, Icon }) => (
                      <Pressable
                        key={label}
                        accessibilityRole="button"
                        accessibilityLabel={`${label} 선물 목록 보기`}
                        onPress={() => browseCategory(label)}
                        style={s.category}
                      >
                        <View style={s.categoryIcon}>
                          <Icon size={22} strokeWidth={1.6} color={c.text} />
                        </View>
                        <Text style={s.categoryLabel}>{label}</Text>
                      </Pressable>
                    ))}
                  </View>
                  </View>)}
                </View>
                <View style={s.homeSection}>
                  <SectionHeader
                    title="인기 선물"
                    onMore={() => navigate('ranking')}
                  />
                  {tiles(popularGifts)}
                </View>
                <View style={s.homeSection}>
                  <SectionHeader
                    title="최근 본 선물"
                    onMore={() => router.push({ pathname: '/mypage', params: { panel: 'recent' } })}
                  />
                  {recent.length ? (
                    tiles(recent.slice(0, 5))
                  ) : (
                    <Text style={s.empty}>
                      상품을 살펴보면 여기에 기록돼요.
                    </Text>
                  )}
                </View>
              </ScrollView>
            ) : screen === 'ranking' ? (
              <>
                <View style={s.pageHeading}>
                  <Text accessibilityRole="header" style={s.pageTitle}>선물 랭킹</Text>
                  <Text style={s.subtitle}>받는 분과 예산에 맞는 인기 선물을 찾아보세요.</Text>
                </View>
                <ScrollView
                  style={s.flex}
                  contentContainerStyle={s.bottom}
                  keyboardShouldPersistTaps="handled"
                >
                  <View style={s.rankingToolbar}>
                    <View style={[s.searchField, s.flex]}>
                      <SearchIcon />
                      <TextInput
                        accessibilityLabel="선물 이름 검색"
                        value={search}
                        onChangeText={setSearch}
                        placeholder="상품명이나 브랜드 검색"
                        placeholderTextColor={c.muted}
                        style={[s.searchText, s.flex]}
                      />
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setDraftFilters({ recipient, occasion, filter, sort, priceLimit });
                        setShowFilter(true);
                      }}
                      style={[s.filterButton, hasRankingFilters && s.filterActive]}
                    >
                      <FilterIcon />
                      <Text style={s.actionText}>필터</Text>
                    </Pressable>
                  </View>
                  {hasRankingFilters && (
                    <View style={s.appliedFilters}>
                      {recipient !== '전체' && <Chip label={`${recipient} ×`} onPress={() => setRecipient('전체')} />}
                      {occasion !== '전체' && <Chip label={`${occasion} ×`} onPress={() => setOccasion('전체')} />}
                      {filter !== '전체' && <Chip label={`${filter} ×`} onPress={() => setFilter('전체')} />}
                      {priceLimit !== null && <Chip label={`${won(priceLimit)} 이하 ×`} onPress={() => setPriceLimit(null)} />}
                    </View>
                  )}
                  <View style={s.segment}>
                    {Object.keys(rankingByRecipient).map((label) => (
                      <Pressable
                        key={label}
                        accessibilityRole="button"
                        accessibilityState={{ selected: recipient === label }}
                        onPress={() => setRecipient(label)}
                        style={[
                          s.segmentItem,
                          recipient === label && s.segmentSelected,
                        ]}
                      >
                        <Text
                          style={[s.segmentText, recipient === label && s.bold]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={s.sectionHeader}>
                    <View style={s.flex}>
                      <Text style={s.sectionTitle}>{search.trim() ? '검색 결과' : rankingTitle}</Text>
                      <Text style={s.small}>{sortHints[sort]}</Text>
                    </View>
                    {/* A labelled menu shows every order at once; a tap no longer cycles blindly to the next one. */}
                    <Pressable
                      ref={sortButtonRef}
                      accessibilityRole="button"
                      accessibilityLabel={`정렬 방식: ${sort}`}
                      accessibilityHint="눌러서 정렬 방식을 골라요"
                      accessibilityState={{ expanded: !!sortAnchor }}
                      onPress={openSortMenu}
                      style={s.sort}
                    >
                      <Text style={s.small}>정렬 <Text style={s.bold}>{sort}</Text></Text>
                      {sortAnchor ? <ChevronUp size={18} color={c.muted} /> : <ChevronDown size={18} color={c.muted} />}
                    </Pressable>
                  </View>
                  {cards(ranked.slice(0, rankingShown), true)}
                  {ranked.length > rankingShown && <View style={s.moreWrap}><Button soft label={`더 보기 (${ranked.length - rankingShown}개 더)`} onPress={() => setRankingShown(n => n + 20)} /></View>}
                  {!ranked.length && (
                    <View style={s.emptyCard}>
                      <Text style={s.subtitle}>검색 조건에 맞는 선물이 없어요.</Text>
                      <Pressable accessibilityRole="button" style={s.sort} onPress={() => {
                        setSearch('');
                        setRecipient('전체');
                        setOccasion('전체');
                        setFilter('전체');
                        setPriceLimit(null);
                      }}>
                        <Text style={s.actionText}>처음부터 다시</Text>
                      </Pressable>
                    </View>
                  )}
                </ScrollView>
              </>
            ) : screen === 'chat' ? (
              <>
                <View style={s.brandHeader}>
                  <PassBrand />
                  <Pressable
                    accessibilityRole="button"
                    disabled={!!study && (chatPending || study.ending)}
                    onPress={() => {
                      if (study) {
                        study.record({ id: randomUUID(), kind: 'chat_reset' });
                        study.resetConversation();
                        return;
                      }
                      followLatestChat();
                      resetChat();
                      setInput('');
                      setComparisonId(null);
                      setPhoto(null);
                    }}
                    style={s.reset}
                  >
                    <Text style={s.small}>새 대화</Text>
                  </Pressable>
                </View>
                <ChatTools conditions={session.state} onVoice={setInput} pending={chatPending || study?.ending} requestError={chatError} onApply={async (patch) => {
                  if (study?.ending) return false;
                  followLatestChat();
                  const applied = await changeChatConditions(patch, '추천 조건을 변경했어요.', true, surveyMode, reportStudyTurn);
                  if (applied) setComparisonId(null);
                  return applied;
                }} />
                <ScrollView
                  ref={chatRef}
                  style={s.flex}
                  contentContainerStyle={s.chat}
                  onContentSizeChange={scrollChatToEnd}
                  onLayout={scrollChatToEnd}
                  onScroll={onChatScroll}
                  scrollEventThrottle={16}
                  keyboardShouldPersistTaps="handled"
                >
                  <Text style={s.assistant}>
                    선물을 함께 골라볼게요. 누구에게 드릴 선물인가요?
                  </Text>
                  {messages.length === 0 && <View style={s.chatGuide}>
                    <Text style={s.chatGuideTitle}>이렇게 쓰면 돼요</Text>
                    <Text style={s.chatGuideText}>• 아래 버튼을 누르기만 해도 돼요</Text>
                    <Text style={s.chatGuideText}>• 말하듯 편하게 적어도 돼요. 예: 엄마 생신, 5만 원</Text>
                    <Text style={s.chatGuideText}>• 마음에 안 들면 ‘다른 거 보여줘’라고 해 보세요</Text>
                  </View>}
                  {!!chatError && <Text accessibilityRole="alert" style={s.note}>{chatError}</Text>}
                  {messages.map((m, i) => (
                    <Text
                      key={i}
                      style={m.role === 'user' ? s.user : s.assistant}
                    >
                      {m.text}
                    </Text>
                  ))}
                  {!!restoredRecommendations?.length && (
                    <View>
                      <SectionHeader title="이전 추천 상품" />
                      {cards(restoredRecommendations, true, largeText)}
                    </View>
                  )}
                  {restoredRecommendations === null && !question.key && result.items.length === 0 && result.status !== 'reference' && <View style={s.noMatches}>
                    <Text style={s.sectionTitle}>조건에 맞는 선물이 아직 없어요</Text><Text style={s.small}>{result.message}</Text>
                    <Button label="예산을 직접 입력하기" onPress={() => {
                      if (!input.trim()) setInput('예산을 ');
                      inputRef.current?.focus();
                    }}/>
                    <Button label="상품 종류를 바꿔 입력하기" onPress={() => {
                      setNotice('예: “차로 바꿔줘”처럼 입력해주세요. 제외 조건은 그대로 유지해요.');
                      inputRef.current?.focus();
                    }}/>
                  </View>}
                  {restoredRecommendations === null && !question.key && result.items.length > 0 && (
                    <>
                      <ChoiceSummary
                        conditions={displayedRecommendation?.conditions ?? session.state}
                        notes={displayedRecommendation?.notes ?? []}
                        items={result.items}
                      />
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chatCards}>
                        {result.items.map((p: any, i: number) => {
                          const g = toGift(p);
                          const reason = cardReason(p, session.state);
                          return <View key={g.id} style={s.chatCard}>
                            <View style={s.chatCardHero}>
                              <GiftImage gift={g}/>
                              <Text style={s.rankBadge}>{i + 1}순위</Text>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`${g.name} ${liked(g) ? '찜 해제' : '찜하기'}`}
                                accessibilityState={{ selected: liked(g) }}
                                onPress={() => save(g)}
                                style={s.chatCardSave}
                              >
                                <Heart size={20} color={liked(g) ? c.primary : c.muted} fill={liked(g) ? c.primary : 'none'} />
                              </Pressable>
                            </View>
                            <View style={s.chatCardBody}>
                              <Text numberOfLines={2} style={s.sectionTitle}>{g.name}</Text>
                              <Text style={s.chatCardPrice}>{won(g.price)}</Text>
                              {p.birthday_gift_history ? (
                                <Text style={s.cardReason}>{reason}</Text>
                              ) : !largeText && (
                                <>
                                  <Text style={s.small}>{g.shippingIncluded ? '배송비 포함' : '상품값 기준'}</Text>
                                  <Text numberOfLines={2} style={s.cardReason}>{reason}</Text>
                                </>
                              )}
                              <Button label="자세히 보기" onPress={() => open(g)}/>
                            </View>
                          </View>;
                        })}
                      </ScrollView>
                    </>
                  )}
                  {chatPending && !!pendingText && <Text style={s.user}>{pendingText}</Text>}
                  {chatPending && <ThinkingSteps text={pendingText} notes={pendingNotes} />}
                </ScrollView>
                <View style={s.inputArea}>
                  {!surveyMode && hideNavigation && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="하단 메뉴 열기"
                      onPress={() => {
                        inputRef.current?.blur();
                        setComposerFocused(false);
                        setChatTabsHidden(false);
                      }}
                      style={StyleSheet.absoluteFill}
                    />
                  )}
                  <View style={s.chipBar}>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={s.flex}
                      contentContainerStyle={s.chips}
                    >
                      {question.choices.map((choice: string) => (
                        <Chip
                          key={choice}
                          label={choice}
                          onPress={() => send(choice, 'quick_reply')}
                        />
                      ))}
                    </ScrollView>
                    {!surveyMode && <AgentModeToggle expanded={agentPanelOpen} onToggle={() => setAgentPanelOpen(old => !old)} />}
                  </View>
                  {photo && <View style={s.attachmentRow}><Pressable accessibilityRole="button" accessibilityLabel={`${photo.name} 첨부 제거`} disabled={chatPending} onPress={() => setPhoto(null)} style={s.attachmentChip}><Text numberOfLines={1} style={s.small}>{photo.name} ×</Text></Pressable></View>}
                  {!surveyMode && agentPanelOpen && (
                    <AgentModeControl
                      value={agentMode}
                      onChange={next => {
                        if (!changeAgentMode(next)) return;
                        setComparisonId(null);
                        followLatestChat();
                        inputRef.current?.focus();
                      }}
                      disabled={chatPending}
                      connected={agentConnected}
                    />
                  )}
                  <View style={s.composer}>
                    {!study && <AttachmentPicker onSelect={setPhoto} disabled={chatPending} onLogin={loggedIn ? undefined : () => router.push('/login')}/>}
                    <View style={[s.inputShell, composerFocused && s.inputShellFocused]}>
                    <TextInput
                      ref={inputRef}
                      accessibilityLabel="선물 조건 입력"
                      value={input}
                      onChangeText={setInput}
                      onFocus={() => setComposerFocused(true)}
                      onBlur={() => setComposerFocused(false)}
                      underlineColorAndroid="transparent"
                      onKeyPress={onComposerKeyPress}
                      editable={!chatPending && !study?.ending}
                      placeholder={chatPending ? '보내는 중…' : '받는 분, 예산을 말해 주세요'}
                      maxLength={1200}
                      multiline
                      style={[s.input, s.flex, chatPending && s.inputDisabled]}
                    />
                    <ChatTools mode="voice" conditions={session.state} onVoice={setInput} />
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="메시지 보내기"
                      disabled={chatPending || study?.ending || (!input.trim() && !photo)}
                      onPress={submitComposer}
                      style={[s.send, !input.trim() && !photo && s.disabled]}
                    >
                      <ArrowUp size={22} color={input.trim() || photo ? c.white : c.muted} />
                    </Pressable>
                  </View>
                  {!surveyMode && !agentPanelOpen && <AgentModeStatus value={agentMode} connected={agentConnected} onExpand={() => setAgentPanelOpen(true)} />}
                </View>
              </>
            ) : screen === 'calendar' ? (
              <CalendarScreen
                events={calendarEvents}
                ready={eventsReady}
                loadError={calendarLoadError}
                onRetry={retryCalendarLoad}
                onAdd={addEvent}
                onRemove={removeEvent}
                onRecommend={event => {
                  // The event already names who and which day, so the chat starts with both filled in.
                  // Add the day when the title alone does not say it ("민수" → "민수 생일").
                  const title = event.title.trim();
                  const day = event.kind === 'birthday' && !/생일|생신/.test(title) ? ' 생일'
                    : event.kind === 'anniversary' && event.id !== christmasEvent.id && !/기념/.test(title) ? ' 기념일' : '';
                  chatNew(`${title}${day} 선물 추천해 주세요`);
                }}
              />
            ) : (
              <ScrollView style={s.flex} contentContainerStyle={s.bottom}>
                {myPanel ? (
                  <>
                    {/* One item per page with a visible way back, so people always know where they are. */}
                    <View style={s.myBackBar}>
                      <Pressable accessibilityRole="button" accessibilityLabel="마이페이지로 돌아가기" onPress={() => setMyPanel(null)} style={s.iconButton}>
                        <ArrowLeft size={22} color={c.text} />
                      </Pressable>
                      <Text accessibilityRole="header" style={s.title}>{myPanelTitles[myPanel]}</Text>
                    </View>
                    <View style={myPanel === 'memory' ? undefined : s.accountSection}>
                      {myPanel === 'saved' || myPanel === 'recent' ? (
                        (myPanel === 'saved' ? saved : recent).length ? (
                          myPanel === 'recent'
                            ? <RecentGiftList gifts={recent} isSaved={liked} onSave={save} onOpen={open} onRemove={removeRecentGifts} />
                            : cards(saved)
                        ) : (
                          <View style={s.myEmpty}>
                            <Text style={s.empty}>{myPanel === 'saved' ? '찜한 선물이 없어요. 마음에 드는 선물의 하트를 눌러보세요.' : '아직 살펴본 선물이 없어요.'}</Text>
                            <Button soft label="인기 선물 보기" onPress={() => navigate('ranking')} />
                          </View>
                        )
                      ) : myPanel === 'memory' ? (
                        <PersonalizationPanel store={memory} saved={saved} disabled={chatPending} />
                      ) : myPanel === 'chats' || myPanel === 'feedback' ? (
                        <PastChats
                          show={myPanel}
                          chats={pastChats}
                          feedbackEnabled={feedbackEnabled}
                          feedbackToggleDisabled={feedbackToggleDisabled}
                          onFeedbackChange={changeFeedbackEnabled}
                          busy={chatPending}
                          open={async chat => {
                            await resumePastChat(chat);
                            setComparisonId(null);
                            setPhoto(null);
                            navigate('chat');
                          }}
                          remove={loggedIn ? deletePastChat : undefined}
                        />
                      ) : (
                        <Text style={s.help}>
                          실제 결제·배송은 아직 할 수 없어요. {user?.isDemo
                            ? '시연 계정과 기록은 이 브라우저에 저장돼요.'
                            : loggedIn ? '대화(최근 30개)와 선물 기록은 계정에 저장돼서 다른 기기에서도 볼 수 있어요.'
                              : '로그인하지 않으면 지난 대화(최대 30개), 찜, 최근 본 선물이 이 기기에만 남아요.'}
                        </Text>
                      )}
                    </View>
                  </>
                ) : (
                  <>
                    <View style={s.pageHeading}>
                      <Text accessibilityRole="header" style={s.pageTitle}>마이페이지</Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={loggedIn ? ['내 프로필', profileCaption].filter(Boolean).join(', ') : '로그인하기'}
                      onPress={() => router.push(loggedIn ? '/account' : '/login')}
                      style={({ pressed }) => [s.myProfile, pressed && s.menuRowPressed]}
                    >
                      <CircleUser size={36} color={c.text} />
                      <View style={s.flex}>
                        <Text style={s.sectionTitle}>{loggedIn ? '내 프로필' : '로그인하기'}</Text>
                        {profileCaption && <Text style={s.small}>{profileCaption}</Text>}
                      </View>
                      <ChevronRight size={20} color={c.muted} />
                    </Pressable>
                    <View style={s.myShortcuts}>
                      {([
                        { label: '찜한 선물', count: saved.length, Icon: Heart, onPress: () => setMyPanel('saved') },
                        { label: '최근 본', count: recent.length, Icon: Clock3, onPress: () => setMyPanel('recent') },
                        { label: '선물 기록', count: null, Icon: GiftIcon, onPress: () => router.push('/account') },
                      ] as const).map(({ label, count, Icon, onPress }) => (
                        <Pressable
                          key={label}
                          accessibilityRole="button"
                          accessibilityLabel={count === null ? label : `${label} ${count}개`}
                          onPress={onPress}
                          style={({ pressed }) => [s.myShortcut, pressed && s.menuRowPressed]}
                        >
                          <Icon size={22} color={c.primary} />
                          <Text style={s.menuLabel}>{label}</Text>
                          {count !== null && <Text style={s.small}>{count}개</Text>}
                        </Pressable>
                      ))}
                    </View>
                    <Text accessibilityRole="header" style={s.myGroup}>AI 추천 관리</Text>
                    <MenuRow Icon={MessageCircle} label="지난 대화" value={`${pastChats.length}개`} onPress={() => setMyPanel('chats')} />
                    <MenuRow
                      Icon={Brain}
                      label="AI가 기억한 정보"
                      value={memory.ready ? `받는 분 ${memory.data.persons.length}명` : memory.error ? '불러오기 실패' : '불러오는 중'}
                      onPress={() => setMyPanel('memory')}
                    />
                    <MenuRow Icon={ToggleLeft} label="지난 피드백 반영" value={feedbackEnabled ? '켜짐' : '꺼짐'} onPress={() => setMyPanel('feedback')} />
                    <Text accessibilityRole="header" style={s.myGroup}>설정 및 지원</Text>
                    {/* A switch changes the setting in place: no extra page for a single on/off. */}
                    <View style={s.menuRow}>
                      <ALargeSmall size={20} color={c.muted} />
                      <Text style={[s.menuLabel, s.flex]}>큰 글씨</Text>
                      <Switch
                        accessibilityLabel="큰 글씨"
                        value={textSize.large}
                        disabled={!textSize.ready}
                        onValueChange={textSize.setLarge}
                        trackColor={{ false: c.border, true: c.primary }}
                        {...({ activeThumbColor: c.white } as object)}
                      />
                    </View>
                    <MenuRow Icon={Settings} label="계정 설정" value={user?.isDemo ? '시연 계정' : loggedIn ? '로그아웃' : '로그인'} onPress={() => router.push(loggedIn ? '/account' : '/login')} />
                    <MenuRow Icon={CircleHelp} label="도움말" onPress={() => setMyPanel('help')} />
                  </>
                )}
              </ScrollView>
            )}
            {!study && <Animated.View
              accessibilityElementsHidden={hideNavigation}
              importantForAccessibility={hideNavigation ? 'no-hide-descendants' : 'auto'}
              aria-hidden={hideNavigation || undefined}
              style={[
                s.navigationFrame,
                {
                  maxHeight: navigationProgress.interpolate({ inputRange: [0, 1], outputRange: [0, navigationHeight] }),
                  pointerEvents: hideNavigation ? 'none' : 'auto',
                },
              ]}
            >
              <View style={s.navigation} onLayout={event => setNavigationHeight(event.nativeEvent.layout.height)}>
                {nav.map(({ key, label, Icon }) => (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    tabIndex={hideNavigation ? -1 : undefined}
                    accessibilityState={{ selected: screen === key }}
                    onPress={() => navigate(key)}
                    style={s.navItem}
                  >
                    <Icon
                      size={20}
                      color={screen === key ? c.primary : c.muted}
                    />
                    <Text style={[s.navText, screen === key && s.active]}>
                      {label}
                    </Text>
                    {screen === key && <View style={s.navIndicator} />}
                  </Pressable>
                ))}
              </View>
            </Animated.View>}
          </>
        )}
      </KeyboardAvoidingView>
      {/* Keep the floating menu anchored to 정렬 without moving the results underneath. */}
      <Modal visible={!!sortAnchor && activeScreen === 'ranking'} transparent animationType="fade" onRequestClose={() => setSortAnchor(null)}>
        <Pressable accessibilityLabel="정렬 메뉴 닫기" onPress={() => setSortAnchor(null)} style={s.sortBackdrop}>
          {menuPosition && (
            <View accessibilityRole="menu" style={[s.sortMenu, menuPosition]} onLayout={event => setSortMenuHeight(event.nativeEvent.layout.height)}>
              <ScrollView style={sheetStyles.scroll} contentContainerStyle={s.sortMenuContent}>
                {sortOptions.map(option => (
                  <Pressable
                    key={option}
                    accessibilityRole="menuitem"
                    accessibilityState={{ selected: sort === option }}
                    onPress={() => { setSort(option); setSortAnchor(null); }}
                    style={({ pressed }) => [s.sortOption, pressed && s.sortOptionPressed]}
                  >
                    <View style={s.sortCheck}>{sort === option && <Check size={18} color={c.primary} />}</View>
                    <Text style={[s.sortOptionText, sort === option && s.bold]}>{option}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}
        </Pressable>
      </Modal>
      <Modal
        visible={showFilter && activeScreen === 'ranking'}
        transparent
        animationType="slide"
        onRequestClose={() => setShowFilter(false)}
      >
        <View style={[s.overlay, sheetStyles.overlay]}>
          <SafeAreaView edges={['bottom', 'left', 'right']} style={[s.sheet, sheetStyles.sheet]}>
            <View style={s.row}><Text style={[s.title,s.flex]}>필터</Text><Pressable accessibilityRole="button" accessibilityLabel="필터 닫기" onPress={() => setShowFilter(false)} style={s.iconButton}><Text style={s.sectionTitle}>×</Text></Pressable></View>
            <ScrollView style={sheetStyles.scroll} contentContainerStyle={{ gap: 16 }} keyboardShouldPersistTaps="handled">
              {([
                { title: '받는 분', key: 'recipient', options: rankingRecipientOptions },
                { title: '선물 상황', key: 'occasion', options: rankingOccasionOptions },
                { title: '정렬', key: 'sort', options: sortOptions },
                { title: '상품군', key: 'filter', options: filterCategories },
              ] as const).map(({ title, key, options }) => (
                <View key={key} style={s.filterGroup}>
                  <Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>
                  <View style={s.filterChoices}>
                    {options.map(label => (
                      <Chip key={label} label={label} selected={draftFilters[key] === label}
                        onPress={() => setDraftFilters(current => ({ ...current, [key]: label }))} />
                    ))}
                  </View>
                </View>
              ))}
              <View style={s.filterGroup}>
                <Text accessibilityRole="header" style={s.sectionTitle}>가격</Text>
                <View style={s.filterChoices}>
                  {[null, 30000, 50000, 100000].map(value => (
                    <Chip key={String(value)} label={value === null ? '전체' : `${value / 10000}만 원 이하`}
                      selected={draftFilters.priceLimit === value}
                      onPress={() => setDraftFilters(current => ({ ...current, priceLimit: value }))} />
                  ))}
                </View>
              </View>
            </ScrollView>
            <View style={s.row}>
              <Pressable accessibilityRole="button" style={s.filterReset} onPress={() => setDraftFilters(defaultRankingFilters)}>
                <Text style={s.actionText}>초기화</Text>
              </Pressable>
              <View style={s.flex}>
                <Button label="필터 적용" onPress={() => {
                  setRecipient(draftFilters.recipient);
                  setOccasion(draftFilters.occasion);
                  setFilter(draftFilters.filter);
                  setSort(draftFilters.sort);
                  setPriceLimit(draftFilters.priceLimit);
                  setShowFilter(false);
                }} />
              </View>
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
export function usePassContext() {
  const state = useContext(PassContext);
  if (!state) throw new Error('PassProvider is required');
  return state;
}
const studyMemoryRepository = { load: async () => emptyPersonalization(), save: async () => {} };
function usePassState(studyAuthorization?: string) {
  const { user } = useAuth();
  const isStudy = Boolean(studyAuthorization);
  const isDemo = !isStudy && user?.isDemo === true;
  const owner = isStudy || isDemo ? undefined : user?.id;
  const [catalog, setCatalog] = useState<{ products: EngineProduct[]; error: string }>({ products: [], error: productRepository ? '' : '상품 서버 설정이 필요해요.' });
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  useEffect(() => {
    if (!productRepository) return;
    let live = true;
    productRepository.load().then(
      products => { if (live) setCatalog({ products, error: '' }); },
      (error: Error) => { if (live) setCatalog(old => ({ ...old, error: error.message })); },
    );
    if (!localDemo) productRepository.loadRanking().then(
      products => { if (live) setRankingProducts(products); },
      () => { /* the ranking falls back to the chat catalog */ },
    );
    return () => { live = false; };
  }, [catalogAttempt]);
  // Amazon + Korean web catalog for the ranking tab, independent of the chat server's catalog.
  const [rankingProducts, setRankingProducts] = useState<EngineProduct[] | null>(null);
  const rankingCatalog = rankingProducts ?? catalog.products;
  // Existing evaluations still inform ranking when the user enables past feedback.
  const [rankingSignal, setRankingSignal] = useState<FeedbackSignal[]>([]);
  const rankingSignalRef = useRef<FeedbackSignal[]>([]);
  const pastFeedback = useRef<CardFeedback[]>([]);
  const guestSession = useRef(randomUUID());
  const memoryRepository = useMemo(() => isStudy ? studyMemoryRepository : owner && supabase ? createCloudPersonalization(supabase, owner) : createPersonalizationRepository(recordStorage, null, randomUUID), [isStudy, owner]);
  const memory = usePersonalization(memoryRepository, Boolean(user) && !isStudy);
  // Services read memory at request time; the ref keeps them stable across memory updates.
  const memoryRef = useRef(memory.current);
  memoryRef.current = memory.current;
  const [feedbackEnabled, setFeedbackEnabled] = useState(true);
  const feedbackEnabledRef = useRef(true);
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [pastChats, setPastChats] = useState<PastChat[]>([]);
  const viewingDemoExample = useRef(false);
  const [chatRecommendations, setChatRecommendations] = useState<Gift[]>();
  const [restoredRecommendations, setRestoredRecommendations] = useState<Gift[] | null>(null);
  const [agentMode, setAgentMode] = useState<ChatAgentMode>(defaultChatAgentMode);
  const resumedGuestId = useRef<string | null>(null);
  const deletedPastChats = useRef(new Set<string>());
  const rememberedFor = useCallback((recipients: string[]) => memoryContext(memoryRef.current() ?? emptyPersonalization(), recipients), []);
  const chatService = useMemo(() => createLocalChatService(catalog.products, () => feedbackEnabledRef.current ? rankingSignalRef.current : [], () => guestSession.current, usesRecipientMemory(agentMode) ? rememberedFor : undefined), [catalog.products, agentMode, rememberedFor]);
  const rankingByRecipient = useMemo(() => rankGifts(rankingCatalog), [rankingCatalog]);
  const cloud = useRef<ReturnType<typeof createCloudRecords> | null>(null);
  const persistence = useRef(createSnapshotPersistence());
  const saveRevision = useRef(0);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [calendarLoadAttempt, setCalendarLoadAttempt] = useState(0);
  const [calendarLoadError, setCalendarLoadError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [conditionMigrationNotice, setConditionMigrationNotice] = useState('');
  const [syncFailed, setSyncFailed] = useState(false);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const [chatTabsHidden, setChatTabsHidden] = useState(false);
  const [screen, setScreen] = useState<Screen>('home'),
    [detail, setDetail] = useState<Gift | null>(null),
    [saved, setSaved] = useState<Gift[]>([]),
    [recent, setRecent] = useState<Gift[]>([]),
    [events, setEvents] = useState<CalendarEvent[]>([]),
    [eventsReady, setEventsReady] = useState(false),
    [ready, setReady] = useState(isStudy),
    [notice, setNotice] = useState(''),
    [heroFailed, setHeroFailed] = useState(false);
  const [recipient, setRecipient] = useState('전체'),
    [occasion, setOccasion] = useState('전체'),
    [priceLimit, setPriceLimit] = useState<number | null>(null),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState('전체'),
    [showFilter, setShowFilter] = useState(false),
    [sort, setSort] = useState('인기순');
  const [session, setSession] = useState<ChatSession>(() => chatService.createSession()),
    [messages, setMessages] = useState<ChatMessage[]>([]),
    [input, setInput] = useState(''),
    [comparisonId, setComparisonId] = useState<string | null>(null),
    [allSaved, setAllSaved] = useState(false),
    [allRecent, setAllRecent] = useState(false);
  const serverChat = useMemo(() => {
    const feedback = () => feedbackEnabledRef.current ? rankingSignalRef.current : [];
    const feedbackScope = () => guestSession.current;
    if (isDemo && chatApiUrl) return createDemoChatService(chatApiUrl, feedback, feedbackScope, rememberedFor);
    if (!chatEndpoint) return null;
    if (studyAuthorization) return createStudyChatService(chatEndpoint, studyAuthorization, feedback, feedbackScope, rememberedFor);
    return owner && supabase ? createServerChatService(chatEndpoint, supabase.auth, owner, fetch, feedback, feedbackScope, rememberedFor) : null;
  }, [isDemo, owner, rememberedFor, studyAuthorization]);
  const [recommendation, setRecommendation] = useState<{
    key: string;
    view: ReturnType<typeof chatService.view>;
    conditions: ChatSession['state'];
    notes: string[];
    agentMode: ServerChatAgentMode | 'local';
  } | null>(null);
  const [chatPending, setChatPending] = useState(false);
  const [pendingText, setPendingText] = useState('');
  const [pendingNotes, setPendingNotes] = useState<string[]>([]);
  const [chatError, setChatError] = useState(chatConfigurationError);
  const cardFeedbackRef = useRef<CardFeedback[]>([]);
  const chatFlight = useRef<{ revision: number; controller: AbortController | null }>({ revision: 0, controller: null });
  const recordGiftView = (gift: Gift) => {
    setDetail(gift);
    setHeroFailed(false);
    setRecent(previous => [gift, ...previous.filter(item => item.id !== gift.id)].slice(0, 20));
  };
  useEffect(() => () => { chatFlight.current.revision++; chatFlight.current.controller?.abort(); }, []);
  const runChat = async (operation: 'turn' | 'conditions' | 'view', text: string, patch?: Parameters<typeof chatService.updateConditions>[1], clearIssues = true, source: 'typed' | 'quick_reply' = 'typed', fresh?: ChatSession, requestMode: ServerChatAgentMode = agentMode, reportTurn?: (event: StudyTurn) => void, image?: string) => {
    if (!ready || chatFlight.current.controller) return false;
    if ((owner || isStudy) && chatConfigurationError) { setChatError(chatConfigurationError); return false; }
    if (image && !serverChat) { setChatError('사진 추천 서버에 연결하지 못했어요. 다시 시도해 주세요.'); return false; }
    const displayText = image ? ['사진 첨부', text.trim()].filter(Boolean).join('\n') : text.trim();
    const controller = new AbortController();
    const revision = ++chatFlight.current.revision;
    const started = reportTurn ? performance.now() : 0;
    const studyTurn = reportTurn ? { id: randomUUID(), kind: 'chat_turn' as const, source: operation === 'conditions' ? 'conditions' as const : source, userText: text.trim() } : null;
    let recordedTurn: StudyTurn | null = null;
    chatFlight.current.controller = controller; setChatPending(true); setChatError('');
    setPendingText(operation === 'turn' ? displayText : '');
    refreshSignal();
    try {
      // `fresh` is a just-reset session whose state hasn't rendered yet; use it instead of the stale closure.
      const baseSession = fresh ?? session, baseMessages = fresh ? [] : messages;
      const useMemory = usesRecipientMemory(requestMode);
      const remembered = useMemory ? memory.current() : null;
      const personalized = personalizeSession(baseSession, remembered ?? emptyPersonalization(),
        operation === 'turn' ? text : '', patch?.recipients, !serverChat && operation === 'turn', useMemory);
      const requestSession = personalized.session;
      const requestPatch = patch?.recipients ? { ...patch, recipients: requestSession.state.recipients } : patch;
      setPendingNotes(remembered ? memoryNotes(remembered, requestSession.state) : []);
      const turn = serverChat
        ? operation === 'turn' ? await serverChat.send(requestSession, text, requestSession.state.recipients.join() === baseSession.state.recipients.join() ? baseMessages : [], source, controller.signal, requestMode, image)
          : operation === 'conditions' ? await serverChat.updateConditions(requestSession, requestPatch!, clearIssues, controller.signal, requestMode)
          : await serverChat.view(requestSession, controller.signal, requestMode)
        : operation === 'turn' ? await chatService.send(requestSession, text, baseMessages) : chatService.updateConditions(requestSession, requestPatch ?? {}, clearIssues);
      assertSameRecipient(requestSession, turn.session);
      const rankedConditions = turn.session.state;
      const confirmed = withoutRecalledConditions(turn.session, requestSession.state, personalized.explicitState, patch);
      if (remembered?.persons.length) turn.session = protectRememberedAllergies(turn.session, remembered);
      // A newer revision (new chat / another send) superseded this one; drop the result without
      // treating it as a failure, so the caller doesn't restore this request's stale draft text.
      if (chatFlight.current.revision !== revision) return null;
      const serverResult = 'view' in turn ? turn : null;
      const view = serverResult?.view ?? chatService.view(turn.session);
      const conditions = serverResult ? rankedConditions : turn.session.state;
      setRecommendation({
        key: JSON.stringify(confirmed),
        view,
        conditions,
        notes: remembered ? memoryNotes(remembered, conditions, view.result.items) : [],
        agentMode: serverResult ? requestMode : 'local',
      });
      setRestoredRecommendations(null);
      if (operation === 'view' && JSON.stringify(confirmed) !== JSON.stringify(baseSession)) setSession(confirmed);
      if (operation !== 'view') {
        viewingDemoExample.current = false;
        const { result } = view;
        if (result.items.length || isDemo) {
          setChatRecommendations(result.items.slice(0, HISTORY_RECOMMENDATION_LIMIT)
            .map(product => chatService.toGift(product, conditions)));
        }
        setSession(confirmed);
        const recalled = personalized?.reasons.length ? `${personalized.reasons.join(' ')}

` : '';
        const assistantText = recalled + turn.message;
        setMessages(old => [...old, { role: 'user', text: displayText }, { role: 'assistant', text: assistantText }]);
        if (studyTurn) recordedTurn = {
          ...studyTurn,
          outcome: 'ok',
          responseMs: Math.round(performance.now() - started),
          assistantText: assistantText.slice(0, 16000),
          mode: serverResult?.mode ?? 'local',
          productIds: view.question.key ? [] : result.items.map(product => product.id),
        };
        void memory.update(old => rememberTurn(old, baseSession, confirmed, new Date().toISOString(), randomUUID));
      }
      return true;
    } catch (error) {
      if (chatFlight.current.revision !== revision) return null;
      setChatError((error as Error).message || '추천 요청에 실패했어요. 다시 보내주세요.');
      return false;
    } finally {
      if (studyTurn) reportTurn?.(recordedTurn ?? {
        ...studyTurn,
        outcome: controller.signal.aborted ? 'cancelled' : 'failed',
        responseMs: Math.round(performance.now() - started),
      });
      if (chatFlight.current.revision === revision) {
        chatFlight.current.controller = null;
        setChatPending(false);
        setPendingText('');
        setPendingNotes([]);
      }
    }
  };
  const changeFeedbackEnabled = async (enabled: boolean) => {
    if (chatFlight.current.controller || feedbackSaving || feedbackEnabledRef.current === enabled) return;
    feedbackEnabledRef.current = enabled;
    setFeedbackEnabled(enabled);
    setFeedbackSaving(true);
    setRecommendation(null);
    if (serverChat) void runChat('view', '');
    try {
      await feedbackPreference.save(owner, enabled);
    } catch {
      setNotice('평가 반영 설정을 저장하지 못했어요.');
    } finally {
      setFeedbackSaving(false);
    }
  };
  useEffect(() => {
    if (ready && messages.length && restoredRecommendations === null && serverChat && !chatFlight.current.controller &&
        recommendation?.key !== JSON.stringify(session)) void runChat('view', '');
    // Restore ranking for an existing conversation without saved recommendations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, serverChat]);
  const refreshSignal = (past = pastFeedback.current) => {
    const next = rankingFeedback(past, cardFeedbackRef.current);
    if (JSON.stringify(next) === JSON.stringify(rankingSignalRef.current)) return;
    rankingSignalRef.current = next; setRankingSignal(next);
  };
  const archiveCurrentChat = (activeId: string | null) => {
    if (isStudy || viewingDemoExample.current) return;
    // The ending chat becomes history: its feedback now counts as past, and guests archive it on the device.
    if (messages.length) {
      const id = activeId ?? resumedGuestId.current ?? guestSession.current;
      const feedback = stampConversation(cardFeedbackRef.current, id);
      pastFeedback.current = [...pastFeedback.current, ...feedback];
      const ended: PastChat = { id, at: new Date().toISOString(), title: chatTitle(messages), recipients: session.state.recipients, messages: cloud.current ? null : messages, feedback, recommendations: chatRecommendations, session };
      setPastChats(old => [ended, ...old.filter(c => c.id !== ended.id)].slice(0, 30));
      if (!cloud.current) historyRepository.archive(ended).catch(() => setNotice('기기에 지난 대화를 저장하지 못했어요.'));
    }
  };
  const resetChat = () => {
    archiveCurrentChat(cloud.current?.currentId() ?? null);
    viewingDemoExample.current = false;
    resumedGuestId.current = null; setRestoredRecommendations(null);
    cardFeedbackRef.current = []; cloud.current?.setFeedback([]); guestSession.current = randomUUID();
    chatFlight.current.revision++; chatFlight.current.controller?.abort(); chatFlight.current.controller = null;
    setChatPending(false); setPendingText(''); setPendingNotes([]); setChatError(''); setRecommendation(null); setChatRecommendations(undefined);
    const next = chatService.createSession();
    setSession(next); setMessages([]);
    return next;
  };
  const changeAgentMode = (next: ChatAgentMode) => {
    if (next === agentMode || chatFlight.current.controller) return false;
    resetChat();
    setAgentMode(next);
    return true;
  };
  const resumePastChat = async (chat: PastChat) => {
    if (!ready || chatFlight.current.controller) throw new Error('현재 요청을 마친 후 다시 시도해주세요.');
    const controller = new AbortController();
    const revision = ++chatFlight.current.revision;
    chatFlight.current.controller = controller; setChatPending(true);
    const repository = cloud.current;
    let activeId = repository?.currentId() ?? null;
    try {
      if (repository && messages.length) await repository.saveChat(session, messages, chatRecommendations);
      activeId = repository?.currentId() ?? activeId;
      const detail = repository ? await repository.resumeConversation(chat.id, controller.signal)
        : { messages: chat.messages ?? [], recommendations: chat.recommendations ?? [], session: chat.session, feedback: chat.feedback };
      const restored = await restoreHistorySession(detail, chatService);
      if (controller.signal.aborted || chatFlight.current.revision !== revision) throw new Error('대화 불러오기가 취소됐어요.');
      archiveCurrentChat(activeId);
      const example = isDemo && isDemoChatExample(chat.id);
      viewingDemoExample.current = example;
      const storedFeedback = detail.feedback ?? chat.feedback;
      guestSession.current = storedFeedback.findLast(f => f.kind === 'gift_preference')?.context?.scope ?? (repository || example ? randomUUID() : chat.id);
      const feedback = stampConversation(storedFeedback, repository ? '' : guestSession.current);
      resumedGuestId.current = repository || example ? null : chat.id;
      cardFeedbackRef.current = feedback;
      repository?.setFeedback(feedback);
      setPastChats(old => old.filter(item => item.id !== chat.id));
      pastFeedback.current = pastFeedback.current.filter(item => item.conversationId !== chat.id);
      refreshSignal();
      setSession(restored); setMessages(detail.messages); setInput('');
      setChatRecommendations(detail.recommendations); setRestoredRecommendations(detail.recommendations.length ? detail.recommendations : null);
      setNotice(!detail.recommendations.length && !chatService.view(restored).question.key
        ? '저장된 추천 상품이 없어 이전 대화의 조건으로 다시 추천해요.'
        : '');
      setRecommendation(null); setChatError('');
      if (!isDemo) persistence.current.restoreKey('chat', JSON.stringify({ session: restored, messages: detail.messages, recommendations: detail.recommendations }));
    } finally {
      if (chatFlight.current.revision === revision) { chatFlight.current.controller = null; setChatPending(false); }
    }
  };
  useEffect(() => {
    if (isStudy) return;
    let mounted = true;
    const repository = owner && supabase ? createCloudRecords(supabase, owner, randomUUID) : null;
    cloud.current = repository;
    setLoadError('');
    const emptySession = chatService.createSession();
    const restore = repository ? repository.load(emptySession) : Promise.all([
      giftRepository.load(), isDemo ? historyRepository.loadActive() : null,
    ]).then(([records, active]) => ({
      ...records, activeId: active?.id, session: active?.session ?? emptySession,
      messages: active?.messages ?? [], recommendations: active?.recommendations, feedback: active?.feedback,
    }));
    Promise.all([restore, feedbackPreference.load(owner).catch(() => true)]).then(([records, enabled]) => {
      if (!mounted) return;
      feedbackEnabledRef.current = enabled; setFeedbackEnabled(enabled);
      setSaved(records.saved); setRecent(records.recent);
      if ('migrationNotice' in records && records.migrationNotice) setConditionMigrationNotice(String(records.migrationNotice));
      setSession(records.session); setMessages(records.messages);
      if ('recommendations' in records && Array.isArray(records.recommendations)) { setChatRecommendations(records.recommendations); setRestoredRecommendations(records.recommendations.length ? records.recommendations : null); }
      const restored = 'feedback' in records && Array.isArray(records.feedback) ? stampConversation(records.feedback as CardFeedback[], '') : [];
      cardFeedbackRef.current = restored;
      const activeId = 'activeId' in records ? records.activeId as string | undefined : undefined;
      guestSession.current = activeId ?? restored.findLast(f => f.kind === 'gift_preference')?.context?.scope ?? randomUUID();
      // History never blocks the chat: a failed load only hides mypage history and past-feedback weights.
      const currentId = repository?.currentId();
      const history = repository ? repository.listConversations().then(list => ({ list: list.filter(c => c.id !== currentId), logged: [] as CardFeedback[] }))
        : Promise.all([historyRepository.load(), feedbackRepository.load()]).then(([list, logged]) => ({
          list: list.filter(chat => chat.id !== activeId), logged: logged.filter(f => !list.some(c => c.id === f.conversationId)),
        }));
      history.then(({ list, logged }) => {
        if (!mounted) return;
        const remaining = list.filter(chat => !deletedPastChats.current.has(chat.id));
        setPastChats(current => [...current, ...remaining.filter(chat => !current.some(shown => shown.id === chat.id))].slice(0, 30));
        const localIds = new Set(pastFeedback.current.map(item => item.conversationId));
        pastFeedback.current = [...remaining.filter(chat => !localIds.has(chat.id)).flatMap(chat => chat.feedback), ...logged, ...pastFeedback.current];
        refreshSignal();
      }).catch(() => { if (mounted) setNotice('지난 대화를 불러오지 못했어요.'); });
      persistence.current.restore({ gifts: JSON.stringify({ saved: records.saved, recent: records.recent }), chat: JSON.stringify({ session: records.session, messages: records.messages }) });
      if (isDemo) {
        persistence.current.restoreKey('demo-chat', activeId
          ? JSON.stringify({ id: activeId, session: records.session, messages: records.messages, recommendations: records.recommendations })
          : 'null');
      }
      if ('failed' in records && Array.isArray(records.failed) && records.failed.length) setNotice('기기에 저장한 기록 일부를 불러오지 못했어요.');
      setReady(true);
    }).catch(() => { if (mounted) setLoadError('계정 기록을 불러오지 못했어요. 연결을 확인하고 다시 시도해주세요.'); });
    return () => { mounted = false; repository?.close(); if (cloud.current === repository) cloud.current = null; };
  }, [isStudy, isDemo, owner, loadAttempt]);
  useEffect(() => {
    if (!ready || isStudy) return;
    let mounted = true;
    const revision = ++saveRevision.current;
    const gifts = JSON.stringify({ saved, recent });
    const chat = JSON.stringify({ session, messages, recommendations: chatRecommendations });
    const tasks: Promise<void>[] = [];
    const giftWrite = persistence.current.write('gifts', gifts, () => cloud.current ? cloud.current.saveGifts({ saved, recent }) : giftRepository.save({ saved, recent }));
    if (giftWrite) tasks.push(giftWrite);
    if (cloud.current) {
      const chatWrite = persistence.current.write('chat', chat, () => cloud.current!.saveChat(session, messages, chatRecommendations));
      if (chatWrite) tasks.push(chatWrite);
    }
    if (isDemo) {
      const id = resumedGuestId.current ?? guestSession.current;
      const snapshot = messages.length && !viewingDemoExample.current ? { id, session, messages, recommendations: chatRecommendations } : null;
      const chatWrite = persistence.current.write('demo-chat', JSON.stringify(snapshot), () => historyRepository.saveActive(snapshot && {
        ...snapshot, at: new Date().toISOString(), title: chatTitle(messages), recipients: session.state.recipients,
        feedback: stampConversation(cardFeedbackRef.current, id),
      }));
      if (chatWrite) tasks.push(chatWrite);
    } else if (!cloud.current && resumedGuestId.current) {
      const id = resumedGuestId.current;
      const chatWrite = persistence.current.write('chat', chat, () => historyRepository.archive({ id, at: new Date().toISOString(), title: chatTitle(messages), recipients: session.state.recipients, session, messages, recommendations: chatRecommendations, feedback: stampConversation(cardFeedbackRef.current, id) }));
      if (chatWrite) tasks.push(chatWrite);
    }
    if (tasks.length) Promise.all(tasks).then(() => {
      if (mounted && revision === saveRevision.current) { setSyncFailed(false); setNotice(''); }
    }).catch(() => {
      if (mounted && revision === saveRevision.current) { setSyncFailed(true); setNotice(user ? '계정에 기록을 저장하지 못했어요. 다시 시도해주세요.' : '기기에 기록을 저장하지 못했어요.'); }
    });
    return () => { mounted = false; };
  }, [saved, recent, session, messages, chatRecommendations, ready, saveAttempt, user, isStudy, isDemo]);
  useEffect(() => {
    if (isStudy) return;
    // Calendar events are device-local only (not part of the account sync above),
    // so they load and save independently of login state.
    let mounted = true;
    calendarRepository.load().then(list => {
      if (mounted) { setEvents(list); setEventsReady(true); setCalendarLoadError(''); }
    }).catch(() => {
      if (mounted) setCalendarLoadError('기기 일정을 불러오지 못했어요. 다시 시도해주세요.');
    });
    return () => { mounted = false; };
  }, [calendarLoadAttempt, isStudy]);
  useEffect(() => {
    if (!eventsReady) return;
    calendarRepository.save(events).catch(() => {
      setNotice('기기에 일정을 저장하지 못했어요.');
    });
  }, [events, eventsReady]);

  return {
    screen,
    setScreen,
    chatTabsHidden,
    setChatTabsHidden,
    detail,
    recordGiftView,
    saved,
    setSaved,
    recent,
    removeRecentGifts: (ids: string[]) => setRecent(previous => previous.filter(gift => !ids.includes(gift.id))),
    events,
    setEvents,
    eventsReady,
    calendarLoadError,
    retryCalendarLoad: () => setCalendarLoadAttempt(value => value + 1),
    ready,
    notice,
    conditionMigrationNotice,
    dismissMigrationNotice: () => setConditionMigrationNotice(''),
    setNotice,
    syncFailed,
    retrySave: () => { persistence.current.retry(); setSaveAttempt(value => value + 1); },
    recommendation,
    chatPending,
    pendingText,
    pendingNotes,
    agentMode,
    changeAgentMode,
    agentConnected: Boolean(serverChat),
    chatError,
    sendChat: (text: string, source: 'typed' | 'quick_reply' = 'typed', fresh?: ChatSession, mode?: ServerChatAgentMode, reportTurn?: (event: StudyTurn) => void, image?: string) => runChat('turn', text, undefined, true, source, fresh, mode, reportTurn, image),
    changeChatConditions: (patch: Parameters<typeof chatService.updateConditions>[1], text: string, clearIssues = true, mode?: ServerChatAgentMode, reportTurn?: (event: StudyTurn) => void) => runChat('conditions', text, patch, clearIssues, 'typed', undefined, mode, reportTurn),
    resetChat,
    feedbackEnabled,
    feedbackToggleDisabled: chatPending || feedbackSaving,
    changeFeedbackEnabled,
    pastChats: isDemo ? [...pastChats, ...demoChatHistory] : pastChats,
    rankingSignal,
    resumePastChat,
    restoredRecommendations,
    deletePastChat: async (id: string) => {
      const repository = cloud.current;
      if (repository) await repository.deleteConversation(id);
      else if (isDemo) await historyRepository.remove(id);
      else return;
      if (cloud.current !== repository) return;
      deletedPastChats.current.add(id);
      setPastChats(current => current.filter(chat => chat.id !== id));
      pastFeedback.current = pastFeedback.current.filter(item => item.conversationId !== id);
      refreshSignal();
    },
    loadError,
    retryLoad: () => setLoadAttempt(value => value + 1),
    memory,
    chatService,
    rankingByRecipient,
    catalogProducts: catalog.products,
    rankingProducts: rankingCatalog,
    popularGifts: rankingByRecipient['전체'].slice(0, 10),
    catalogError: catalog.error,
    retryCatalog: () => setCatalogAttempt(value => value + 1),
    heroFailed,
    setHeroFailed,
    recipient,
    setRecipient,
    occasion,
    setOccasion,
    priceLimit,
    setPriceLimit,
    search,
    setSearch,
    filter,
    setFilter,
    showFilter,
    setShowFilter,
    sort,
    setSort,
    session,
    setSession,
    messages,
    setMessages,
    input,
    setInput,
    comparisonId,
    setComparisonId,
    allSaved,
    setAllSaved,
    allRecent,
    setAllRecent,
  };
}
const PassContext = createContext<ReturnType<typeof usePassState> | null>(null);
function reportWebStartup(stage: 'app' | 'session' | 'ready' | 'failed') {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pass-startup-progress', { detail: stage }));
  }
}

export function PassProvider({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth();
  useEffect(() => {
    reportWebStartup(!ready ? 'app' : localDemo && !user ? 'failed' : 'session');
  }, [ready, user]);
  if (!ready) return <View style={s.loading}><ActivityIndicator color={c.primary} /></View>;
  if (localDemo && !user) return (
    <View style={s.loading}>
      <Text accessibilityRole="alert" style={s.note}>시연 계정을 열지 못했어요.</Text>
      <Button label="다시 시도" onPress={() => window.location.reload()} />
    </View>
  );
  return <AccountPassProvider key={user?.id ?? 'guest'}>{children}</AccountPassProvider>;
}
export function StudyChat({ mode, study }: { mode: ServerChatAgentMode; study: StudyChatProps }) {
  const state = usePassState(study.authorization);
  return <PassContext.Provider value={state}><AppContent activeScreen="chat" surveyMode={mode} study={study} /></PassContext.Provider>;
}
function AccountPassProvider({ children }: { children: React.ReactNode }) {
  const value = usePassState();
  const productImages = useMemo(() => new Map([...value.rankingProducts, ...value.catalogProducts]
    .filter(product => Boolean(product.image))
    .map(product => [product.id, product.image!])), [value.rankingProducts, value.catalogProducts]);
  const { service, user } = useAuth();
  const [loaded, error] = useFonts({
    NotoSansKR_400Regular,
    NotoSansKR_500Medium,
    NotoSansKR_700Bold,
  });
  const startupFinished = (loaded || Boolean(error)) && value.ready;
  useEffect(() => {
    if (value.loadError) reportWebStartup('failed');
    else if (startupFinished) reportWebStartup('ready');
  }, [startupFinished, value.loadError]);
  if (!loaded && !error)
    return (
      <View style={s.loading}>
        <ActivityIndicator color={c.primary} />
      </View>
    );
  if (value.loadError) return <View style={s.loading}><Text accessibilityRole="alert" style={s.note}>{value.loadError}</Text><Pressable accessibilityRole="button" onPress={value.retryLoad}><Text style={s.note}>기록 다시 불러오기</Text></Pressable>{!user?.isDemo && <Pressable accessibilityRole="button" onPress={() => { void service.signOut().catch(() => value.retryLoad()); }}><Text style={s.note}>로그아웃</Text></Pressable>}</View>;
  return (
    <SafeAreaProvider>
      <PassContext.Provider value={value}><ProductImagesContext.Provider value={productImages}>{children}</ProductImagesContext.Provider></PassContext.Provider>
    </SafeAreaProvider>
  );
}
const s = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1, backgroundColor: c.background },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  bottom: { paddingBottom: 24 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  studyBar: { borderBottomWidth: 1, borderBottomColor: c.border },
  header: {
    height: 56,
    paddingLeft: 16,
    paddingRight: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: { fontFamily: f.bold, fontSize: 22, lineHeight: 31, color: c.text },
  pageHeading: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 14, gap: 2 },
  pageTitle: { fontFamily: f.bold, fontSize: 27, lineHeight: 37, color: c.text },
  actionText: { color: c.primary, fontFamily: f.bold, fontSize: 13 },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  note: {
    marginHorizontal: 16,
    marginBottom: 8,
    fontFamily: f.regular,
    fontSize: 13,
    lineHeight: 19,
    color: c.muted,
  },
  small: {
    fontFamily: f.regular,
    fontSize: 12,
    lineHeight: 18,
    color: c.muted,
  },
  subtitle: {
    fontFamily: f.regular,
    fontSize: 14,
    lineHeight: 22,
    color: c.muted,
  },
  bold: { fontFamily: f.bold, color: c.text },
  sectionTitle: {
    fontFamily: f.bold,
    fontSize: 17,
    lineHeight: 24,
    color: c.text,
  },
  empty: {
    paddingHorizontal: 20,
    paddingVertical: 20,
    fontFamily: f.regular,
    fontSize: 14,
    lineHeight: 22,
    color: c.muted,
  },
  button: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: c.primary,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontFamily: f.bold, fontSize: 14, color: c.white },
  disabled: { backgroundColor: c.segment },
  horizontal: { paddingHorizontal: 20, gap: 12 },
  sourceLink: { color: c.primary, fontFamily: f.medium, fontSize: 14, paddingVertical: 8 },
  catalogBanner: { backgroundColor: c.tint, paddingVertical: 8, paddingHorizontal: 16 },
  catalogBannerText: { color: c.primary, fontFamily: f.medium, fontSize: 13, textAlign: 'center' },
  brandHeader: {
    ...(Platform.OS === 'web' ? { userSelect: 'none' } : {}),
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 16,
    backgroundColor: c.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.primary,
    borderRadius: 12,
  },
  logo: { fontFamily: f.bold, fontSize: 20, letterSpacing: 2, color: c.text },
  profile: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.segment,
  },
  greeting: {
    marginHorizontal: 12,
    marginTop: 8,
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingVertical: 24,
    backgroundColor: c.white,
  },
  headline: {
    fontFamily: f.bold,
    fontSize: 24,
    lineHeight: 32,
    color: c.text,
    marginTop: 4,
    marginBottom: 20,
  },
  homeSection: {
    marginHorizontal: 12,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: c.white,
    paddingTop: 20,
    paddingBottom: 20,
    marginTop: 8,
  },
  eventBanner: {
    marginHorizontal: 20,
    marginTop: 4,
    marginBottom: 8,
    padding: 14,
    borderRadius: 16,
    backgroundColor: c.tint,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  eventBannerEmoji: { fontSize: 20 },
  eventBannerText: { fontFamily: f.medium, fontSize: 14, color: c.text },
  categoryGroup: { fontFamily: f.medium, fontSize: 14, color: c.muted, paddingHorizontal: 20, marginTop: 8, marginBottom: 8 },
  categoryGrid: {
    paddingHorizontal: 20,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  category: {
    width: '22%',
    flexGrow: 1,
    flexBasis: '20%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    backgroundColor: c.segment,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 12,
  },
  categoryIcon: { height: 30, justifyContent: 'center' },
  categoryLabel: { fontFamily: f.medium, fontSize: 12, color: c.text },
  accountSection: {
    backgroundColor: c.white,
    borderRadius: 20,
    marginHorizontal: 16,
    marginTop: 14,
    paddingVertical: 14,
  },
  segment: {
    marginHorizontal: 16,
    marginBottom: 10,
    minHeight: 48,
    backgroundColor: c.segment,
    borderRadius: 12,
    padding: 3,
    flexDirection: 'row',
  },
  segmentItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
  },
  segmentSelected: { backgroundColor: c.tint, borderWidth: 1, borderColor: c.primary },
  segmentText: { fontFamily: f.medium, fontSize: 14, color: c.muted },
  sectionHeader: {
    marginHorizontal: 16,
    marginTop: 9,
    marginBottom: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sort: { minHeight: 44, flexDirection: 'row', gap: 4, alignItems: 'center' },
  sortBackdrop: { flex: 1 },
  sortMenu: {
    position: 'absolute', borderRadius: 14, borderWidth: 1, borderColor: c.border,
    backgroundColor: 'rgba(255,255,255,0.92)', overflow: 'hidden',
    ...(Platform.OS === 'web' ? { boxShadow: '0 8px 24px rgba(25,31,40,0.16)', backdropFilter: 'blur(12px)' } : { elevation: 8 }),
  },
  sortMenuContent: { paddingVertical: 6 },
  sortOption: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 10, paddingRight: 18 },
  sortOptionPressed: { backgroundColor: c.tint },
  sortCheck: { width: 20, alignItems: 'center' },
  sortOptionText: { flexShrink: 1, fontFamily: f.regular, fontSize: 15, color: c.text },
  rankingToolbar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 10 },
  searchField: { minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 48, borderWidth: 1, borderColor: c.border, borderRadius: 12, backgroundColor: c.white },
  searchText: { minWidth: 0, minHeight: 44, color: c.text, fontFamily: f.regular, fontSize: 14 },
  filterButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderWidth: 1, borderColor: c.border, borderRadius: 12, backgroundColor: c.white },
  filterReset: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderColor: c.border, borderRadius: 12 },
  filterActive: { backgroundColor: c.tint, borderColor: c.primary },
  appliedFilters: { flexWrap: 'wrap', flexDirection: 'row', gap: 6, marginHorizontal: 16, marginBottom: 10 },
  emptyCard: { backgroundColor: c.white, borderRadius: 16, alignItems: 'center', padding: 14, marginHorizontal: 16 },
  navigationFrame: { overflow: 'hidden', flexShrink: 0 },
  navigation: {
    flexShrink: 0,
    flexDirection: 'row',
    backgroundColor: c.white,
    borderTopWidth: 1,
    borderColor: c.border,
  },
  navItem: {
    flex: 1,
    minHeight: navItemHeight,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  navText: { fontFamily: f.medium, fontSize: 12, color: c.muted },
  active: { color: c.primary },
  navIndicator: {
    position: 'absolute',
    bottom: 0,
    width: 32,
    height: 2,
    backgroundColor: c.primary,
    borderRadius: 2,
  },
  chat: { paddingVertical: 16, gap: 16 },
  moreWrap: { paddingHorizontal: 16, paddingVertical: 8 },
  chatGuide: { marginHorizontal: 16, padding: 16, gap: 6, borderRadius: 16, backgroundColor: c.tint },
  chatGuideTitle: { fontFamily: f.bold, fontSize: 15, color: c.primary },
  chatGuideText: { fontFamily: f.regular, fontSize: 14, lineHeight: 22, color: c.text },
  softButton: { minHeight: 48, backgroundColor: c.tint },
  softButtonText: { color: c.primary, fontSize: 15 },
  assistant: {
    marginHorizontal: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    borderTopLeftRadius: 4,
    backgroundColor: c.white,
    color: c.text,
    fontFamily: f.regular,
    fontSize: 14,
    lineHeight: 23,
  },
  user: {
    alignSelf: 'flex-end',
    maxWidth: '80%',
    marginHorizontal: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    borderTopRightRadius: 4,
    backgroundColor: c.primary,
    color: c.white,
    fontFamily: f.regular,
    fontSize: 14,
    lineHeight: 23,
  },
  inputArea: {
    backgroundColor: c.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    marginTop: 8,
    paddingTop: 12,
    paddingBottom: 12,
  },
  chipBar: { flexDirection: 'row', alignItems: 'center' },
  chips: {
    paddingHorizontal: 16,
    gap: 8,
    ...(Platform.OS === 'web' ? { userSelect: 'none' } : {}),
  },
  composer: {
    pointerEvents: 'box-none',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
  },
  input: {
    backgroundColor: c.white,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: c.text,
    fontFamily: f.regular,
    fontSize: 14,
    ...(Platform.OS === 'web' ? { outlineStyle: 'solid' as const, outlineWidth: 0, outlineColor: 'transparent' } : {}),
    maxHeight: 120,
    minHeight: 44,
  },
  inputDisabled: { color: c.muted },
  send: {
    width: 44,
    height: 44,
    borderRadius: 24,
    backgroundColor: c.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  reset: { padding: 8, minHeight: 44, justifyContent: 'center' },
  conditionStrip: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    backgroundColor: c.tint,
  },
  attach: { width: 40, height: 44, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: c.segment, flexShrink: 0 },
  inputShell: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', backgroundColor: c.white, borderWidth: 1, borderColor: c.border, borderRadius: 26, overflow: 'hidden' },
  inputShellFocused: { borderColor: c.primary },
  attachmentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingTop: 8 },
  attachmentChip: { borderWidth: 1, borderColor: c.border, backgroundColor: c.white, borderRadius: 12, padding: 10 },
  noMatches: { marginHorizontal: 16, padding: 16, backgroundColor: c.white, borderRadius: 16, gap: 12 },
  chatCards: { paddingHorizontal: 16, gap: 12, alignItems: 'stretch' },
  chatCard: { width: 248, backgroundColor: c.white, borderRadius: 16, overflow: 'hidden' },
  chatCardHero: { height: 92, backgroundColor: c.image, alignItems: 'center', justifyContent: 'center' },
  rankBadge: { position: 'absolute', top: 8, left: 8, backgroundColor: c.primary, color: c.white, fontFamily: f.bold, fontSize: 12, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  chatCardSave: { position: 'absolute', top: 2, right: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chatCardBody: { padding: 14, gap: 8 },
  cardReason: { fontSize: 12, color: c.muted },
  chatCardPrice: { fontFamily: f.bold, fontSize: 20, color: c.text },
  hero: { height: 256, backgroundColor: c.image },
  heroImage: { width: '100%', height: 256 },
  heroPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  heroTop: {
    position: 'absolute',
    top: 16,
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  circle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFFE0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTag: {
    position: 'absolute',
    bottom: 12,
    left: 16,
    backgroundColor: '#FFFFFFEE',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  detailBody: { padding: 20, gap: 12 },
  detailPrice: {
    fontFamily: f.bold,
    fontSize: 24,
    color: c.primary,
    marginVertical: 4,
  },
  divider: { height: 1, backgroundColor: c.border, marginVertical: 8 },
  infoRow: { flexDirection: 'row', gap: 16 },
  infoLabel: { width: 64 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 16,
    borderRadius: 12,
    backgroundColor: c.segment,
  },
  detailActions: {
    backgroundColor: c.white,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderColor: c.border,
    flexDirection: 'row',
    gap: 12,
  },
  myBackBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingTop: 12, paddingBottom: 4 },
  myEmpty: { paddingHorizontal: 16, gap: 12 },
  myProfile: { marginHorizontal: 16, minHeight: 72, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.white, borderRadius: 16 },
  myShortcuts: { marginHorizontal: 16, marginTop: 10, flexDirection: 'row', gap: 8 },
  myShortcut: { flex: 1, minHeight: 88, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: c.white, borderRadius: 16 },
  myGroup: { marginHorizontal: 20, marginTop: 22, marginBottom: 8, fontFamily: f.medium, fontSize: 14, color: c.muted },
  menuRow: { marginHorizontal: 16, marginBottom: 8, minHeight: 56, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.white, borderRadius: 14, borderWidth: 1, borderColor: c.border },
  menuRowPressed: { backgroundColor: c.tint },
  menuLabel: { fontFamily: f.medium, fontSize: 16, color: c.text },
  help: {
    paddingHorizontal: 20,
    fontFamily: f.regular,
    fontSize: 13,
    lineHeight: 22,
    color: c.muted,
  },
  comparison: {
    margin: 16,
    padding: 16,
    borderRadius: 16,
    backgroundColor: c.white,
    gap: 12,
  },
  comparisonItem: { borderTopWidth: 1, borderColor: c.border },
  comparisonToggle: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  comparisonBody: { gap: 12, paddingBottom: 12 },
  overlay: {
    flex: 1,
    backgroundColor: '#00000055',
  },
  sheet: {
    backgroundColor: c.white,
    padding: 24,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    gap: 16,
  },
  filterChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterGroup: { gap: 8 },
});
