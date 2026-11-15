#!/usr/bin/env node
/**
 * Go 包 Example 提取核心：从 GOROOT 源码取真源，解析代码与 `// Output:`。
 * 被 extract-go-pkg-examples.mjs（只做示例）与 extract-go-pkg-doc.mjs（整包文档）共用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const funcRe = /^func (Example[A-Za-z0-9_]*)\(\) \{/;

/** 从函数起始行扫到花括号配平，返回函数体行数组 */
function extractBody(lines, startIdx) {
  let depth = 0, started = false;
  const body = [];
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    body.push(line);
    let inStr = false, inRaw = false, inComment = false;
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (inComment) break;
      if (inRaw) { if (ch === '`') inRaw = false; continue; }
      if (inStr) {
        if (ch === '\\') { j++; continue; }
        if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '/' && line[j + 1] === '/') { inComment = true; break; }
      if (ch === '"') { inStr = true; continue; }
      if (ch === '`') { inRaw = true; continue; }
      if (ch === '{') { depth++; started = true; }
      else if (ch === '}') depth--;
    }
    if (started && depth === 0) return body;
  }
  throw new Error('花括号未配平: ' + lines[startIdx]);
}

/** 把函数体拆成「代码（不含 Output 注释）」与「期望输出（Output 行之后的注释）」 */
function splitCodeOutput(body) {
  let outIdx = -1;
  for (let i = 0; i < body.length; i++) {
    if (/^\s*\/\/\s*Output:/.test(body[i])) { outIdx = i; break; }
  }
  if (outIdx === -1) return { code: body.slice(0, -1), output: null };
  const code = body.slice(0, outIdx);
  while (code.length && code[code.length - 1].trim() === '') code.pop();
  const output = [];
  const first = body[outIdx].replace(/^\s*\/\/\s*Output:\s?/, '');
  if (first.trim() !== '') output.push(first.replace(/\s+$/, ''));
  for (let i = outIdx + 1; i < body.length; i++) {
    const l = body[i];
    if (/^\s*\/\//.test(l)) output.push(l.replace(/^\s*\/\/\s?/, '').replace(/\s+$/, ''));
    else if (l.trim() === '}') break;
  }
  while (output.length && output[output.length - 1] === '') output.pop();
  return { code, output };
}

/** ExampleFoo_Bar_baz → Foo.Bar (Baz)（与 pkg.go.dev 显示口径一致） */
export function displayName(fn) {
  const parts = fn.slice('Example'.length).split('_');
  let out = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i];
    out += /^[A-Z]/.test(p) ? '.' + p : ' (' + p[0].toUpperCase() + p.slice(1) + ')';
  }
  return out;
}

export function goEnv() {
  const goroot = execFileSync('go', ['env', 'GOROOT'], { encoding: 'utf8' }).trim();
  const goVersion = execFileSync('go', ['version'], { encoding: 'utf8' }).trim().replace(/^go version /, '');
  return { goroot, goVersion };
}

/** 提取某包全部 Example；按源码文件顺序（example_test.go 优先） */
export function loadExamples(pkg) {
  const { goroot, goVersion } = goEnv();
  const pkgDir = path.join(goroot, 'src', pkg);
  if (!fs.existsSync(pkgDir)) throw new Error(`找不到包目录: ${pkgDir}`);

  const testFiles = fs.readdirSync(pkgDir)
    .filter((f) => f.endsWith('_test.go'))
    .sort((a, b) => (a === 'example_test.go' ? -1 : b === 'example_test.go' ? 1 : a.localeCompare(b)));

  const examples = [];
  const seen = new Map();
  const filesUsed = [];
  const warnings = [];
  for (const f of testFiles) {
    const lines = fs.readFileSync(path.join(pkgDir, f), 'utf8').split(/\r?\n/);
    let n = 0;
    lines.forEach((l, i) => {
      const m = funcRe.exec(l);
      if (!m) return;
      if (seen.has(m[1])) { warnings.push(`跳过重复定义 ${m[1]}（${f}）`); return; }
      const { code, output } = splitCodeOutput(extractBody(lines, i));
      seen.set(m[1], f);
      examples.push({ fn: m[1], name: displayName(m[1]), file: f, code, output });
      n++;
    });
    if (n) filesUsed.push({ file: f, count: n });
  }
  if (!examples.length) throw new Error(`包 ${pkg} 中未找到任何 Example`);

  return { pkg, pkgDir, goroot, goVersion, examples, filesUsed, warnings };
}
