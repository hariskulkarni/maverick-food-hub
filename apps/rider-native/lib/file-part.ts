import { File } from 'expo-file-system';

/**
 * A local file as a FormData part. Expo's fetch rejects React Native's
 * {uri,name,type} shape; it needs a part that can return its own bytes.
 */
export function filePart(uri: string, name: string, type: string): Blob {
  return { name, type, bytes: () => new File(uri).bytes() } as unknown as Blob;
}
