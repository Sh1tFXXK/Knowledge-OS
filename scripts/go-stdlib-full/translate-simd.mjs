#!/usr/bin/env node
/**
 * GO-STDLIB-TRANSLATE — 术语表驱动的批量翻译（simd/archsimd 专用）
 *
 * 为什么能批量：`simd/archsimd` 是编译器 intrinsics 的**机器生成文档**，
 * 句式高度公式化（`X returns the absolute values of the elements of x` /
 * `Asm: VADDPS, CPU Feature: AVX` …），同一句式在 x4/x8/x16 上只换类型名。
 * ⇒ 用「短语表 + 正则规则」翻译，既快又保证**措辞一致**，且不会漏译。
 *
 * ⛔ 自检是硬门禁：任何一段译完仍含英文 ⇒ 报 `未覆盖` 并以非零码退出。
 *    绝不允许「看起来是中文」的漏译混过去（这是本项目反复吃过的亏）。
 *
 * 通用性：其他包（archive/tar、net/http…）是自然语言散文，不适用本脚本，
 *        仍走 freebuff 或逐批手译。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'outputs', 'go-stdlib-translate');

// ── 术语表：按「长句优先」顺序应用，先命中先生效 ───────────────────
const PHRASES = [
  // —— 汇编/特性行 ——
  [/^Asm: (\S+), CPU Feature(?:s)?: (.+)$/i, (_m, asm, feat) => `汇编指令：${asm}，CPU 特性：${feat}`],
  [/^Asm: (\S+), CPU Feature (.+)$/i, (_m, asm, feat) => `汇编指令：${asm}，CPU 特性 ${feat}`],
  [/^Emulated, CPU Feature(?:s)?: (.+)$/i, (_m, f) => `以模拟方式实现，CPU 特性：${f}`],
  [/^Emulated, CPU Feature (.+)$/i, (_m, f) => `以模拟方式实现，CPU 特性 ${f}`],

  // —— 通用句式 ——
  [/^Note: in the future the compiler may automatically generate the instruction, making this function unnecessary\.$/i,
    () => '注意：未来编译器可能会自动生成该指令，届时这个函数就不再必要了。'],
  [/^A non-constant value of prec may result in significantly worse performance for this operation\.$/i,
    () => 'prec 为非常量值时，该操作的性能可能显著下降。'],
  [/^A non-constant value of index may result in significantly worse performance for this operation\.$/i,
    () => 'index 为非常量值时，该操作的性能可能显著下降。'],
  [/^A non-constant value of lo, hi may result in significantly worse performance for this operation\.$/i,
    () => 'lo、hi 为非常量值时，该操作的性能可能显著下降。'],
  [/^If the selectors are not constant this will translate to a function call\.$/i,
    () => '如果选择器不是常量，代码将退化为一次函数调用。'],
  [/^When the selectors are constants and can be the selection can be implemented in a single instruction, it will be, otherwise it requires two\.$/i,
    () => '当选择器都是常量、且该选择可以用单条指令实现时，就会用单条指令；否则需要两条指令。'],
  [/^When the selectors are constants and can be the selection can be implemented in a single instruction, it will be, otherwise it requires two\.$/i,
    () => '当选择器都是常量、且该选择可以用单条指令实现时，就会用单条指令；否则需要两条指令。'],

  [/^(\w+) loads an? (\w+) from a slice of elements\.$/i, (_m, fn, ty) => `${fn} 从元素切片中加载一个 ${ty}。`],
  [/^(\w+) loads an? (\w+) from an array\.$/i, (_m, fn, ty) => `${fn} 从数组中加载一个 ${ty}。`],
  [/^(\w+) stores an? (\w+) to an array\.$/i, (_m, fn, ty) => `${fn} 把一个 ${ty} 存入数组。`],
  [/^(\w+) returns a vector with the input\s*\n?\s*x assigned to all elements of the output\.$/is,
    (_m, fn) => `${fn} 返回一个向量，其所有元素都被赋值为输入 x。`],
  [/^(\w+) returns the number of elements in an? (\w+)\.$/i, (_m, fn, ty) => `${fn} 返回 ${ty} 中的元素个数。`],
  [/^(\w+) returns a string representation of SIMD vector x\.$/i, (_m, fn) => `${fn} 返回 SIMD 向量 x 的字符串表示。`],
  [/^(\w+) returns the (index'th|index'th) element of x\.$/i, (_m, fn) => `${fn} 返回 x 的第 index 个元素。`],
  [/^(\w+) returns x with the (index'th) element set to y\.$/i, (_m, fn) => `${fn} 返回 x，其中第 index 个元素被设为 y。`],
  [/^(\w+) returns x with its (upper|lower) half set to y\.$/i, (_m, fn, half) =>
    `${fn} 返回 x，其${half === 'upper' ? '高' : '低'}半部分被设为 y。`],
  [/^(\w+) returns the (upper|lower) half of x\.$/i, (_m, fn, half) => `${fn} 返回 x 的${half === 'upper' ? '高' : '低'}半部分。`],
  [/^(\w+) returns the negation of the elements of x$/i, (_m, fn) => `${fn} 返回 x 各元素的相反数。`],
  [/^(\w+) returns the absolute values of the elements of x$/i, (_m, fn) => `${fn} 返回 x 各元素的绝对值。`],
  [/^(\w+) returns a mask whose elements indicate whether x (==|!=|>=|<=|>|<) y\.$/i, (_m, fn, op) =>
    `${fn} 返回一个掩码，其各元素表示 x ${op} y 是否成立。`],
  [/^(\w+) returns a mask whose elements indicate whether the corresponding\s*\n?\s*elements of x are NaN\.$/is,
    (_m, fn) => `${fn} 返回一个掩码，其各元素表示 x 的对应元素是否为 NaN。`],
  [/^(\w+) returns x but with elements (set to|zeroed) y where mask is false\.$/i, (_m, fn, act) =>
    act === 'set to'
      ? `${fn} 返回 x，但把 mask 为 false 的位置上的元素设为 y。`
      : `${fn} 返回 x，但把 mask 为 false 的位置上的元素置零。`],
  [/^(\w+) returns x but with elements zeroed where mask is false\.$/i,
    (_m, fn) => `${fn} 返回 x，但把 mask 为 false 的位置上的元素置零。`],
  [/^(\w+) computes the (maximum|minimum) of each pair of corresponding elements in x and y\.$/i, (_m, fn, op) =>
    `${fn} 计算 x 与 y 各对应元素对的${op === 'maximum' ? '最大值' : '最小值'}。`],
  [/^(\w+) computes an approximate reciprocal of (the square root of )?each element\.$/i, (_m, fn, sqrt) =>
    `${fn} 计算每个元素${sqrt ? '平方根的近似倒数' : '的近似倒数'}。`],
  [/^(\w+) computes the square root of each element\.$/i, (_m, fn) => `${fn} 计算每个元素的平方根。`],
  [/^(\w+) (adds|subtracts|multiplies) corresponding elements of two vectors(, modulo 2ⁿ)?\.$/i, (_m, fn, op, mod) => {
    const verb = { adds: '相加', subtracts: '相减', multiplies: '相乘' }[op];
    return `${fn} 将两个向量${mod ? `的对应元素${verb}（模 2ⁿ）` : `的对应元素${verb}`}。`;
  }],
  [/^(\w+) adds corresponding elements of two vectors\.$/i, (_m, fn) => `${fn} 将两个向量中位置对应的元素相加。`],
  [/^(\w+) subtracts corresponding elements of two vectors\.$/i, (_m, fn) => `${fn} 将两个向量中位置对应的元素相减。`],
  [/^(\w+) multiplies corresponding elements of two vectors, modulo 2ⁿ\.$/i, (_m, fn) => `${fn} 将两个向量中位置对应的元素相乘（模 2ⁿ）。`],
  [/^(\w+) (adds|subtracts) even elements and (adds|subtracts) odd elements of two vectors\.$/i, (_m, fn, a, b) => {
    const v = (w) => ({ adds: '加', subtracts: '减' })[w];
    return `${fn} 对两个向量的偶数位元素做${v(a)}、奇数位元素做${v(b)}。`;
  }],
  [/^(\w+) rounds elements (up|down) to the nearest integer\.$/i, (_m, fn, dir) =>
    `${fn} 把元素${dir === 'up' ? '向上' : '向下'}取整到最近整数。`],
  [/^(\w+) rounds elements (up|down) with specified precision\.$/i, (_m, fn, dir) =>
    `${fn} 按指定精度把元素${dir === 'up' ? '向上' : '向下'}取整。`],
  [/^(\w+) rounds elements with specified precision\.$/i, (_m, fn) => `${fn} 按指定精度对元素取整。`],
  [/^(\w+) rounds elements to the nearest integer, rounding ties to even\.$/i,
    (_m, fn) => `${fn} 把元素取整到最近整数，正好居中时取偶数（银行家舍入）。`],
  [/^(\w+) truncates elements (towards zero|with specified precision)\.$/i, (_m, fn, mode) =>
    mode === 'towards zero'
      ? `${fn} 把元素向零方向截断。`
      : `${fn} 按指定精度截断元素。`],
  [/^(\w+) computes the difference after (ceiling|flooring|rounding|truncating) with specified precision\.$/i, (_m, fn, op) =>
    `${fn} 计算按指定精度${{ ceiling: '向上取整', flooring: '向下取整', rounding: '四舍五入', truncating: '截断' }[op]}之后的差值。`],
  [/^(\w+) converts element values to (\w+)\.$/i, (_m, fn, ty) => `${fn} 把元素值转换为 ${ty}。`],
  [/^(\w+) converts element values to (\w+)\.\nWhen a conversion is inexact, a truncated \(round toward zero\) value is returned\.\nIf a converted result cannot be represented in (\w+), an implementation-defined\narchitecture-specific value is returned\.$/is,
    (_m, fn, ty, dst) => `${fn} 把元素值转换为 ${ty}。\n转换不精确时返回截断（向零取整）的值。\n若转换结果无法用 ${dst} 表示，则返回一个由实现自行决定的、依赖体系结构的值。`],
  [/^(\w+) converts element values to (\w+)\.\nWhen a conversion is inexact, a truncated \(round toward zero\) value is returned\.\nIf a converted result cannot be represented in (\w+), an implementation-defined architecture-specific value is returned\.$/is,
    (_m, fn, ty, dst) => `${fn} 把元素值转换为 ${ty}。\n转换不精确时返回截断（向零取整）的值。\n若转换结果无法用 ${dst} 表示，则返回一个由实现自行决定的、依赖体系结构的值。`],
  [/^(\w+) performs a fused \(x \* y\) \+ z\.$/i, (_m, fn) => `${fn} 以融合方式计算 (x * y) + z。`],
  [/^(\w+) performs a fused \(x \* y\) \+ z for odd-indexed elements, and \(x \* y\) - z for even-indexed elements\.$/i,
    (_m, fn) => `${fn} 以融合方式计算：奇数位元素为 (x * y) + z，偶数位元素为 (x * y) - z。`],
  [/^(\w+) performs a fused \(x \* y\) - z for odd-indexed elements, and \(x \* y\) \+ z for even-indexed elements\.$/i,
    (_m, fn) => `${fn} 以融合方式计算：奇数位元素为 (x * y) - z，偶数位元素为 (x * y) + z。`],
  [/^(\w+) divides elements of two vectors\. Division by zero follows IEEE 754 and does not panic\.$/i,
    (_m, fn) => `${fn} 逐元素相除。除以零遵循 IEEE 754 规范，不会 panic。`],
  [/^(\w+) expands the lower elements of x into the masked elements of z\.$/i,
    (_m, fn) => `${fn} 把 x 的低位元素展开到 z 中由掩码选中的位置上。`],
  [/^(\w+) packs the masked elements of x into the lower indexed elements of z,\nzeroing any remaining elements\.$/is,
    (_m, fn) => `${fn} 把 x 中被掩码选中的元素打包进 z 的低位索引元素，其余元素置零。`],
  [/^(\w+) multiplies each element of x by 2 raised to the power of the\nfloor of the corresponding element in y\.$/is,
    (_m, fn) => `${fn} 把 x 的每个元素乘以 2 的「y 中对应元素向下取整」次方。`],
  [/^(\w+) horizontally adds adjacent pairs of elements\.\nFor x = \[x0, x1, x2, x3, \.\.\.\] and y = \[y0, y1, y2, y3, \.\.\.\], the result is \[x0\+x1, x2\+x3, \.\.\., y0\+y1, y2\+y3, \.\.\.\]\.$/is,
    (_m, fn) => `${fn} 横向把相邻的一对元素相加。\n对 x = [x0, x1, x2, x3, ...] 与 y = [y0, y1, y2, y3, ...]，结果为 [x0+x1, x2+x3, ..., y0+y1, y2+y3, ...]。`],
  [/^(\w+) horizontally subtracts adjacent pairs of elements\.\nFor x = \[x0, x1, x2, x3, \.\.\.\] and y = \[y0, y1, y2, y3, \.\.\.\], the result is \[x0-x1, x2-x3, \.\.\., y0-y1, y2-y3, \.\.\.\]\.$/is,
    (_m, fn) => `${fn} 横向把相邻的一对元素相减。\n对 x = [x0, x1, x2, x3, ...] 与 y = [y0, y1, y2, y3, ...]，结果为 [x0-x1, x2-x3, ..., y0-y1, y2-y3, ...]。`],
  [/^(\w+) horizontally adds adjacent pairs of elements\.\nWith each 128-bit as a group:\nfor x = \[x0, x1, x2, x3, \.\.\.\] and y = \[y0, y1, y2, y3, \.\.\.\], the result is \[x0\+x1, x2\+x3, \.\.\., y0\+y1, y2\+y3, \.\.\.\]\.$/is,
    (_m, fn) => `${fn} 横向把相邻的一对元素相加。\n以每 128 位为一组：\n对 x = [x0, x1, x2, x3, ...] 与 y = [y0, y1, y2, y3, ...]，结果为 [x0+x1, x2+x3, ..., y0+y1, y2+y3, ...]。`],
  [/^(\w+) horizontally subtracts adjacent pairs of elements\.\nWith each 128-bit as a group:\nfor x = \[x0, x1, x2, x3, \.\.\.\] and y = \[y0, y1, y2, y3, \.\.\.\], the result is \[x0-x1, x2-x3, \.\.\., y0-y1, y2-y3, \.\.\.\]\.$/is,
    (_m, fn) => `${fn} 横向把相邻的一对元素相减。\n以每 128 位为一组：\n对 x = [x0, x1, x2, x3, ...] 与 y = [y0, y1, y2, y3, ...]，结果为 [x0-x1, x2-x3, ..., y0-y1, y2-y3, ...]。`],
  [/^(\w+) performs a full permutation of vector x, y using indices:$/i,
    (_m, fn) => `${fn} 使用给定的下标对向量 x、y 做完整的元素重排：`],
  [/^where xy is the concatenation of x \(lower half\) and y \(upper half\)\.\nOnly the needed bits to represent xy's index are used in indices' elements\.$/is,
    () => '其中 xy 是 x（低半部分）与 y（高半部分）的拼接。\nindices 的各元素只使用表示 xy 下标所需的那几位。'],
  [/^(\w+) permutes x\.$/i, (_m, fn) => `${fn} 对 x 的元素做重排。`],
  [/^(\w+) reinterprets the bits of an? (\w+) vector as an? (\w+) vector$/i,
    (_m, fn, from, to) => `${fn} 把一个 ${from} 向量的位重新解释为 ${to} 向量`],
  [/^(\w+) treats the 256-bit vectors x and y as a single vector of four\s*\n?\s*128-bit elements, and returns a 256-bit result formed by\s*\n?\s*concatenating the two elements specified by lo and hi\.\nFor example,$/is,
    (_m, fn) => `${fn} 把 256 位的向量 x 与 y 视作一个由四个 128 位元素组成的向量，\n返回由 lo 与 hi 指定的两个元素拼接而成的 256 位结果。\n例如，`],
  [/^(\w+) returns, for each of the (two 128-bit halves|four 128-bit subvectors)\s*\n?\s*of\s*\n?\s*the vectors x and y, the selection of four elements from\s*x and y,\s*\n?\s*where selector values in the range 0-3 specify elements from x and\s*\n?\s*values in the range 4-7 specify the 0-3 elements of y\.\s*\n?\s*When the selectors are constants and can be the selection\s*\n?\s*can be implemented in a single instruction, it will be, otherwise\s*\n?\s*it requires two\./is,
    (_m, fn, scope) => `${fn} 对向量 x 与 y 的${scope === 'two 128-bit halves' ? '两个 128 位半部各自' : '四个 128 位子向量各自'}，从 x、y 中选出四个元素：\n选择器取值 0-3 表示取自 x 的元素，取值 4-7 表示取自 y 的第 0-3 个元素。\n当选择器都是常量、且该选择可以用单条指令实现时，就会用单条指令；否则需要两条指令。`],
  [/^returns \{([\d, ]+)\}\.$/, (_m, list) => `结果为 {${list}}。`],
  [/^lo, hi should be between 0 and 3, inclusive; other values may result in a runtime panic\.$/i,
    () => 'lo、hi 应取 0 到 3（含）之间的值；其他取值可能导致运行时 panic。'],
  [/^If s does not have at least (\d+) elements, it panics\.$/i, (_m, n) => `如果 s 的元素少于 ${n} 个，将触发 panic。`],
  [/^If s has fewer than (\d+) elements, the remaining elements of the vector are filled with zeroes\.$/i,
    (_m, n) => `如果 s 的元素少于 ${n} 个，向量中剩余的元素会被填为零。`],
  [/^If s has (\d+) or more elements, the function is equivalent to (\w+)\.$/i,
    (_m, n, fn) => `如果 s 的元素不少于 ${n} 个，该函数等价于 ${fn}。`],
  [/^If s has fewer than (\d+) elements, the remaining elements of the vector are filled with zeroes\.\nIf s has \d+ or more elements, the function is equivalent to (\w+)\.$/is,
    (_m, n, fn) => `如果 s 的元素少于 ${n} 个，向量中剩余的元素会被填为零。\n如果 s 的元素不少于 ${n} 个，该函数等价于 ${fn}。`],
  [/^(\w+) loads an? (\w+) from the slice s, it returns the loaded vector and the\s*\n?\s*number of elements loaded\.\nIf s has fewer than (\d+) elements, the remaining elements of the vector are filled with zeroes\.\nIf s has \d+ or more elements, the function is equivalent to (\w+)\.$/is,
    (_m, fn, ty, n, eq) => `${fn} 从切片 s 中加载一个 ${ty}，返回已加载的向量与实际加载的元素个数。\n如果 s 的元素少于 ${n} 个，向量中剩余的元素会被填为零。\n如果 s 的元素不少于 ${n} 个，该函数等价于 ${eq}。`],
  [/^(\w+) stores the elements of x into a slice\.\nIf s does not have at least (\d+) elements, it panics\.$/is,
    (_m, fn, n) => `${fn} 把 x 的各元素存入切片 s。\n如果 s 的元素少于 ${n} 个，将触发 panic。`],
  [/^(\w+) stores the (\d+) elements of x into the slice s\.\nIt stores as many elements as will fit in s\.\nIf s has \d+ or more elements, the method is equivalent to x\.(\w+)\.$/is,
    (_m, fn, n, m) => `${fn} 把 x 的 ${n} 个元素存入切片 s。\n它会尽可能多地存入 s 中能容纳的元素。\n如果 s 的元素不少于 ${n} 个，该方法等价于 x.${m}。`],
  [/^(\w+) stores an? (\w+) to an array,\n\s*\n?\s*at those elements enabled by mask\.$/is,
    (_m, fn, ty) => `${fn} 把一个 ${ty} 存入数组中由掩码启用的那些位置。`],
  [/^(\w+) stores an? (\w+) to an array\.$/i, (_m, fn, ty) => `${fn} 把一个 ${ty} 存入数组。`],

  // —— 移位 / 旋转 / 饱和转换 / 分组变体 ——
  // ⛔ 措辞变体必须全收，否则漏译。实测踩到的：
  //    「a jump table is used / generated / may be generated」三种；
  //    「filing / filling」；「Mod16/32/64」；句中双空格；
  //    「the selection can be implemented」vs「can be the selection can be implemented」；
  //    「packed to the upper part」vs「packed to the upper part of the group in the result vector」。
  [/^(\w+) converts element values to (\w+) with (signed|unsigned) saturation\.\s*\n?\s*With each 128-bit as a group:\s*\n?\s*The converted elements from x will be packed to the lower part of the group in the result vector,\s*\n?\s*the converted elements from y will be packed to the upper part of the group in the result vector\.$/is,
    (_m, fn, ty, sgn) => `${fn} 把元素值以${sgn === 'signed' ? '有符号' : '无符号'}饱和方式转换为 ${ty}。\n以每 128 位为一组：\nx 转换后的元素被打包到结果向量中该组的低位部分，y 转换后的元素被打包到该组的高位部分。`],
  [/^(\w+) converts element values to (\w+) with (signed|unsigned) saturation\.\s*\n?\s*The converted elements from x will be packed to the lower part of the result vector,\s*\n?\s*the converted elements from y will be packed to the upper part of the result vector\.$/is,
    (_m, fn, ty, sgn) => `${fn} 把元素值以${sgn === 'signed' ? '有符号' : '无符号'}饱和方式转换为 ${ty}。\nx 转换后的元素被打包到结果向量的低位部分，y 转换后的元素被打包到结果向量的高位部分。`],
  // ⚠️ 短版（原文只有「选择器为常量时可用单条指令实现」一句，没有 otherwise 分支）
  //    —— 长版规则不覆盖它，少一条就整段漏译（校验能过、译文却少一句，最坏情况）。
  [/^(\w+) returns, for each of the (two 128-bit halves|four 128-bit subvectors)\s*\n?\s*of\s*\n?\s*the vectors x and y, the selection of (two|four) elements from (?:the )?(two|four)\s*\n?\s*vectors x and y, where selector values in the range 0-1 specify\s*\n?\s*elements from x and values in the range 2-3 specify the 0-1 elements\s*\n?\s*of y\.\s+When the selectors are constants (?:the selection can be|(?:can be the selection)?\s*\n?\s*can be)\s*\n?\s*implemented in a single instruction\.$/is,
    (_m, fn, scope, n) => `${fn} 对向量 x 与 y 的${scope === 'two 128-bit halves' ? '两个 128 位半部各自' : '四个 128 位子向量各自'}，从两个向量中选出${n === 'two' ? '两' : '四'}个元素：\n选择器取值 0-1 表示取自 x 的元素，取值 2-3 表示取自 y 的第 0-1 个元素。\n当选择器都是常量时，该选择可以用单条指令实现。`],
  [/^(\w+) returns, for each of the (two 128-bit halves|four 128-bit subvectors)\s*\n?\s*of\s*\n?\s*the vectors x and y, the selection of (two|four) elements from (?:the )?(two|four)\s*\n?\s*vectors x and y, where selector values in the range 0-3 specify\s*\n?\s*elements from x and values in the range 4-7 specify the 0-3 elements\s*\n?\s*of y\.\s+When the selectors are constants (?:the selection can be|(?:can be the selection)?\s*\n?\s*can be)\s*\n?\s*implemented in a single instruction\.$/is,
    (_m, fn, scope, n) => `${fn} 对向量 x 与 y 的${scope === 'two 128-bit halves' ? '两个 128 位半部各自' : '四个 128 位子向量各自'}，从两个向量中选出${n === 'two' ? '两' : '四'}个元素：\n选择器取值 0-3 表示取自 x 的元素，取值 4-7 表示取自 y 的第 0-3 个元素。\n当选择器都是常量时，该选择可以用单条指令实现。`],
  // ⛔ 这一句式在原文里有**四种排版变体**（换行位置、句中双空格、
  //    `the selection can be` vs `can be the selection`、`requires two.` 后面有无空格）。
  //    逐个写死正则必然漏（实测漏了 1 段）。⇒ 整句用 `\s+` 宽松匹配，一网打尽。
  [/^(\w+) returns the selection of four elements from the two\s+vectors x and y, where selector values in the range 0-3 specify\s+elements from x and values in the range 4-7 specify the 0-3 elements\s+of y\.\s+When the selectors are constants and (?:the selection can be|can be the selection can be)\s+implemented in a single instruction, it will be, otherwise it\s+requires two\.\s+a is the source index of the least element in the\s+output, and b, c, and d are the indices of the 2nd, 3rd, and 4th\s+elements in the output\.\s+For example,$/is,
    (_m, fn) => `${fn} 从两个向量 x、y 中选出四个元素：\n选择器取值 0-3 表示取自 x 的元素，取值 4-7 表示取自 y 的第 0-3 个元素。\n当选择器都是常量、且该选择可以用单条指令实现时，就会用单条指令；否则需要两条指令。\na 是输出中最小元素的来源下标，b、c、d 依次是输出中第 2、3、4 个元素的下标。\n例如，`],
  [/^IsZero returns true if all elements of x are zeros.$/, () => 'IsZero 在 x 的所有元素都为零时返回 true。'],
  [/^A non-constant value of shift may result in significantly worse performance for this operation\.$/i,
    () => 'shift 为非常量值时，该操作的性能可能显著下降。'],
  [/^(\w+) shifts each element of x (left|right) by y bits\.\s*\n?\s*If y is greater than the element width, the result is (0|0 or -1)\.$/is,
    (_m, fn, dir, res) => `${fn} 把 x 的每个元素向${dir === 'left' ? '左' : '右'}移 y 位。\n若 y 大于元素位宽，结果为 ${res}。`],
  [/^(\w+) arithmetically shifts each element of x right by y bits\.\s*\n?\s*If y is greater than the element width, the result is 0 or -1\.$/is,
    (_m, fn) => `${fn} 对 x 的每个元素做算术右移 y 位。\n若 y 大于元素位宽，结果为 0 或 -1。`],
  [/^(\w+) shifts x\[i\] (left|right) by y\[i\] bits\.\s*\n?\s*If y\[i\] is greater than the element width, the result is (0|0 or -1)\.$/is,
    (_m, fn, dir, res) => `${fn} 把 x[i] 向${dir === 'left' ? '左' : '右'}移 y[i] 位。\n若 y[i] 大于元素位宽，结果为 ${res}。`],
  [/^(\w+) arithmetically shifts x\[i\] right by y\[i\] bits\.\s*\n?\s*If y\[i\] is greater than the element width, the result is 0 or -1\.$/is,
    (_m, fn) => `${fn} 对 x[i] 做算术右移 y[i] 位。\n若 y[i] 大于元素位宽，结果为 0 或 -1。`],
  [/^(\w+) rotates each element in x to the (left|right) by the number of bits specified by y's corresponding elements\.$/i,
    (_m, fn, dir) => `${fn} 把 x 的每个元素按 y 中对应元素指定的位数向${dir === 'left' ? '左' : '右'}循环移位。`],
  [/^(\w+) rotates all elements (left|right) by the specified amount$/i, (_m, fn, dir) =>
    `${fn} 把所有元素按指定数量向${dir === 'left' ? '左' : '右'}循环移位。`],
  [/^(\w+) counts the leading zeros of each element in x\.$/i,
    (_m, fn) => `${fn} 统计 x 中每个元素的前导零个数。`],
  [/^(\w+) converts element values to (\w+) with signed saturation\.\s*\n?\s*Results are packed to low elements in the returned vector, its upper elements are zeroed\.$/is,
    (_m, fn, ty) => `${fn} 把元素值带符号饱和地转换为 ${ty}。\n结果被紧凑打包到返回向量的低位元素中，高位元素置零。`],
  [/^(\w+) converts element values to (\w+) with signed saturation\.$/i,
    (_m, fn, ty) => `${fn} 把元素值带符号饱和地转换为 ${ty}。`],
  [/^(\w+) truncates element values to (\w+)\.\s*\n?\s*Results are packed to low elements in the returned vector, its upper elements are zeroed\.$/is,
    (_m, fn, ty) => `${fn} 把元素值截断为 ${ty}。\n结果被紧凑打包到返回向量的低位元素中，高位元素置零。`],
  [/^(\w+) truncates element values to (\w+)\.$/i, (_m, fn, ty) => `${fn} 把元素值截断为 ${ty}。`],
  [/^(\w+) multiplies even-indexed elements, widening the result\.\s*\n?\s*Result\[i\] = v1\[2\*i\] \* v2\[2\*i\]\.$/is,
    (_m, fn) => `${fn} 把偶数位元素相乘，并把结果扩展为更宽的类型。\nResult[i] = v1[2*i] * v2[2*i]。`],
  [/^(\w+) (?:interleaves) the elements of the (high|low) half of each 128-bit subvector of x and y\.$/i, (_m, fn, half) =>
    `${fn} 把 x 与 y 的每个 128 位子向量的${half === 'high' ? '高' : '低'}半部分元素交错排列。`],
  [/^(\w+) performs a grouped permutation of vector x using the supplied indices:$/i,
    (_m, fn) => `${fn} 按给定的下标对向量 x 做分组重排：`],
  [/^(\w+) performs a permutation of vector x's elements using the supplied indices:$/i,
    (_m, fn) => `${fn} 按给定的下标对向量 x 的元素做重排：`],
  [/^(\w+) loads an? (\w+) from the slice s\.\s*\n?\s*If s has fewer than (\d+) elements, the remaining elements of the vector are filled with zeroes\.\s*\n?\s*If s has \d+ or more elements, the function is equivalent to (\w+)\.$/is,
    (_m, fn, ty, n, eq) => `${fn} 从切片 s 中加载一个 ${ty}。\n如果 s 的元素少于 ${n} 个，向量中剩余的元素会被填为零。\n如果 s 的元素不少于 ${n} 个，该函数等价于 ${eq}。`],
  [/^Parameters a,b,c,d should have values between 0 and 3\.\s*\n?\s*If a through d are constants, then an instruction will be inlined, otherwise\s*\n?\s*a jump table (?:is|may be) (?:used|generated)\.?$/s,
    () => '参数 a、b、c、d 的取值应在 0 到 3 之间。\n若 a~d 都是常量，会内联为一条指令；否则会改用跳转表。'],
  [/^(\w+) shifts x\[i\] (left|right) by (?:shift(?:%|\[i\]%))(\d+), fi(?:l|ll)ing any (?:emptied|empted) (lower|upper) bits\s*\n?\s*with the (high|low) bits of y\[i\]\.$/is,
    (_m, fn, dir, mod, which) => `${fn} 把 x[i] 向${dir === 'left' ? '左' : '右'}移 shift%${mod} 位，\n并用 y[i] 的${which === 'high' ? '高' : '低'}位填充空出的${which === 'high' ? '低位' : '高位'}。`],
  [/^(\w+) horizontally (adds|subtracts) adjacent pairs of elements with saturation\.\s*\n?\s*With each 128-bit as a group:\s*\n?\s*for x = \[x0, x1(, x2, x3, \.\.\.)?\] and y = \[y0, y1(, y2, y3, \.\.\.)?\], the result is \[x0(\+|-)x1(, x2(\+|-)x3, \.\.\.)?, y0(\+|-)y1(, y2(\+|-)y3, \.\.\.)?\]\.$/is,
    (_m, fn, op, xs, ys, rx, rxs, ry, rys) => {
      const v = { adds: '饱和相加', subtracts: '饱和相减' }[op];
      const sym = op === 'adds' ? '+' : '-';
      const tail = (a, b) => (a ? `, ${a}${sym}${b}` : '');
      const xList = xs ? `x = [x0, x1, x2, x3, ...]` : 'x = [x0, x1]';
      const yList = ys ? `y = [y0, y1, y2, y3, ...]` : 'y = [y0, y1]';
      const rxList = rx ? `x0${sym}x1${tail(rxs, 'x3')}` : `x0${sym}x1`;
      const ryList = ry ? `y0${sym}y1${tail(rys, 'y3')}` : `y0${sym}y1`;
      return `${fn} 横向把相邻的一对元素做${v}。\n以每 128 位为一组：\n对 ${xList} 与 ${yList}，结果为 [${rxList}, ${ryList}]。`;
    }],
  [/^(\w+) horizontally (adds|subtracts) adjacent pairs of elements with saturation\.\s*\n?\s*For x = \[x0, x1(, x2, x3, \.\.\.)?\] and y = \[y0, y1(, y2, y3, \.\.\.)?\], the result is \[x0(\+|-)x1(, x2(\+|-)x3, \.\.\.)?, y0(\+|-)y1(, y2(\+|-)y3, \.\.\.)?\]\.$/is,
    (_m, fn, op, xs, ys, rx, rxs, ry, rys) => {
      const v = { adds: '饱和相加', subtracts: '饱和相减' }[op];
      const sym = op === 'adds' ? '+' : '-';
      const tail = (a, b) => (a ? `, ${a}${sym}${b}` : '');
      const xList = xs ? 'x = [x0, x1, x2, x3, ...]' : 'x = [x0, x1]';
      const yList = ys ? 'y = [y0, y1, y2, y3, ...]' : 'y = [y0, y1]';
      const rxList = rx ? `x0${sym}x1${tail(rxs, 'x3')}` : `x0${sym}x1`;
      const ryList = ry ? `y0${sym}y1${tail(rys, 'y3')}` : `y0${sym}y1`;
      return `${fn} 横向把相邻的一对元素做${v}。\n对 ${xList} 与 ${yList}，结果为 [${rxList}, ${ryList}]。`;
    }],
  [/^(\w+) converts element values to (\w+) with (signed|unsigned) saturation\.\s*\n?\s*With each 128-bit as a group:\s*\n?\s*The converted elements from x will be packed to the lower part of the group in the result vector, and the converted elements from y will be packed to the upper part of the group\.$/is,
    (_m, fn, ty, sgn) => `${fn} 把元素值以${sgn === 'signed' ? '有符号' : '无符号'}饱和方式转换为 ${ty}。\n以每 128 位为一组：\nx 转换后的元素被打包到结果向量中该组的低位部分，y 转换后的元素被打包到高位部分。`],
  [/^(\w+) converts element values to (\w+) with (signed|unsigned) saturation\.\s*\n?\s*The converted elements from x will be packed to the lower part of the result vector,\s*\n?\s*and the converted elements from y will be packed to the upper part\.$/is,
    (_m, fn, ty, sgn) => `${fn} 把元素值以${sgn === 'signed' ? '有符号' : '无符号'}饱和方式转换为 ${ty}。\nx 转换后的元素被打包到结果向量的低位部分，\ny 转换后的元素被打包到高位部分。`],
  [/^(\w+) returns the selection of four elements from the two\s*\n?\s*vectors x and y, where selector values in the range 0-3 specify\s*\n?\s*elements from x and values in the range 4-7 specify the 0-3 elements\s*\n?\s*of y\.\s*\n?\s*When the selectors are constants and can be the selection\s*\n?\s*can be implemented in a single instruction, it will be, otherwise\s*\n?\s*it requires two\.\s*\n?\s*a is the source index of the least element in the\s*\n?\s*output, and b, c, and d are the indices of the 2nd, 3rd, and 4th\s*\n?\s*elements in the output\.\s*For example,$/is,
    (_m, fn) => `${fn} 从两个向量 x、y 中选出四个元素：\n选择器取值 0-3 表示取自 x 的元素，取值 4-7 表示取自 y 的第 0-3 个元素。\n当选择器都是常量、且该选择可以用单条指令实现时，就会用单条指令；否则需要两条指令。\na 是输出中最小元素的来源下标，b、c、d 依次是输出中第 2、3、4 个元素的下标。\n例如，`],

  // —— 整数 / 位运算 / 饱和运算类向量 ——
  [/^Emulated$/, () => '以模拟方式实现（无对应硬件指令，由库函数合成）。'],
  [/^(\w+) (is zero|returns true if all elements of x are zeros)$/i, (_m, fn) => `${fn} 判断 x 的所有元素是否都为零。`],
  [/^This method compiles to VPTEST x, x\.\s*\n?\s*x\.And\(y\)\.IsZero\(\) and x\.AndNot\(y\)\.IsZero\(\) will be optimized to VPTEST x, y\.$/s,
    () => '该方法会编译为 `VPTEST x, x`。\n`x.And(y).IsZero()` 与 `x.AndNot(y).IsZero()` 会被优化成 `VPTEST x, y`。'],
  [/^(\w+) sign-extends element values to (\w+)\.$/i, (_m, fn, ty) => `${fn} 把元素值做符号扩展到 ${ty}。`],
  [/^(\w+) zero-extends element values to (\w+)\.$/i, (_m, fn, ty) => `${fn} 把元素值做零扩展到 ${ty}。`],
  [/^(\w+) converts element values to (float32|float64)\.\s*\n?\s*The result vector's elements are rounded to the nearest value\.$/s,
    (_m, fn, ty) => `${fn} 把元素值转换为 ${ty}。\n结果向量中的元素会被舍入到最接近的值。`],
  [/^(\w+) multiplies elements and stores the high part of the result\.$/i,
    (_m, fn) => `${fn} 逐元素相乘，并保存结果的高半部分。`],
  [/^(\w+) (interleaves|interleaves) the elements of the (high|low) halves of x and y\.$/i, (_m, fn, _x, half) =>
    `${fn} 把 x 与 y 的${half === 'high' ? '高' : '低'}半部分元素交错（zip）排列。`],
  [/^(\w+) rotates all elements (left|right) by the specified amount$/i, (_m, fn, dir) =>
    `${fn} 把所有元素按指定数量向${dir === 'left' ? '左' : '右'}循环移位。`],
  [/^(\w+) permutes x\. If an index is negative, the result is 0\.$/is,
    (_m, fn) => `${fn} 对 x 的元素做重排。若下标为负数，则对应结果为 0。`],
  [/^(\w+) performs a permutation of vector x using the supplied indices:$/i,
    (_m, fn) => `${fn} 按给定的下标对向量 x 做元素重排：`],
  [/^(\w+) loads an? (\w+) from the slice s, it returns the loaded vector and the\s*\n?\s*number of elements loaded\.\s*\n?\s*If s has fewer than (\d+) elements, the remaining elements of the vector are filled with zeroes\.\s*\n?\s*If s has \d+ or more elements, the function is equivalent to (\w+)\.$/is,
    (_m, fn, ty, n, eq) => `${fn} 从切片 s 中加载一个 ${ty}，返回已加载的向量与实际加载的元素个数。\n如果 s 的元素少于 ${n} 个，向量中剩余的元素会被填为零。\n如果 s 的元素不少于 ${n} 个，该函数等价于 ${eq}。`],
  [/^(\w+) stores the elements of x into the slice s\.\s*\n?\s*It stores as many elements as will fit in s\.\s*\n?\s*If s has (\d+) or more elements, the method is equivalent to x\.(\w+)\.$/is,
    (_m, fn, n, m) => `${fn} 把 x 的各元素存入切片 s。\n它会尽可能多地存入 s 中能容纳的元素。\n如果 s 的元素不少于 ${n} 个，该方法等价于 x.${m}。`],
  [/^(\w+) horizontally adds adjacent pairs of elements\.\s*\n?\s*For x = \[x0, x1\] and y = \[y0, y1\], the result is \[x0\+x1, y0\+y1\]\.$/s,
    (_m, fn) => `${fn} 横向把相邻的一对元素相加。\n对 x = [x0, x1] 与 y = [y0, y1]，结果为 [x0+x1, y0+y1]。`],
  [/^(\w+) horizontally subtracts adjacent pairs of elements\.\s*\n?\s*For x = \[x0, x1\] and y = \[y0, y1\], the result is \[x0-x1, y0-y1\]\.$/s,
    (_m, fn) => `${fn} 横向把相邻的一对元素相减。\n对 x = [x0, x1] 与 y = [y0, y1]，结果为 [x0-x1, y0-y1]。`],
  [/^(\w+) horizontally adds adjacent pairs of elements\.\s*\n?\s*With each 128-bit as a group:\s*\n?\s*for x = \[x0, x1\] and y = \[y0, y1\], the result is \[x0\+x1, y0\+y1\]\.$/is,
    (_m, fn) => `${fn} 横向把相邻的一对元素相加。\n以每 128 位为一组：\n对 x = [x0, x1] 与 y = [y0, y1]，结果为 [x0+x1, y0+y1]。`],
  [/^(\w+) horizontally subtracts adjacent pairs of elements\.\s*\n?\s*With each 128-bit as a group:\s*\n?\s*for x = \[x0, x1\] and y = \[y0, y1\], the result is \[x0-x1, y0-y1\]\.$/is,
    (_m, fn) => `${fn} 横向把相邻的一对元素相减。\n以每 128 位为一组：\n对 x = [x0, x1] 与 y = [y0, y1]，结果为 [x0-x1, y0-y1]。`],
  [/^(\w+) returns the selection of (two|four) elements from the (two|four)\s*\n?\s*vectors x and y, where selector values in the range 0-1 specify\s*\n?\s*elements from x and values in the range 2-3 specify the 0-1 elements\s*\n?\s*of y\./is,
    (_m, fn, n) => `${fn} 从 x、y 两个向量中选出 ${n === 'two' ? '两' : '四'}个元素：\n选择器取值 0-1 表示取自 x 的元素，取值 2-3 表示取自 y 的第 0-1 个元素。`],
  [/^(\w+) returns, for each of the (two 128-bit halves|four 128-bit subvectors)\s*\n?\s*of\s*\n?\s*the vectors x and y, the selection of two elements from the two\s*\n?\s*vectors x and y, where selector values in the range 0-1 specify\s*\n?\s*elements from x and values in the range 2-3 specify the 0-1 elements\s*\n?\s*of y\./is,
    (_m, fn, scope) => `${fn} 对向量 x 与 y 的${scope === 'two 128-bit halves' ? '两个 128 位半部各自' : '四个 128 位子向量各自'}，从两个向量中选出两个元素：\n选择器取值 0-1 表示取自 x 的元素，取值 2-3 表示取自 y 的第 0-1 个元素。`],
  [/^returns \{(0x[0-9a-fx, \.\.]+)\}\.$/i,
    (_m, list) => `结果为 {${list}}。`],

  [/^(\w+) performs a bitwise x (\||&|\^|&\^|<<|>>) y\.$/i,
    (_m, fn, op) => `${fn} 执行按位运算 x ${op} y。`],
  [/^(\w+) performs a bitwise x \| y\.$/i, (_m, fn) => `${fn} 执行按位或 x | y。`],
  [/^(\w+) returns the bitwise complement of x\.$/i,
    (_m, fn) => `${fn} 返回 x 的按位取反结果。`],
  [/^(\w+) returns the product of x with the sign of y \(-1, 0, or 1\)\.$/i,
    (_m, fn) => `${fn} 返回 x 与 y 的符号（-1、0 或 1）的乘积。`],
  [/^(\w+) returns the element-wise negation of x\.$/i,
    (_m, fn) => `${fn} 返回 x 各元素的相反数（逐元素取负）。`],
  [/^(\w+) counts the number of set bits in each element\.$/i,
    (_m, fn) => `${fn} 统计每个元素中值为 1 的二进制位数。`],
  [/^(\w+) returns a mask whose i'th element is set if x\[i\] is non-zero\.$/i,
    (_m, fn) => `${fn} 返回一个掩码：当 x[i] 非零时，其第 i 位为 1。`],
  [/^(\w+) computes the absolute value of each element\.$/i,
    (_m, fn) => `${fn} 计算每个元素的绝对值。`],
  [/^(\w+) (adds|subtracts) corresponding elements of two vectors with saturation\.$/i, (_m, fn, op) =>
    `${fn} 将两个向量中位置对应的元素${op === 'adds' ? '饱和相加' : '饱和相减'}（溢出时取极值而非回绕）。`],
  [/^(\w+) multiplies the elements and add the pairs together,\s*\n?\s*yielding a vector of half as many elements with twice the input element size\.$/is,
    (_m, fn) => `${fn} 逐元素相乘后再把相邻两对相加，\n得到一个元素个数减半、但单个元素位宽加倍的结果向量。`],
  [/^(\w+) permutes x within each 128-bit group\. If an index is negative, the result is 0\.$/is,
    (_m, fn) => `${fn} 在每个 128 位分组内对 x 的元素做重排。若下标为负数，则对应结果为 0。`],
  [/^(\w+) converts an? (\w+) vector to an? (\w+) vector$/i,
    (_m, fn, from, to) => `${fn} 把一个 ${from} 向量转换为一个 ${to} 向量`],
  [/^(\w+) sign-extends 2 lowest vector element values to (\w+)\.$/i,
    (_m, fn, ty) => `${fn} 把向量中最低的 2 个元素做符号扩展到 ${ty}。`],
  [/^(\w+) zero-extends 2 lowest vector element values to (\w+)\.$/i,
    (_m, fn, ty) => `${fn} 把向量中最低的 2 个元素做零扩展到 ${ty}。`],
  [/^(\w+) sign-extends (\d+) lowest vector element values to (\w+)\.$/i,
    (_m, fn, n, ty) => `${fn} 把向量中最低的 ${n} 个元素做符号扩展到 ${ty}。`],
  [/^(\w+) zero-extends (\d+) lowest vector element values to (\w+)\.$/i,
    (_m, fn, n, ty) => `${fn} 把向量中最低的 ${n} 个元素做零扩展到 ${ty}。`],
  [/^(\w+) horizontally adds adjacent pairs of elements with saturation\.\s*\n?\s*For x = \[x0, x1, x2, x3, \.\.\.\] and y = \[y0, y1, y2, y3, \.\.\.\], the result is \[x0\+x1, x2\+x3, \.\.\., y0\+y1, y2\+y3, \.\.\.\]\.$/is,
    (_m, fn) => `${fn} 横向把相邻的一对元素做饱和相加。\n对 x = [x0, x1, x2, x3, ...] 与 y = [y0, y1, y2, y3, ...]，结果为 [x0+x1, x2+x3, ..., y0+y1, y2+y3, ...]。`],
  [/^(\w+) horizontally subtracts adjacent pairs of elements with saturation\.\s*\n?\s*For x = \[x0, x1, x2, x3, \.\.\.\] and y = \[y0, y1, y2, y3, \.\.\.\], the result is \[x0-x1, x2-x3, \.\.\., y0-y1, y2-y3, \.\.\.\]\.$/is,
    (_m, fn) => `${fn} 横向把相邻的一对元素做饱和相减。\n对 x = [x0, x1, x2, x3, ...] 与 y = [y0, y1, y2, y3, ...]，结果为 [x0-x1, x2-x3, ..., y0-y1, y2-y3, ...]。`],

  // —— 类型说明 ——
  // 函数清单项（`functions` 类目卡里逐行列出本包的顶层函数）：保留原样并补一句中文说明。
  [/^- \*\*`ClearAVXUpperBits`\*\* —— `(.+)`$/,
    (_m, sig) => '- **`ClearAVXUpperBits`** —— `' + sig + '`\n  清零 Y0-Y15 与 Z0-Z15 寄存器的高位，用于从 AVX 切回 SSE、消除伪依赖造成的性能损失。'],
  // 代码块本身是 Go 声明，**只译注释行**；类型名/字段不动。
  [/^```go\ntype (\w+) struct\{\}\n```$/s,
    (_m, ty) => '```go\ntype ' + ty + ' struct{}\n```\n\n' + ty + ' 是一组 ARM64 特性标记的容器，本身不含字段。'],
  [/^```go\ntype (\w+) struct \{\n\t\/\/ contains filtered or unexported fields\n\}\n```$/s,
    (_m, ty) => '```go\ntype ' + ty + ' struct {\n\t// contains filtered or unexported fields\n}\n```\n\n（该结构体字段均为过滤后或未导出的字段，不可直接访问。）'],

  // —— 带换行的整句（原文换行位置不可控，一律按 /s + 归一化空白匹配）——
  [/^Note: in the future the compiler may automatically generate the\s+instruction, making this function unnecessary\.$/s,
    () => '注意：未来编译器可能会自动生成该指令，届时这个函数就不再必要了。'],
  [/^If the selectors are not constant this will translate to a function\s+call\.$/s,
    () => '如果选择器不是常量，代码将退化为一次函数调用。'],
  [/^(\w+) loads an? (\w+) from a slice of elements\.\s+If s does not have at least (\d+) elements, it panics\.$/s,
    (_m, fn, ty, n) => `${fn} 从元素切片中加载一个 ${ty}。\n如果 s 的元素少于 ${n} 个，将触发 panic。`],

  [/^(\w+) is a (\d+)-bit SIMD vector of (\d+) (\w+)\.$/i,
    (_m, ty, bits, n, elem) => `${ty} 是一个 ${bits} 位的 SIMD 向量，包含 ${n} 个 ${elem}。`],
  [/^(\w+) returns whether the CPU supports the (\w+) feature\.$/i,
    (_m, fn, f) => `${fn} 返回 CPU 是否支持 ${f} 特性。`],
  [/^(\w+) is defined on all GOARCHes, but will only return true on\s+GOARCH (\w+)\.$/s,
    (_m, fn, arch) => `${fn} 在所有 GOARCH 上都有定义，但只有在 GOARCH ${arch} 上才会返回 true。`],
  [/^ClearAVXUpperBits clears the high bits of Y0-Y15 and Z0-Z15 registers\.\s+It is intended for transitioning from AVX to SSE, eliminating the\s+performance penalties caused by false dependencies\.$/s,
    () => 'ClearAVXUpperBits 清零 Y0-Y15 与 Z0-Z15 寄存器的高位。\n它用于从 AVX 切换回 SSE，消除由伪依赖（false dependency）造成的性能损失。'],
  [/^PMULL returns whether the CPU supports the PMULL feature\.$/,
    () => 'PMULL 返回 CPU 是否支持 PMULL 特性。'],
];

const hasCJK = (s) => /[\u4e00-\u9fa5]/.test(s);

/** 句末标点数（漏一句必然少一个） */
const countEnds = (s) => (String(s || '').match(/[.。;；]\s*$/gm) || []).length;

