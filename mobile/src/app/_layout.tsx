import { Stack } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';
import { PassProvider } from '../../App';
import { PrototypeProvider } from '../PrototypeFlows';
import { AuthProvider } from '../auth/AuthProvider';
import { TextSizeProvider } from '../Typography';
import { colors } from '../theme';
// Phone-first: on the web the app stays a phone-width column centred in the window.
export default function RootLayout() {
  return (
    <View style={styles.shell}>
      <View style={styles.app}>
        <TextSizeProvider><AuthProvider><PrototypeProvider><PassProvider>
          <Stack screenOptions={{ headerShown: false, animation: 'none' }} />
        </PassProvider></PrototypeProvider></AuthProvider></TextSizeProvider>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.segment, alignItems: 'center' },
  app: { flex: 1, width: '100%', backgroundColor: colors.background, ...(Platform.OS === 'web' ? { maxWidth: 480 } : {}) },
});
