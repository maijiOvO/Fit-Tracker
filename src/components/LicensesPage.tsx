/** 首选项「开源许可」：用到的开源库、字体和它们的许可原文。清单构建时生成（scripts/licenses.ts），点进来才加载 */
import React, { useEffect, useState } from 'react';
import type { LicenseEntry } from '../../scripts/licenses';
import { Group } from './prefsRows';

export const LicensesPage: React.FC<{ isCn: boolean }> = ({ isCn }) => {
  const [list, setList] = useState<LicenseEntry[] | 'failed' | null>(null);
  useEffect(() => {
    let alive = true;
    import('virtual:licenses').then(
      m => { if (alive) setList(m.default); },
      () => { if (alive) setList('failed'); },
    );
    return () => { alive = false; };
  }, []);
  if (list === null) return null;
  if (list === 'failed') return <p className="text-small text-secondary">{isCn ? '没读出来，关掉重开 App 再试' : "Couldn't load this. Restart the app and try again."}</p>;
  return (
    <Group testId="licenses">
      {list.map(e => (
        <details key={e.names[0] + e.license} className="py-1">
          <summary className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer">
            <span className="min-w-0 text-small font-medium text-primary [overflow-wrap:anywhere]">{e.names.join(' · ')}</span>
            <span className="flex-shrink-0 text-label text-tertiary">{e.license}</span>
          </summary>
          {e.text && <p className="pb-3 whitespace-pre-wrap text-label text-secondary [overflow-wrap:anywhere]">{e.text}</p>}
        </details>
      ))}
    </Group>
  );
};