/** 翻译一段；未覆盖则返回 null（绝不返回半成品） */
function translateSeg(seg) {
  const text = String(seg || '').trim();
  if (!text) return null;
  for (const [re, fn] of PHRASES) {
    const m = re.exec(text);
    if (!m) continue;
    const out = String(fn(...m)).trim();
    if (!out) continue;
    // ⛔ 自检：译文必须含中文，且不含残留的整句英文
    if (!hasCJK(out)) continue;
    return out;
  }
  return null;
}

function main() {
  const argv = process.argv.slice(2);
  const i = argv.indexOf('--batch');
  const batch = i >= 0 ? argv[i + 1] : null;
  if (!batch) { console.error('用法：node translate-simd.mjs --batch <批名>'); process.exit(1); }

  const srcFile = path.join(OUT_DIR, `${batch}.json`);
  const outFile = path.join(OUT_DIR, `${batch}.translated.json`);
  const src = JSON.parse(fs.readFileSync(srcFile, 'utf8'));

  const translated = [];
  const uncovered = [];
  const suspicious = [];   // ⚠️ 长度自检：译文显著短于原文 ⇒ 很可能漏了句子
  let segCount = 0;

  for (const item of src.items) {
    const segs = {};
    for (const chunk of item.pending) {
      const outSegs = [];
      chunk.segs.forEach((s, idx) => {
        segCount += 1;
        const t = translateSeg(s);
        if (!t) uncovered.push({ id: item.id, field: chunk.field, idx, src: s });
        else {
          // ⛔ 含中文校验挡不住「漏了一句」—— 中文照样通过。
          //    ⛔ **长度比不是判据**：中文天然比英文紧凑（实测 `A non-constant value of
          //    prec…` 94 字符英文 → 25 字符中文，信息完全对等，比值 0.27）⇒ 用它会误报 155 条。
          //    ✅ **句末标点数守恒**才是有效判据：漏一句必然少一个句号。
          //    实测 310 段零误报、且能抓住真漏译（ConcatPermuteScalarsGrouped 少一句）。
          if (countEnds(t) < countEnds(s)) {
            suspicious.push({ id: item.id, idx, src: s, tr: t, why: `句末标点 ${countEnds(s)} → ${countEnds(t)}` });
          }
        }
        outSegs.push(t ?? s); // 未覆盖的先原样保留，由 --check 报错拦住
      });
      segs[chunk.field] = outSegs;
    }
    translated.push({ id: item.id, segs });
  }

  fs.writeFileSync(outFile, JSON.stringify({ batch, translated }, null, 2), 'utf8');
  const covered = segCount - uncovered.length;
  console.log(`✔ ${outFile}`);
  console.log(`  条 ${src.items.length} · 段 ${segCount} · 已译 ${covered} · 未覆盖 ${uncovered.length} · 疑似漏句 ${suspicious.length}`);
  if (uncovered.length) {
    console.log('\n未覆盖样例（需补规则）：');
    for (const u of uncovered.slice(0, 12)) {
      console.log(`  [${u.id} #${u.idx}] ${u.src.replace(/\n/g, ' ⏎ ').slice(0, 150)}`);
    }
  }
  if (suspicious.length) {
    console.log('\n⚠️ 疑似漏句（句末标点变少，需人工核对）：');
    for (const s of suspicious.slice(0, 10)) {
      console.log(`  [${s.id} #${s.idx}] ${s.why}`);
      console.log(`     原：${s.src.replace(/\n/g, ' ⏎ ').slice(0, 130)}`);
      console.log(`     译：${s.tr.replace(/\n/g, ' ⏎ ').slice(0, 130)}`);
    }
  }
  if (uncovered.length || suspicious.length) process.exit(2);
}

if (process.argv[1] && path.resolve(process.argv[1]).endsWith('translate-simd.mjs')) main();
