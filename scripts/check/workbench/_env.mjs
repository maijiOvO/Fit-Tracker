/** workbench 这套测的模块：打成一个包 W（logic 里测档位、手势、动作库的几个主题也用它）。要测还没列在这里的导出，在 entry 里加一行 */
import { bundle } from '../harness.mjs';

export const W = await bundle([
  "export * from './src/utils/workbench.ts';",
  "export * from './src/utils/load.ts';",
  "export * as L from './src/utils/loadable.ts';",
  "export * as S from './src/utils/scrubFeel.ts';",
  "export * as A from './src/utils/exerciseAttrs.ts';",
  "export * as X from './src/constants/exercises.ts';",
  "export * as SW from './src/utils/setWrite.ts';",
  "export * as V from './src/utils/setValues.ts';",
  "export * as P from './src/utils/plates.ts';",
  "export * as RT from './src/utils/reorderTrail.ts';",
]);
