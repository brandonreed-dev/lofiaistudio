export { emailSyncService } from './EmailSyncService.js';
export { emailSendService } from './EmailSendService.js';
export { emailAIService, emailAIOptionsFromBody, sanitizeTextParams } from './EmailAIService.js';
export type { EmailAIOptions } from './EmailAIService.js';
export {
  ImapWatcher,
  emailWatcher,
  startAccountSync,
  restartAccountSync,
  stopAccountSync,
  startAllAccountSync,
  stopAllAccountSync,
} from './imapWatcher.js';
export type { WatcherHost, WatcherOptions, WatchableClient } from './imapWatcher.js';
export { emailOAuthService, EmailOAuthError, OAUTH_PROVIDERS } from './emailOAuth.js';
export type { OAuthProviderConfig, OAuthTokens } from './emailOAuth.js';
export type { SmartReplyOption, WritingStyle } from '@lofiaistudio/shared';
