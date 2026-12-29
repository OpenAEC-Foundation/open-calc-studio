function isTauriEnvironment(): boolean {
  return '__TAURI_INTERNALS__' in window;
}

export async function getAppVersion(): Promise<string> {
  if (!isTauriEnvironment()) return __APP_VERSION__;
  try {
    const { getVersion } = await import('@tauri-apps/api/app');
    return await getVersion();
  } catch {
    return __APP_VERSION__;
  }
}
