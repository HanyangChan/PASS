import React, { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Paperclip, Camera, Image as ImageIcon, X } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { colors as c, fonts as f } from './theme';
import { sheetStyles } from './sheetStyles';
import { isChatImage } from '../../lib/chat-image.mjs';

export type PhotoAttachment = { name: string; dataUrl: string };

async function webJpeg(asset: ImagePicker.ImagePickerAsset) {
  try {
    const image = new Image();
    image.src = asset.uri;
    await image.decode();
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('사진을 읽지 못했어요. JPG나 PNG 사진으로 다시 시도해 주세요.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } finally {
    if (asset.uri.startsWith('blob:')) URL.revokeObjectURL(asset.uri);
  }
}

export function AttachmentPicker({ onSelect, disabled, onLogin }: { onSelect: (photo: PhotoAttachment) => void; disabled: boolean; onLogin?: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pick = async (camera: boolean) => {
    setBusy(true);
    setError('');
    try {
      if (camera && Platform.OS !== 'web') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) { setError('기기 설정에서 카메라 접근을 허용해 주세요.'); return; }
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], base64: Platform.OS !== 'web', quality: 0.5 };
      const result = await (camera ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options));
      const asset = result.assets?.[0];
      if (asset) {
        const dataUrl = Platform.OS === 'web' ? await webJpeg(asset) : `data:image/jpeg;base64,${asset.base64 ?? ''}`;
        if (!isChatImage(dataUrl)) { setError('사진 크기나 형식을 확인해 주세요. 더 작은 JPG나 PNG 사진으로 다시 시도할 수 있어요.'); return; }
        onSelect({ name: asset.fileName ?? '사진.jpg', dataUrl });
        setOpen(false);
      }
    } catch { setError('사진을 읽지 못했어요. JPG나 PNG 사진으로 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  };
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="첨부하기" disabled={disabled} onPress={() => { setError(''); setOpen(true); }} style={[s.trigger, disabled && s.busy]}><Paperclip size={22} color={c.text}/></Pressable>
    <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
      <View style={[s.overlay, sheetStyles.overlay]}>
        <SafeAreaView edges={['bottom', 'left', 'right']} style={[s.sheet, sheetStyles.sheet]}>
          <View style={s.header}>
            <Text style={s.title}>무엇을 첨부할까요?</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="첨부창 닫기" onPress={() => setOpen(false)} style={s.close}>
              <X size={20} color={c.text} />
            </Pressable>
          </View>
          <ScrollView style={sheetStyles.scroll} contentContainerStyle={s.options}>
            {onLogin ? <>
              <Text style={s.note}>사진으로 선물을 추천받으려면 로그인해 주세요.</Text>
              <Pressable accessibilityRole="button" onPress={() => { setOpen(false); onLogin(); }} style={s.option}><Text style={s.label}>로그인하기</Text></Pressable>
            </> : <>
            {[
              { label: '사진 찍기', Icon: Camera, camera: true },
              { label: '앨범에서 고르기', Icon: ImageIcon, camera: false },
            ].map(({ label, Icon, camera }) => (
              <Pressable key={label} accessibilityRole="button" disabled={busy} onPress={() => void pick(camera)} style={[s.option, busy && s.busy]}>
                <Icon size={22} color={c.primary} />
                <Text style={s.label}>{label}</Text>
              </Pressable>
            ))}
            <Text style={s.note}>메시지를 보내면 AI가 사진을 분석해 비슷한 선물을 찾습니다. 사진은 한 장씩 보낼 수 있어요.</Text>
            {!!error && <Text accessibilityRole="alert" style={s.note}>{error}</Text>}
            </>}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  </>;
}
const s = StyleSheet.create({
  trigger: { width: 40, height: 44, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: c.segment, flexShrink: 0 },
  overlay: { flex: 1, backgroundColor: '#00000066' },
  sheet: {
    backgroundColor: c.white,
    padding: 20,
    gap: 16,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  title: { flexShrink: 1, fontFamily: f.bold, fontSize: 18, color: c.text },
  options: { gap: 16 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  busy: { opacity: 0.5 },
  label: { fontFamily: f.medium, fontSize: 15, color: c.text },
  note: { fontFamily: f.regular, fontSize: 12, color: c.muted, lineHeight: 20 },
});
