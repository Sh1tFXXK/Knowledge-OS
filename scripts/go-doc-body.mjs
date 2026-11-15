/**
 * 「可翻译正文」的统一遍历器。
 *
 * 为什么单独抽一个模块：生成译文骨架、把译文应用到文档、校验译文覆盖率，
 * 这三件事必须走**同一份遍历顺序**，否则指针会错位，而错位后的表现是
 * 「某段莫名其妙没翻译」——量具缺陷会被误读成数据缺陷。故三者共用 targets()。
 *
 * 什么算「正文」：缩进行是预格式块（源码声明 / banner / 表格），一律不翻；
 * 空行不翻。其余顶格行 = 正文，可翻译。
 */
export const bodyLines = (text) => {
  const s = Array.isArray(text) ? text.join('\n') : text == null ? '' : String(text);
  return s.split('\n').filter((l) => l.trim() && !/^\s/.test(l));
};

const varName = (head) => (String(head).match(/^var (\w+)/) || [])[1];

/**
 * 包级变量的指针段名。
 * ⛔ `var ( ... )` **块**取不到名字（`varName` 返回 undefined）——若直接拼
 * `variables.${undefined}`，同一个包里的多个 var 块会**全部挤进 `variables.undefined`**，
 * 指针撞车 ⇒ 骨架里出现重复指针、译文互相串线（量具缺陷伪装成数据缺陷）。
 * 故：块用「块序号」`variables.block<k>`，单行 var 仍用 `variables.<名字>`（time 的
 * `variables.Local` / `variables.UTC` 保持原样，不动存量译文）。
 */
const varPtr = (v, k) => {
  const n = varName(v.head);
  return n ? `variables.${n}` : `variables.block${k}`;
};

/** 方法全名 `Duration.Abs` → 短名 `Abs`（指针里带类型前缀太啰嗦） */
const shortName = (typeName, name) =>
  typeof name === 'string' && name.startsWith(typeName + '.') ? name.slice(typeName.length + 1) : name;

/**
 * 枚举所有「可翻译文本位点」。每项 { ptr, holder, key }：
 * 文本 = holder[key]（字符串或行数组），译文写到 holder[key + 'Zh']。
 * 这是全套指针的唯一来源。
 */
export function targets(j) {
  const t = [];
  const add = (ptr, holder, key) => t.push({ ptr, holder, key });
  add('overview', j, 'overview');
  add('bug', j, 'bug');
  (j.constants || []).forEach((c, k) => add(`constants[${k}]`, c, 'doc'));
  (j.variables || []).forEach((v, k) => add(varPtr(v, k), v, 'doc'));
  (j.functions || []).forEach((f) => add(`functions.${f.name}`, f, 'doc'));
  (j.types || []).forEach((ty) => {
    add(`types.${ty.name}`, ty, 'doc');
    (ty.consts || []).forEach((c, k) => add(`types.${ty.name}.consts[${k}]`, c, 'doc'));
    (ty.related || []).forEach((r) => add(`types.${ty.name}.related.${shortName(ty.name, r.name)}`, r, 'doc'));
    (ty.methods || []).forEach((m) => add(`types.${ty.name}.methods.${shortName(ty.name, m.name)}`, m, 'doc'));
  });
  return t;
}

/** 产出 { ptr, en } 列表（骨架生成 / 覆盖率校验用） */
export const walkDoc = (j) =>
  targets(j).flatMap(({ ptr, holder, key }) => bodyLines(holder[key]).map((en, i) => ({ ptr: `${ptr}[${i}]`, en })));

/** 把一段文本的正文行按指针表替换成译文（保持缩进行 / 空行原样不动） */
export const applyToText = (text, ptrBase, tr, miss) => {
  const s = Array.isArray(text) ? text.join('\n') : text == null ? '' : String(text);
  if (!s) return s;
  let i = 0;
  return s
    .split('\n')
    .map((l) => {
      if (!l.trim() || /^\s/.test(l)) return l;
      const ptr = `${ptrBase}[${i++}]`;
      const zh = tr[ptr];
      if (zh == null || zh === '') {
        if (miss) miss.push(ptr);
        return l;
      }
      return zh;
    })
    .join('\n');
};

/**
 * 就地给文档各文本位点写入 `<key>Zh`（英文原文保持不动，始终是真源）。
 * 返回 `{ total, translated, missing }`；调用方应把 missing 非空视为硬错误。
 */
export function applyZh(j, tr) {
  const miss = [];
  let total = 0;
  for (const { ptr, holder, key } of targets(j)) {
    total += bodyLines(holder[key]).length;
    holder[key + 'Zh'] = applyToText(holder[key], ptr, tr, miss);
  }
  return { total, translated: total - miss.length, missing: miss };
}

/** 取渲染用正文：有译文用译文，否则用英文原文 */
export const zhText = (e) => (e && e.docZh ? e.docZh : e && e.doc) || '';
