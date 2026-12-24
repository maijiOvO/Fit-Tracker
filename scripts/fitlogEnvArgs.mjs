/**
 * 运维脚本共用的环境解析。
 *
 * 默认值刻意选 dev：这些脚本在开发机上跑，误连生产端点的代价远大于
 * 误连开发端点。要碰真实用户数据必须显式写 --prod。
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

// 与 services/fitlogRemote.ts 的 RAW_API_URL 默认值保持一致：
// 家庭 NAS，经 Tailscale Serve 暴露，必须用主机名（打 IP 会 404）。
export const DEFAULT_API_BASE_URL = 'https://hometj.taild995c6.ts.net';

/** 读一个 VITE_ 变量，和开发服务器同一套解析（引号、空格、行尾注释、空值都一致；进程环境变量优先）；没有就是空串 */
const env = loadEnv('development', resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'VITE_');
export const readEnv = name => (env[name] ?? '').trim();

export function resolveTarget(argv = process.argv) {
  const read = (name) => stripQuotes(raw.match(new RegExp(`^${name}\s*=\s*(.+)$`, 'm'))?.[1] || '');

  const wantsProd = argv.includes('--prod') || argv.includes('-p');
  const target = wantsProd ? 'prod' : 'dev';

  const base = (readEnv('VITE_API_URL') || DEFAULT_API_BASE_URL).replace(/\/$/, '');
  const statePath = target === 'prod' ? '/api/fitlog/state' : '/api/fitlog/state-dev';

  // 环境各用各的 key：dev key 打不动生产端点，服务端会 403
  const key = target === 'prod'
    ? readEnv('VITE_API_KEY')
    : (readEnv('VITE_API_KEY_DEV') || readEnv('VITE_API_KEY'));

  if (!key) {
    console.error(`❌ .env.local 中缺少 ${target === 'prod' ? 'VITE_API_KEY' : 'VITE_API_KEY_DEV / VITE_API_KEY'}`);
    process.exit(1);
  }

  return { env: target, base, statePath, key, url: `${base}${statePath}` };
}

export function printTarget({ env, base, statePath, key }) {
  console.log(`🔗 目标服务器: ${base}`);
  console.log(`🔑 API Key 长度: ${key.length} 字符`);
  console.log(
    env === 'prod'
      ? '🔴 环境: prod (state) —— 真实用户数据'
      : '🧪 环境: dev (state-dev) —— 默认；加 --prod 才会读生产数据',
  );
  console.log(`📡 请求: GET ${base}${statePath}`);
}

/** 取这个端点上的快照（只读） */
export const fetchTarget = target =>
  fetch(target.url, {
    headers: { Authorization: `Bearer ${target.key}`, 'X-Fitlog-Env': target.env },
    signal: AbortSignal.timeout(15000),
  });
