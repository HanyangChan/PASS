import { createContext, forwardRef, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  StyleSheet,
  Switch,
  Text as NativeText,
  TextInput as NativeTextInput,
  View,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { colors as c, fonts as f } from './theme';

const preferenceKey = 'pass:large-text';
const TextSizeContext = createContext({
  large: false,
  ready: false,
  setLarge: (_large: boolean) => {},
});

export function TextSizeProvider({ children }: { children: ReactNode }) {
  const [large, setLarge] = useState(false);
  const [ready, setReady] = useState(false);
  const pendingWrite = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(preferenceKey)
      .then(value => { if (active) setLarge(value === 'on'); })
      .catch(() => {})
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);

  function changeLarge(next: boolean) {
    setLarge(next);
    pendingWrite.current = pendingWrite.current
      .then(() => AsyncStorage.setItem(preferenceKey, next ? 'on' : 'off'))
      .catch(() => {});
  }

  return (
    <TextSizeContext.Provider value={{ large, ready, setLarge: changeLarge }}>
      {children}
    </TextSizeContext.Provider>
  );
}

// For screens that draw their own 큰 글씨 row (mypage settings list).
export function useTextSize() {
  const { large, ready, setLarge } = useContext(TextSizeContext);
  return { large, ready, setLarge };
}

export function useLargeText() {
  return useContext(TextSizeContext).large;
}

function useScaledStyle(style: StyleProp<TextStyle>) {
  const large = useLargeText();
  const { fontSize = 14, lineHeight } = StyleSheet.flatten(style) ?? {};
  const scale = large ? 1.15 : 0.9;
  return [
    style,
    {
      fontSize: Math.max(11, Math.round(fontSize * scale)),
      ...(lineHeight === undefined ? {} : { lineHeight: Math.round(lineHeight * scale) }),
    },
  ];
}

export function Text({ style, ...props }: ComponentProps<typeof NativeText>) {
  return <NativeText {...props} style={useScaledStyle(style)} />;
}

export const TextInput = forwardRef<NativeTextInput, ComponentProps<typeof NativeTextInput>>(
  function TextInput({ style, ...props }, ref) {
    return <NativeTextInput {...props} ref={ref} style={useScaledStyle(style)} />;
  },
);

export function LargeTextSwitch() {
  const { large, ready, setLarge } = useContext(TextSizeContext);
  return (
    <View style={[s.control, large && s.controlActive]}>
      <Text style={s.label}>큰 글씨</Text>
      <Switch
        accessibilityLabel="큰 글씨"
        value={large}
        disabled={!ready}
        onValueChange={setLarge}
        trackColor={{ false: c.border, true: c.primary }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  control: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 10, gap: 7, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.white },
  controlActive: { backgroundColor: c.tint, borderColor: c.primary },
  label: { fontFamily: f.medium, fontSize: 13, color: c.text },
});
