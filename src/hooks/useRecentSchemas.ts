import { useEffect, useState } from 'react';
import { isTauriEnvironment } from '@/services/file/nativeFileService';
import { HOST_RECENT_PREFIX } from '@/services/file/siteHost';
import { isIfcxPath } from '@/services/file/ownFormat';
import { ifcxSchemaOf } from '@/services/ifcx/schemaOf';

/**
 * De schemaversie van elk recent IFCX-bestand (#222), gelezen zodra de lijst in beeld is.
 * Een bestand dat weg is of geen versie noemt, ontbreekt gewoon.
 */
export function useRecentSchemas(paths: string[] | undefined, visible: boolean): Record<string, string> {
  const [versions, setVersions] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!visible || !isTauriEnvironment()) return;
    let stopped = false;
    void (async () => {
      const { readTextFile } = await import('@tauri-apps/plugin-fs');
      const found: Record<string, string> = {};
      // Los van elkaar: een onbereikbare netwerkmap houdt de andere niet op.
      await Promise.all((paths ?? []).filter((path) => isIfcxPath(path) && !path.startsWith(HOST_RECENT_PREFIX)).map(async (path) => {
        try {
          const version = ifcxSchemaOf(await readTextFile(path));
          if (!version || stopped) return;
          found[path] = version;
          setVersions({ ...found });
        } catch { /* niet te lezen: geen versie tonen */ }
      }));
      if (!stopped) setVersions({ ...found });
    })();
    return () => { stopped = true; };
  }, [paths, visible]);
  return versions;
}
