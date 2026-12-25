/**
 * 自检脚本共用的骨架：把 TypeScript 模块打成临时 ESM 载入、内存版 localStorage、跑用例。
 * 内存版 IndexedDB 在 ../memIndexedDB.mjs（对照工具 diff/pure-diff 也用），要它的自己装。
 *
 * 一条用例红了照样往下跑，最后退出码非 0。每条跑完把被换掉的全局（window、计时器、时区……）放回去，
 * 产品代码在用例里打的 console.error / warn 先收着，这条红了才一起打出来。
 */
import { build } from 'esbuild';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installMemLocalStorage } from '../memLocalStorage.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 底下的 Map；用例里用全局 localStorage */
export const mem = installMemLocalStorage();

/**
 * 打包并载入。entry 是一行行 export 语句，路径从仓库根算；env 是 import.meta.env 的样子，
 * 给对象就烙死，给字符串就当表达式（要在用例里临时改构建开关时用）。每调一次是独立的一份，模块级单例不共用。
 */
export async function bundle(entry, { env = {}, plugins = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-check-'));
  try {
    const outfile = join(dir, 'bundle.mjs');
    await build({
      stdin: { contents: entry.join('\n'), resolveDir: ROOT, loader: 'ts' },
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile,
      logLevel: 'silent',
      plugins,
      define: { 'import.meta.env': typeof env === 'string' ? env : JSON.stringify(env) },
    });
    return await import(pathToFileURL(outfile).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

let before = () => {};
/** 每条用例之前清什么由各套自己定（清存储、重置库、清撤销日志）；只能是同步的 */
export const beforeEachCase = fn => void (before = fn);

const GLOBALS = ['window', 'document', 'HTMLElement', 'indexedDB', 'localStorage', 'setTimeout', 'Date'];
const LOUD = ['error', 'warn'];
/** 报红走原来的 console.error：用例跑着时它是换掉的 */
const print = console.error.bind(console);
let passed = 0;
const failed = [];
/** 正在跑的那条 */
let open = null;

function fail(name, err, logs = []) {
  failed.push(name);
  process.exitCode = 1;
  print(`  ✗ ${name}`);
  print(err);
  for (const args of logs) print('   ', ...args);
}

function start(name) {
  if (open) fail(open.name, new Error(`这条还没跑完，「${name}」就开始了：异步用例前面要写 await`));
  const saved = GLOBALS.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const real = LOUD.map(k => console[k]);
  const tz = process.env.TZ;
  const run = { name, logs: [] };
  for (const k of LOUD) console[k] = (...args) => void run.logs.push(args);
  run.close = () => {
    LOUD.forEach((k, i) => (console[k] = real[i]));
    for (const [k, d] of saved) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k];
    if (process.env.TZ !== tz) tz === undefined ? delete process.env.TZ : (process.env.TZ = tz);
    if (open === run) open = null;
  };
  return (open = run);
}

/** 一条用例。同步的直接写 t(…)，异步的写 await t(…) */
export function t(name, fn) {
  const run = start(name);
  const pass = () => {
    run.close();
    if (run.broken) return;
    passed++;
    console.log(`  ✓ ${name}`);
  };
  const red = err => {
    run.close();
    fail(name, err, run.logs);
  };
  try {
    before();
    const pending = fn();
    if (typeof pending?.then === 'function') return pending.then(pass, red);
    pass();
  } catch (err) {
    red(err);
  }
}

// 没人接的 reject、计时器回调里抛的错：算在正在跑的那条头上，别让进程死在半路
for (const event of ['unhandledRejection', 'uncaughtException'])
  process.on(event, err => {
    if (open) open.broken = true;
    fail(`${open?.name ?? '（用例之外）'} · ${event}`, err);
  });

/** 收尾：打印条数和红的那几条。顶层 await 永远等不到时走不到这里，node 自己以非 0 退出 */
export async function finish(suite) {
  // 让最后一条留下的 reject 先冒出来
  await new Promise(r => setTimeout(r));
  if (open) fail(open.name, new Error('这条还没跑完，整套就结束了：异步用例前面要写 await'));
  console.log(`\n${suite}: ${passed} passed${failed.length ? `, ${failed.length} failed` : ''}`);
  for (const name of failed) console.log(`  ✗ ${name}`);
  if (!passed) process.exitCode = 1;
}

/**
 * 跑一套分主题的用例：check/<folder>/ 下每个文件是一个主题（下划线开头的是共用的东西），按文件名顺序。
 * 命令行给了主题名就只跑那几个。
 */
export async function runTopics(folder) {
  const dir = join(ROOT, 'scripts', 'check', folder);
  const all = readdirSync(dir).filter(f => /^[^_].*\.mjs$/.test(f)).map(f => f.slice(0, -'.mjs'.length)).sort();
  const asked = process.argv.slice(2);
  const unknown = asked.filter(a => !all.includes(a));
  if (unknown.length) {
    console.error(`没有这个主题：${unknown.join('、')}。可选：${all.join(' ')}`);
    process.exit(2);
  }
  for (const topic of asked.length ? asked : all) {
    console.log(`${folder}/${topic}`);
    try {
      await import(pathToFileURL(join(dir, `${topic}.mjs`)).href);
    } catch (err) {
      fail(`${folder}/${topic}：用例之外抛错，这个主题没跑完`, err);
    }
  }
  await finish(`${folder}-check`);
}
