/**
 * 「这段原文是不是真散文」的**唯一判据源**。
 *
 * ⛔⛔ 所有用到这个判断的脚本都必须 import 本文件 —— 之前 `export-prose.mjs` 与
 *   `fill-translated.mjs` 各抄了一份，结果**口径漂移**（一边排除代码、一边放行代码），
 *   门禁形同虚设。抄三份不如抄零份。
 *
 * 判据要挡掉的四类段（把它们送去翻译 = 模型原样回显 = 整轮白跑）：
 *  1. **跨段代码围栏** —— 一个 ```go 块被 `\n\n` 切成十几段，只有首段以 ``` 开头、
 *     末段以 ``` 结尾，中间各段**看不出自己在代码块里**（Go 字段声明
 *     `// Comment is ...` / `Comment string` 会被误当散文）。
 *  2. **单段完整代码块** —— 收尾的 ``` 在**行尾**。⛔ 只用 `/^\s*```/g` 计数会得 1、
 *     误判「未闭合」⇒ 真散文段被排除、真代码段反被放行。
 *  3. **符号清单行** —— `- \`**Foo**\` —— \`const …\`` 这类。注意反引号前有 `**`。
 *  4. **已中文化段** —— 含 CJK 一律不再译。
 *
 * ⚠️ 另有**形态兜底**（`looksLikeCode`）：真数据里存在围栏标记**错位**的卡
 *   （代码块被切开、``` 落在段中而非段首），配对逻辑救不回来。
 *   实测 `bytes.Compare`、`bufio.Scanner` 各漏 1~2 段 `import (` / `func main()`。
 *   ⇒ 策略是**宁漏勿误**：导出阶段丢掉疑似代码段，也不让模型去「翻译」import 语句。
 */
export const CJK = /[\u4e00-\u9fa5]/;
export const SYMBOL_LIST = /^[-*]\s+(?:\*\*)?\s*`/;

/** 形态兜底：像 Go 代码的段一律不当散文 */
const CODE_SHAPE = /^\s*(import\s*\(|package\s+\w+|func\s+\w*\s*\(|\/\/\s|\/\*)/;
const FUNC_HEAD = /\bfunc\s+\w+\s*\([^)]*\)\s*\{\s*$/;

/**
 * 对一个 field 的完整段集做**两遍扫描**，返回「第 i 段是否散文」的判定函数。
 *
 * ⚠️ 必须两遍、不能单遍流式：围栏可能**开在本来就不是散文的段里**
 *   （骨架段 `**示例**：` 后面直接跟 ```go），单遍会在那段直接 return、
 *   **不开围栏状态** ⇒ 后面 `import (...)` / `func main() {` 全被当散文。
 *
 * @param {string[]} segs 该 field 的**全部**段（含会被判为非散文的）
 * @returns {(seg: string, i: number) => boolean}
 */
export function proseMap(segs) {
  const list = segs ?? [];
  const inCode = new Array(list.length).fill(false);
  let fence = false;

  for (let i = 0; i < list.length; i += 1) {
    const t = String(list[i] ?? '').trim();
    if (!t) continue;
    const marks = (t.match(/```/g) ?? []).length;   // ⚠️ 任意位置，不只行首
    const starts = /^\s*```/.test(t);

    if (fence) {
      inCode[i] = true;
      // ⚠️ 收尾标记**常落在段内而非段首**（形态：`ExternalAttrs uint32\n}\n``` `），
      //   所以只要段内出现 ``` 就闭合。不能要求 `marks>=2 || starts`。
      if (marks >= 1) fence = false;
      continue;
    }
    if (starts) {
      inCode[i] = true;
      if (marks < 2) fence = true;
      continue;
    }
    inCode[i] = false;
  }

  return (seg, i) => {
    const t = String(seg ?? '').trim();
    if (!t) return false;
    if (inCode[i]) return false;        // 跨段围栏内
    if (/```/.test(t)) return false;     // 残留围栏标记
    if (CJK.test(t)) return false;      // 已中文化
    if (SYMBOL_LIST.test(t)) return false;
    if (CODE_SHAPE.test(t)) return false;   // 形态兜底
    if (FUNC_HEAD.test(t)) return false;
    return true;
  };
}

/** 某个 item 全部 field 的合法散文坐标集合：`Set('rootContent#0')` */
export function legalCoords(item) {
  const set = new Set();
  for (const p of item?.pending ?? []) {
    const isProse = proseMap(p.segs ?? []);
    (p.segs ?? []).forEach((s, idx) => { if (isProse(s, idx)) set.add(`${p.field}#${idx}`); });
  }
  return set;
}
