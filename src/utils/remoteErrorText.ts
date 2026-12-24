/**
 * 同步失败时给人看的话。配置类错误（key 用错端点、环境对不上、版本不兼容）各说各的，别的都当网络问题 ——
 * 一律提示「检查网络」会把排查方向引错。个人服务器经 Tailscale Funnel 暴露在公网，手机不用开 Tailscale，别把人引去查它。
 *
 * 不放进 translations.ts：那张表整个打进每一种包，发给别人的单机版不该带着这些字样；
 * 这里只有同步那段代码引用，单机版 / 演示版打包时跟着一起剔掉。
 */
import type { RemoteFailureKind } from '../../services/fitlogRemote';
import type { Language } from '../../types';

const TEXT: Partial<Record<RemoteFailureKind | 'incompatible', Record<Language, string>>> = {
  'forbidden-endpoint': {
    en: 'Rejected by the server (403): this API key is not allowed on the current endpoint. Check VITE_API_KEY / VITE_API_KEY_DEV in .env.local.',
    cn: '服务器拒绝（403）：当前 API key 无权访问该端点。检查 .env.local 里的 VITE_API_KEY / VITE_API_KEY_DEV。',
  },
  'env-mismatch': {
    en: 'Rejected by the server (409): data environment does not match the endpoint. The write was refused to protect your data.',
    cn: '服务器拒绝（409）：数据环境与端点不符，写入已被拒绝以保护数据。',
  },
  // 客户端断言拦下的：这个包的构建环境和它要访问的端点对不上，属于装错包
  'env-guard': {
    en: 'Blocked locally: this build’s data environment does not match the endpoint it tried to reach. Reinstall the build that matches the environment you want.',
    cn: '已在本机拦下：这个包的数据环境与它要访问的端点不符。改装与目标环境匹配的包。',
  },
  // 远端快照读到了，但版本号 / 环境烙印对不上：不应用，也不推送去盖它
  incompatible: {
    en: 'The server copy is from an incompatible version or another data environment. Nothing was synced, to avoid overwriting it.',
    cn: '服务器上的数据版本或数据环境与本机不符，为避免覆盖，这次没有同步。',
  },
};

/** 配置类错误的说法；网络问题返回 undefined，由调用处按自己的场合说 */
export const remoteConfigErrorText = (kind: string | undefined, lang: Language): string | undefined =>
  TEXT[kind as keyof typeof TEXT]?.[lang];
