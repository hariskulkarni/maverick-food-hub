import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';

/**
 * False when this Android build has no Google Maps key: opening a MapView then
 * closes the whole app. iOS uses Apple Maps, and Expo Go brings its own key.
 */
export const mapsAvailable =
  Platform.OS !== 'android' ||
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
  Constants.expoConfig?.extra?.androidMapsKey === true;
