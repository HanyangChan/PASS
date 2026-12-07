import { Platform, StyleSheet } from 'react-native';
import { mobileWebMaxWidth } from './theme';

export const sheetStyles = StyleSheet.create({
  overlay: { justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    ...(Platform.OS === 'web' ? { maxWidth: mobileWebMaxWidth } : {}),
    maxHeight: '90%',
  },
  scroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
});
