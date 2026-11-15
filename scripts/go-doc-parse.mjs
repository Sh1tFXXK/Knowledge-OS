#!/usr/bin/env node
/**
 * 解析 `go doc -all <pkg>` 的输出，得到结构化的包文档（概述 / 常量 / 变量 / 函数 / 类型）。
 * 作为 extract-go-pkg-doc 的解析核心，也可单独 `--check` 与 pkg.go.dev 页面 Index 清单对比。
 */
import { execFileSync } from 'node:child_process';

export function loadDoc(pkg) {
  const raw = execFileSync('go', ['doc', '-all', pkg], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const lines = raw.split(/\r?\n/);

  const SECTION_RE = /^(CONSTANTS|VARIABLES|FUNCTIONS|TYPES)$/;
  const chunks = { overview: [], BUG: [] };
  let cur = 'overview';
  for (const line of lines) {
    if (SECTION_RE.test(line)) { cur = line; chunks[cur] = []; continue; }
    // BUG 段标记：go doc 可能输出 "BUG" 单行，也可能直接以 "BUG: xxx" 开头
    if (/^BUG(:|\s|$)/.test(line)) {
      cur = 'BUG';
      if (!chunks.BUG) chunks.BUG = [];
      const rest = line.replace(/^BUG:?\s*/, '');
      if (rest.trim()) chunks.BUG.push(rest);
      continue;
    }
    chunks[cur].push(line);
  }

  const trim = (arr) => {
    const a = [...arr];
    while (a.length && a[a.length - 1].trim() === '') a.pop();
    while (a.length && a[0].trim() === '') a.shift();
    return a;
  };

  // 概述：去掉 "package x // import ..." 行
  const ov = trim(chunks.overview);
  if (ov.length && /^package \S+/.test(ov[0])) ov.shift();
  const overview = reflow(trim(ov));

  // 通用条目切分：顶格行起新条目；`const (` / `type X struct {` 块吃到顶格收尾行；其余缩进行为描述
  const parseEntries = (arr) => {
    const src = trim(arr);
    const entries = [];
    let i = 0;
    while (i < src.length) {
      if (!src[i].trim()) { i++; continue; }
      const head = [src[i]];
      const needsClose = /[({]\s*$/.test(src[i]);
      i++;
      if (needsClose) {
        while (i < src.length && !/^[)}]/.test(src[i].trim())) { head.push(src[i]); i++; }
        if (i < src.length) { head.push(src[i]); i++; }
      }
      const body = [];
      while (i < src.length && (!src[i].trim() || /^\s/.test(src[i]))) { body.push(src[i]); i++; }
      entries.push({ head: head.join('\n'), doc: reflow(dedent(trim(body))).join('\n') });
    }
    return entries;
  };

  function dedent(arr) {
    const m = arr.filter((l) => l.trim()).map((l) => (l.match(/^ */) || [''])[0].length);
    const n = m.length ? Math.min(...m) : 0;
    return arr.map((l) => (l.trim() ? l.slice(n) : l));
  }

  /**
   * 段落重排：go doc 按 80 列硬换行，直接原样输出会让正文出现无意义的断行。
   * 规则：顶格的正文行合并成一段（软换行 → 空格）；空行分段；缩进行（预格式块/列表）与
   * `#` 子标题原样保留。
   */
  function reflow(lines) {
    const out = [];
    let buf = [];
    const flush = () => { if (buf.length) { out.push(buf.join(' ')); buf = []; } };
    for (const l of lines) {
      const s = l.trim();
      if (!s) { flush(); out.push(''); continue; }
      if (/^\s/.test(l) || /^#/.test(l)) { flush(); out.push(l); continue; }
      buf.push(s);
    }
    flush();
    const res = [];
    for (const l of out) {
      if (l === '' && (res.length === 0 || res[res.length - 1] === '')) continue;
      res.push(l);
    }
    while (res.length && res[res.length - 1] === '') res.pop();
    return res;
  }

  return {
    pkg,
    overview,
    bug: reflow(dedent(trim(chunks.BUG || []))).join('\n'),
    constants: parseEntries(chunks.CONSTANTS || []),
    variables: parseEntries(chunks.VARIABLES || []),
    functions: parseEntries(chunks.FUNCTIONS || []),
    types: parseEntries(chunks.TYPES || []),
  };
}

/** 从条目 head 提取符号全名：func → Name / Type.Method；type → Type；var/const 块 → 块内标识符 */
export function symbolNames(doc) {
  const out = [];
  const nameOf = (head) => {
    const first = head.split('\n')[0];
    let m;
    if ((m = /^func \([\w\s*]*\b(\w+)\) (\w+)/.exec(first))) return `${m[1]}.${m[2]}`;
    if ((m = /^func (\w+)/.exec(first))) return m[1];
    if ((m = /^type (\w+)/.exec(first))) return m[1];
    if ((m = /^var (\w+)/.exec(first))) return m[1];
    if ((m = /^const (\w+)/.exec(first))) return m[1];
    if (/^const \($/.test(first) || /^var \($/.test(first)) {
      return head.split('\n').slice(1, -1).map((l) => (l.trim().match(/^(\w+)/) || [])[1]).filter(Boolean).join('|');
    }
    return null;
  };
  for (const group of ['constants', 'variables', 'functions', 'types']) {
    for (const e of doc[group]) {
      const n = nameOf(e.head);
      if (n) for (const part of n.split('|')) out.push({ group, name: part, head: e.head.split('\n')[0] });
    }
  }
  return out;
}

if (process.argv[1] && process.argv[1].endsWith('go-doc-parse.mjs')) {
  const d = loadDoc(process.argv[2] || 'time');
  console.log('概述行数:', d.overview.length);
  for (const g of ['constants', 'variables', 'functions', 'types']) {
    console.log(`${g}: ${d[g].length} 条`);
  }
  const syms = symbolNames(d);
  console.log('符号总数:', syms.length);
  console.log(syms.map((s) => s.name).join(', '));
}
