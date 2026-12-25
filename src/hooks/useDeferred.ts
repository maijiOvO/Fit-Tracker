/** 一个等外面放行的 Promise。渲染期就建好（放进 effect 会晚一拍，先来等的人拿不到），整个生命周期只有一个 */
import { useState } from 'react';

export function useDeferred(): { wait: () => Promise<void>; release: () => void } {
  const [deferred] = useState(() => {
    let release = () => {};
    const promise = new Promise<void>(r => (release = r));
    return { wait: () => promise, release };
  });
  return deferred;
}
