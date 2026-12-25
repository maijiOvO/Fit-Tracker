/** 趋势图的档位 + 拖动窗口（动作详情、身体数据详情共用）；算窗口的纯函数在 utils/chartWindow */
import { useMemo, useState } from 'react';
import { storage } from '../../services/appStorage';
import { type BodyRange, type TimeWindow, placeWindow, presetWindow, windowBounds } from '../utils/chartWindow';

interface Options<R extends BodyRange> {
  /** 选过的档位记在本机 */
  storageKey: string;
  ranges: readonly R[];
  /** 没选过档位时看哪一档 */
  fallback: R;
  firstTs: number;
  /** 「现在」由调用方定住：每次重画都取的话，按档位算的窗口一直在挪 */
  now: number;
  /** 最窄能缩到多窄 */
  minSpan: number;
  /** 变了就从档位看起：上次拖到哪是那一次的事 */
  resetKey?: unknown;
}

export function useChartWindow<R extends BodyRange>({ storageKey, ranges, fallback, firstTs, now, minSpan, resetKey }: Options<R>) {
  const [chosen, setChosen] = useState<R | undefined>(() => ranges.find(r => r === storage.getItem(storageKey)));
  /** 在图上拖动 / 捏合出来的窗口；null＝按档位 */
  const [free, setFree] = useState<TimeWindow | null>(null);
  const [prevKey, setPrevKey] = useState(resetKey);
  if (prevKey !== resetKey) {
    setPrevKey(resetKey);
    setFree(null);
  }
  const range = chosen ?? fallback;
  const bounds = useMemo(() => windowBounds(firstTs, now, minSpan), [firstTs, now, minSpan]);
  // 拖出来的窗口每次都按现在的范围摆一遍：换了馆 / 换了一项、删了最早几条之后不会留在没有数据的地方
  const win = useMemo(() => (free ? placeWindow(free.end - free.start, free.start, 0, bounds) : presetWindow(range, bounds)), [free, range, bounds]);
  return {
    win,
    bounds,
    /** 亮着的档位；拖过之后哪档都不亮 */
    range: free ? null : range,
    choose: (r: R) => {
      setChosen(r);
      setFree(null);
      storage.setItem(storageKey, r);
    },
    // 已经在「全部」上再拖 / 再张开，窗口没变：档位照亮着
    onWindow: (w: TimeWindow) => {
      if (w.start !== win.start || w.end !== win.end) setFree(w);
    },
  };
}
