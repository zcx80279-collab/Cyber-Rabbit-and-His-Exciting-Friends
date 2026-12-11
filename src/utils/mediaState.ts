import type {MediaDashboardState} from './idbStorage';
import {saveImage} from './imageStorage';
export function sanitizeSlides(value: unknown): string[] {return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && !!v.trim()) : [];}
export function sanitizeTracks(value: unknown): Array<{id: string; title: string; artist: string; duration: number; url?: string}> {
  return Array.isArray(value) ? value.filter(v => v && typeof v === 'object' && typeof v.id === 'string').map(v => ({...v, title: typeof v.title === 'string' ? v.title : '이름 없는 오디오', artist: typeof v.artist === 'string' ? v.artist : '', duration: Number.isFinite(v.duration) && v.duration >= 0 ? v.duration : 0, url: typeof v.url === 'string' ? v.url : undefined})) : [];
}
export function sanitizeDashboard(value: unknown): MediaDashboardState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const source = value as MediaDashboardState;
  return {...source, mediaItems: Array.isArray(source.mediaItems) ? source.mediaItems.filter(v => v && typeof v.id === 'string' && typeof v.url === 'string') : [], activeMediaId: typeof source.activeMediaId === 'string' ? source.activeMediaId : undefined};
}
/** Store the audio once; save only a small reference in app state and local cache. */
export async function storeAudioFile(file: File): Promise<string> {
  const key = `audio_${crypto.randomUUID()}`;
  await saveImage(key, file);
  return `idb://${key}`;
}
