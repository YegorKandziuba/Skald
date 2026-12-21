export * from './models.ts';
export * from './ws.ts';
export * from './audio.ts';
export * from './board.ts';
export * from './padStatus.ts';
export * from './view.ts';
export * from './guide.ts';
export * from './project.ts';
export * from './i18n.ts';
export * from './foundry.ts';
export * from './addons.ts';

/** Audio file extensions the scanner picks up from the source folders. */
export const AUDIO_EXTENSIONS = ['.flac', '.mp3', '.wav', '.ogg', '.opus', '.m4a', '.aac', '.aiff', '.aif', '.wma', '.webm'] as const;
export { EN_MESSAGES } from './lang/en-messages.ts';
