import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FeedbackProvider } from '@/components/ui';
export default function Layout() { return <SafeAreaProvider><FeedbackProvider><Stack screenOptions={{ headerShown: false }} /></FeedbackProvider></SafeAreaProvider>; }
