import { assistantPaySettingsQueryKey, getAssistantPaySettings } from '../lib/api';
import type { AssistantPaySettings } from '../lib/assistantPay';
import { useCachedQuery } from './useCachedQuery';

export const useAssistantPaySettings = (enabled = true) => useCachedQuery<AssistantPaySettings>({
  key: assistantPaySettingsQueryKey(),
  loader: getAssistantPaySettings,
  enabled,
  staleMs: 60000,
});
