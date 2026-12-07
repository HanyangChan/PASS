import { useLocalSearchParams } from 'expo-router';
import { AppContent } from '../../App';
export default function Screen() {
  const { panel } = useLocalSearchParams<{ panel?: string }>();
  return <AppContent activeScreen="mypage" initialMyPanel={panel === 'recent' ? 'recent' : null} />;
}
