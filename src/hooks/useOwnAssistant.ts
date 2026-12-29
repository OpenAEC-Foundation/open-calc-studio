import { useEffect, useState } from 'react';
import { getSiteHost, observeSiteHost } from '@/services/file/siteHost';
import { PLATFORM_BUILD } from '@/services/buildFlags';
import { isEmbedded } from '@/lib/hostRoot';
import { useAppStore } from '@/state/appStore';

/** Whether this copy of the app may have an assistant of its own; inside another website the site has one. */
export function useOwnAssistant(): boolean {
  const [hosted, setHosted] = useState(() => !!getSiteHost());
  useEffect(() => observeSiteHost(host => setHosted(!!host)), []);
  return !PLATFORM_BUILD && !hosted && !isEmbedded() && window.origin !== 'null';
}

/** Whether the assistant shows: allowed here, and switched on under File > Extensions (#307). */
export function useAssistantOn(): boolean {
  const allowed = useOwnAssistant();
  return useAppStore((s) => s.settings.assistantEnabled === true) && allowed;
}
