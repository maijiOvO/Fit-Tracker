/**
 * 「开源许可」页的数据：vite 虚拟模块 virtual:licenses，构建和 dev 时现从 node_modules 读，不进仓库，换了依赖自己跟着变。
 * npm 包从 package.json 的 dependencies 一路走到底；@types/* 只有类型、不进产物，不列。
 * 字体和安卓原生库不在 node_modules 里，手写在 EXTRA：换字体、改 android/ 的依赖时一起改。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';

export interface LicenseEntry {
  /** 用同一份许可原文的几个包合成一条 */
  names: string[];
  license: string;
  text: string;
}

const ROOT = process.cwd();
const own = (file: string) => readFileSync(join(ROOT, 'scripts', 'licenses', file), 'utf8');

const extra = (): LicenseEntry[] => {
  const ofl = own('ofl-1.1.txt');
  const apache = own('apache-2.0.txt');
  return [
    { names: ['Noto Sans SC'], license: 'OFL-1.1', text: `Copyright 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'\n\n${ofl}` },
    { names: ['Fitlog Title（改自 Smiley Sans / 得意黑）'], license: 'OFL-1.1', text: `Copyright (c) 2022-2024, atelierAnchor <https://atelier-anchor.com>, with Reserved Font Name <Smiley> and <得意黑>.\n\n${ofl}` },
    { names: ['Barlow Condensed'], license: 'OFL-1.1', text: `Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow)\n\n${ofl}` },
    { names: ['AndroidX', 'Kotlin', 'kotlinx.coroutines'], license: 'Apache-2.0', text: apache },
    { names: ['ion-android-filesystem'], license: 'MIT', text: own('ion-android-filesystem.txt').trim() },
    { names: ['Apache Cordova'], license: 'Apache-2.0', text: `Apache Cordova\nCopyright 2015-2020 The Apache Software Foundation\n\nThis product includes software developed at\nThe Apache Software Foundation (http://www.apache.org/).\n\n${apache}` },
  ];
};

interface Pkg {
  name: string;
  license?: string;
  dependencies?: Record<string, string>;
}
const readPkg = (dir: string): Pkg => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));

/** 照 node 的规则从 from 往上找 */
function findPkg(name: string, from: string): string {
  for (let d = from; ; d = dirname(d)) {
    const hit = join(d, 'node_modules', name);
    if (existsSync(join(hit, 'package.json'))) return hit;
    if (d === dirname(d)) throw new Error(`[licenses] 找不到依赖 ${name}（从 ${from}）`);
  }
}

function collect(): LicenseEntry[] {
  const seen = new Set<string>();
  const byText = new Map<string, LicenseEntry>();
  const walk = (dir: string) => {
    for (const name of Object.keys(readPkg(dir).dependencies ?? {})) {
      if (name.startsWith('@types/')) continue;
      const at = findPkg(name, dir);
      if (seen.has(at)) continue;
      seen.add(at);
      const license = readPkg(at).license;
      if (!license) throw new Error(`[licenses] ${name} 没写许可，先查清楚再打包`);
      const file = readdirSync(at).find(f => /^licen[cs]e/i.test(f));
      // 包里没带原文的（victory-vendor）只列许可名
      const text = file ? readFileSync(join(at, file), 'utf8').replace(/\r\n/g, '\n').trim() : '';
      const key = `${license}\n${text || name}`;
      const e = byText.get(key);
      if (!e) byText.set(key, { names: [name], license, text });
      else if (!e.names.includes(name)) e.names.push(name);
      walk(at);
    }
  };
  walk(ROOT);
  return [...byText.values(), ...extra()]
    .map(e => ({ ...e, names: e.names.sort((a, b) => a.localeCompare(b, 'en')) }))
    .sort((a, b) => a.names[0].localeCompare(b.names[0], 'en'));
}

const ID = 'virtual:licenses';

export function licenses(): Plugin {
  return {
    name: 'fitlog-licenses',
    resolveId: id => (id === ID ? `\0${ID}` : undefined),
    load: id => (id === `\0${ID}` ? `export default ${JSON.stringify(collect())}` : undefined),
  };
}
