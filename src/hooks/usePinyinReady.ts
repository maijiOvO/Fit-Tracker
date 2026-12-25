/** 拼音字典三百多 KB，用得着时才去拿（want），到了返回 true：建搜索索引的 useMemo 把它放进依赖，字典到了重建一次 */
import { useEffect, useState } from 'react';
import { loadPinyin, pinyinLoaded } from '../utils/exerciseSearch';

export function usePinyinReady(want = true): boolean {
  const [ready, setReady] = useState(pinyinLoaded);
  useEffect(() => {
    if (want && !ready) loadPinyin().then(() => setReady(pinyinLoaded()));
  }, [want, ready]);
  return ready;
}
