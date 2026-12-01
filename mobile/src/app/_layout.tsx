import { Stack } from 'expo-router';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { colors, WIDE } from '../theme';
import { PassProvider } from '../../App';
import { PrototypeProvider } from '../PrototypeFlows';
import { AuthProvider } from '../auth/AuthProvider';
import { TextSizeProvider } from '../Typography';
export default function RootLayout() {
  // Phones keep a single column; wide web windows get up to 1200px with a side menu (App.tsx).
  const wide = useWindowDimensions().width >= WIDE;
  return (
    <View style={styles.shell}>
      <View style={[styles.app, wide && styles.wideApp]}>
        <TextSizeProvider><AuthProvider><PrototypeProvider><PassProvider>
          <Stack screenOptions={{ headerShown: false, animation: 'none' }} />
        </PassProvider></PrototypeProvider></AuthProvider></TextSizeProvider>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.background, alignItems: 'center' },
  app: { flex: 1, width: '100%', backgroundColor: colors.background, ...(Platform.OS === 'web' ? { maxWidth: 480 } : {}) },
  wideApp: { maxWidth: 1200 },
});
