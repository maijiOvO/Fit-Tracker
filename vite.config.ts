import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { licenses } from './scripts/licenses';

/**
 * 把构建时解析出的数据环境写进产物（dist/fitlog-build-env.json）。
 *
 * VITE_FITLOG_ENV 的判断在客户端会被压成常量、看不出来，
 * 所以单独落一个文件，让打包脚本能在 gradlew 之前核对：
 * 「这份 dist 到底是不是 release 构建」。
 *
 * 演示构建单独戳成 'demo'：它既不是 dev 也不是 prod，
 * 万一 demo 的 dist 留在目录里被拿去打 APK，闸门要能一眼看出不对
 * —— 混成 dev 就分不清它和普通 `npm run build` 的产物了。
 */
function emitBuildEnv(resolved: string, demo: boolean, solo: boolean): Plugin {
  return {
    name: 'fitlog-emit-build-env',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'fitlog-build-env.json',
        source: JSON.stringify(
          { env: demo ? 'demo' : solo ? 'solo' : resolved === 'prod' ? 'prod' : 'dev' },
          null,
          2,
        ),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [
        react(),
        licenses(),
        emitBuildEnv(
          env.VITE_FITLOG_ENV || '',
          env.VITE_FITLOG_DEMO === 'true',
          env.VITE_FITLOG_SOLO === 'true',
        ),
      ],
      // 不手动分包：图表靠 LazyCharts 的懒加载自己成一块，其余都是首屏要的，手机包里资源又都在本地
    };
});
