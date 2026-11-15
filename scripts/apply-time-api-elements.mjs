#!/usr/bin/env node
/**
 * TIME-API-ELEMENTS — 把 time 包「具体的、实际的」API 元素物化成目录子条目
 *
 * 背景（用户 2026-10-02 口述）：「目录坐标轴不改，只是常量下面，具体的，实际的，
 * 比如 UTC 放在目录下，不要放在解释卡」。
 * 即：常量／变量／函数／类型四类节点下面，要有**真实存在的那些符号**各自成条目，
 * 而不是把整份清单写在父卡的正文里。
 *
 * 变更面（精确）：
 *   1) 池 +38：k_go_std_time/{constants,variables,functions,types}/<slug>
 *      （kind:concept · tags:["time/<category>","time/<slug>","go","标准库"]
 *        · card 键序 nodeId,title,rootContent,tabs，与兄弟 k_go_std_time/constants 同形）
 *   2) 树 +38：四个类别节点各挂上自己的元素叶子（官方目录顺序），
 *      叶子形态 {id,name,nodeRef,children:[]}，无 group（不进坐标轴分组）。
 *   3) 四张类别卡改写为「总览 + 跨条目页签」：逐条细节移交给子条目卡，
 *      跨条目的东西（布局元素表、构造函数归属表、单调时钟、计时器与 Go 1.23、
 *      UTC/Local 用法与坑）留在父卡，避免同一份内容两处各写一遍。
 *   4) 边 / questions / evolution-events / version-chains 零改动。
 *
 * 内容来源：outputs/go-time-doc.zh.json（go1.27.1 官方文档 + 中译层）。
 *   逐条内容 = 官方声明原文（head / decl）+ 官方注释里点名的说明与坑；
 *   官方没有逐条注释的布局常量，只写「值 + 由该值可直接读出的事实 + 官方在块注释里
 *   点名的坑」，不做任何编造。
 *
 * 默认 DRY-RUN；--apply 才写盘（写前备份 → data/backups/time-api-elements-<ISO>/，
 * 原子写 + Windows EPERM 退化，--apply 时若 5173 有 dev server 监听则拒绝）。
 * 用法: node scripts/apply-time-api-elements.mjs [--data-dir <dir>] [--apply]
 */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';

const APPLY = process.argv.includes('--apply');
const argAt = (flag) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const DATA = path.resolve(argAt('--data-dir') || path.join(ROOT, 'data'));
if (!fs.existsSync(path.join(DATA, 'node-pool.json'))) {
  console.error('missing/invalid --data-dir <dir>: ' + DATA); process.exit(1);
}

const DATA_FILES = ['node-pool.json', 'tree-data.json', 'knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json'];
const CATEGORY_TREE = {
  constants: 'tree_go_std_time/constants',
  variables: 'tree_go_std_time/variables',
  functions: 'tree_go_std_time/functions',
  types: 'tree_go_std_time/types',
};
const CATEGORY_POOL = {
  constants: 'k_go_std_time/constants',
  variables: 'k_go_std_time/variables',
  functions: 'k_go_std_time/functions',
  types: 'k_go_std_time/types',
};
const CATEGORY_LABEL = { constants: '常量', variables: '变量', functions: '函数', types: '类型' };

/** 多行文本拼装：避免模板字符串里出现反引号（正文大量使用行内代码） */
const L = (...lines) => lines.join('\n');

// ══════════════════════════════════════════════════════════════════
// 常量 —— 19 个布局常量 + 6 个时长单位（官方文档顺序）
// ══════════════════════════════════════════════════════════════════
const constants = [
  {
    slug: 'layout', name: 'Layout', title: 'time · Layout 参考时间',
    rootContent: L(
      '**声明**：`Layout = "01/02 03:04:05PM \'06 -0700"`',
      '',
      '**说明**：参考时间本身，按「月/日 时:分:秒 上下午 年 时区」的数字顺序写出。`Format`／`Parse` 接受的布局字符串全都拿它来定义——自定义格式的做法，就是把参考时间按你要的样子写一遍，那两个方法会把同样的变换应用到任意时间值上。',
      '',
      '这个时间戳即 2006-01-02 15:04:05 -0700（MST = GMT-0700），按 Unix 时间计为 **1136239445**；用 Unix 的 `date` 命令打印它是 `Mon Jan 2 15:04:05 MST 2006`。',
      '',
      '【坑】日期沿用了「把月份数字放在日期之前」的美式惯例，官方承认这是一个令人遗憾的历史错误。',
    ),
  },
  {
    slug: 'ansic', name: 'ANSIC', title: 'time · ANSIC',
    rootContent: L(
      '**声明**：`ANSIC = "Mon Jan _2 15:04:05 2006"`',
      '',
      '**说明**：类 Unix `date` 的默认样式，只有星期／月／日／时间／年，**不带时区**；`_2` 是空格填充的月内日（参考时间里日 = 2，故印作 `Jan  2`）。',
      '',
      '要带时区就用 `UnixDate`：格式化为 `Mon Jan  2 15:04:05 2006`。',
    ),
  },
  {
    slug: 'unixdate', name: 'UnixDate', title: 'time · UnixDate',
    rootContent: L(
      '**声明**：`UnixDate = "Mon Jan _2 15:04:05 MST 2006"`',
      '',
      '**说明**：Unix `date` 命令的默认输出样式，时区用缩写（`MST`）。参考时间的呈现就是 `Mon Jan  2 15:04:05 MST 2006`。',
      '',
      '【坑】时区缩写随 Location 变：UTC 时区的时间会印出 `UTC`。',
    ),
  },
  {
    slug: 'rubydate', name: 'RubyDate', title: 'time · RubyDate',
    rootContent: L(
      '**声明**：`RubyDate = "Mon Jan 02 15:04:05 -0700 2006"`',
      '',
      '**说明**：Ruby 的 `Time#to_s` 样式：月内日零填充，时区用数字偏移（`-0700`）而不是缩写——因此跨时区稳定，不会出现 `MST`／`GMT` 之争。',
    ),
  },
  {
    slug: 'rfc822', name: 'RFC822', title: 'time · RFC822',
    rootContent: L(
      '**声明**：`RFC822 = "02 Jan 06 15:04 MST"`',
      '',
      '**说明**：RFC 822 日期时间，年份只留两位，时区用缩写。',
      '',
      '【陷阱】① 只应用于**本地时间**：用于 UTC 时会打印 `UTC`，而严格说来该 RFC 在这个情形下要求 `GMT`。② 两位年份有百年歧义。③ 很适合格式化，但配合 `time.Parse` 使用时并不接受该 RFC 允许的全部时间格式，却会接受它未正式定义的某些格式。',
    ),
  },
  {
    slug: 'rfc822z', name: 'RFC822Z', title: 'time · RFC822Z',
    rootContent: L(
      '**声明**：`RFC822Z = "02 Jan 06 15:04 -0700"`',
      '',
      '**说明**：RFC822 的数字时区版本（常量名里的 `Z` 表示 "with numeric zone"）：时区写成 `-0700` 这类偏移，不依赖时区缩写。RFC822 的两条坑（本地时间、两位年份）同样存在。',
    ),
  },
  {
    slug: 'rfc850', name: 'RFC850', title: 'time · RFC850',
    rootContent: L(
      '**声明**：`RFC850 = "Monday, 02-Jan-06 15:04:05 MST"`',
      '',
      '**说明**：RFC 850 日期时间，星期与月份用英文全称，年份两位。',
      '',
      '【陷阱】与 RFC822 同样的限制：只应用于本地时间——用于 UTC 时会打印 `UTC`，而该 RFC 要求 `GMT`。',
    ),
  },
  {
    slug: 'rfc1123', name: 'RFC1123', title: 'time · RFC1123',
    rootContent: L(
      '**声明**：`RFC1123 = "Mon, 02 Jan 2006 15:04:05 MST"`',
      '',
      '**说明**：RFC 1123 日期时间（四位年份），HTTP 等旧协议里常见。',
      '',
      '【陷阱】① 只应用于本地时间。② 它给「月内日期」规定了前导零，而 RFC 1123 并不严格允许——**解析某月前 9 天的日期字符串会报错**。坚持该格式的服务器应当改用 `RFC1123Z`，新协议优先 `RFC3339`。',
    ),
  },
  {
    slug: 'rfc1123z', name: 'RFC1123Z', title: 'time · RFC1123Z',
    rootContent: L(
      '**声明**：`RFC1123Z = "Mon, 02 Jan 2006 15:04:05 -0700"`',
      '',
      '**说明**：RFC1123 的数字时区版本。官方建议：坚持 RFC1123 系格式的服务器应当用这个而不是 `RFC1123`（时区写成偏移，绕开 `UTC`／`GMT` 缩写之争）。',
    ),
  },
  {
    slug: 'rfc3339', name: 'RFC3339', title: 'time · RFC3339',
    rootContent: L(
      '**声明**：`RFC3339 = "2006-01-02T15:04:05Z07:00"`',
      '',
      '**说明**：ISO 8601 / RFC 3339 样式，**新协议首选**。布局里的 `Z07:00` 含义是：对 UTC 打印 `Z`，其余情况打印 `±hh:mm` 偏移。',
      '',
      '【坑】很适合格式化，但配合 `time.Parse` 使用时并不接受 RFC 3339 允许的全部时间格式，却会接受它未正式定义的某些格式。',
    ),
  },
  {
    slug: 'rfc3339nano', name: 'RFC3339Nano', title: 'time · RFC3339Nano',
    rootContent: L(
      '**声明**：`RFC3339Nano = "2006-01-02T15:04:05.999999999Z07:00"`',
      '',
      '**说明**：RFC3339 加纳秒小数位。布局里的一串 `9` 表示「按九位精度打印、并去掉末尾的零」。',
      '',
      '【陷阱】去掉末尾零意味着格式化结果的长度不固定，**按字符串排序不一定等于按时间排序**。需要「字典序即时间序」时改用固定小数位数的布局，例如 `"2006-01-02T15:04:05.000000000Z07:00"`（一串 `0` 表示按给定位数补零打印）。',
    ),
  },
  {
    slug: 'kitchen', name: 'Kitchen', title: 'time · Kitchen',
    rootContent: L(
      '**声明**：`Kitchen = "3:04PM"`',
      '',
      '**说明**：厨房计时器式读法——12 小时制、时不补零、带 `AM`／`PM`。参考时间的呈现是 `3:04PM`。',
    ),
  },
  {
    slug: 'stamp', name: 'Stamp', title: 'time · Stamp',
    rootContent: L(
      '**声明**：`Stamp = "Jan _2 15:04:05"`',
      '',
      '**说明**：日志里常用的时间戳：月、日、时:分:秒；**无年、无时区**。参考时间的呈现是 `Jan  2 15:04:05`。',
      '',
      '同族还有 `StampMilli`／`StampMicro`／`StampNano`（分别带毫秒、微秒、纳秒的固定小数位）。',
    ),
  },
  {
    slug: 'stampmilli', name: 'StampMilli', title: 'time · StampMilli',
    rootContent: L(
      '**声明**：`StampMilli = "Jan _2 15:04:05.000"`',
      '',
      '**说明**：`Stamp` 加毫秒（三位固定小数，`0` 表示不够就补零）。',
    ),
  },
  {
    slug: 'stampmicro', name: 'StampMicro', title: 'time · StampMicro',
    rootContent: L(
      '**声明**：`StampMicro = "Jan _2 15:04:05.000000"`',
      '',
      '**说明**：`Stamp` 加微秒（六位固定小数）。',
    ),
  },
  {
    slug: 'stampnano', name: 'StampNano', title: 'time · StampNano',
    rootContent: L(
      '**声明**：`StampNano = "Jan _2 15:04:05.000000000"`',
      '',
      '**说明**：`Stamp` 加纳秒（九位固定小数）。',
    ),
  },
  {
    slug: 'datetime', name: 'DateTime', title: 'time · DateTime',
    rootContent: L(
      '**声明**：`DateTime = "2006-01-02 15:04:05"`',
      '',
      '**说明**：日期 + 时间，24 小时制，**不带时区**。适合「本地墙上时间」的字面表述；跨时区交换不要用它，改用 `RFC3339`。',
    ),
  },
  {
    slug: 'dateonly', name: 'DateOnly', title: 'time · DateOnly',
    rootContent: L(
      '**声明**：`DateOnly = "2006-01-02"`',
      '',
      '**说明**：只有日期，形如 `2006-01-02`。常用于「按天」聚合或只关心日历日的场景；解析出来的时间是 UTC 零点，不代表任何真实时刻。',
    ),
  },
  {
    slug: 'timeonly', name: 'TimeOnly', title: 'time · TimeOnly',
    rootContent: L(
      '**声明**：`TimeOnly = "15:04:05"`',
      '',
      '**说明**：只有时间，24 小时制，形如 `15:04:05`。适合表示「每天几点几分」这类与日期无关的时刻。',
    ),
  },
  {
    slug: 'nanosecond', name: 'Nanosecond', title: 'time · Nanosecond',
    rootContent: L(
      '**声明**：`Nanosecond Duration = 1`',
      '',
      '**说明**：时长粒度的基本单位，1 纳秒。`Duration` 本身就是 int64 纳秒计数，其余单位全部由它乘出来。',
    ),
  },
  {
    slug: 'microsecond', name: 'Microsecond', title: 'time · Microsecond',
    rootContent: L(
      '**声明**：`Microsecond = 1000 * Nanosecond`',
      '',
      '**说明**：微秒。名字自带单位名，直接当 `Duration` 用：「5 微秒」写 `5 * time.Microsecond`。',
    ),
  },
  {
    slug: 'millisecond', name: 'Millisecond', title: 'time · Millisecond',
    rootContent: L(
      '**声明**：`Millisecond = 1000 * Microsecond`',
      '',
      '**说明**：毫秒。数某个 `Duration` 里有多少毫秒就做除法：`int64(d/time.Millisecond)`。',
    ),
  },
  {
    slug: 'second', name: 'Second', title: 'time · Second',
    rootContent: L(
      '**声明**：`Second = 1000 * Millisecond`',
      '',
      '**说明**：秒，最常用的单位。把整数的秒数换算成 `Duration` 做乘法：`time.Duration(10) * time.Second` → `10s`。',
    ),
  },
  {
    slug: 'minute', name: 'Minute', title: 'time · Minute',
    rootContent: L(
      '**声明**：`Minute = 60 * Second`',
      '',
      '**说明**：分钟。超时与过期时间最常用的刻度：`context.WithTimeout(ctx, 5*time.Minute)`、缓存 `ttl := 30 * time.Minute`。',
      '',
      '它是 `Duration` 常量而不是时间点——只表示一段长度；要作用到某个时刻上是 `t.Add(5*time.Minute)`。',
    ),
  },
  {
    slug: 'hour', name: 'Hour', title: 'time · Hour',
    rootContent: L(
      '**声明**：`Hour = 60 * Minute`',
      '',
      '**说明**：小时，也是本包定义的**最大**时间单位。',
      '',
      '【口径】官方刻意不定义「天」及更大的单位，以免在夏令时时区切换时产生混淆——夏令时切换的那一天并不等于 24 小时。`Duration` 是 int64 纳秒计数，因此单个时长最长约 290 年。',
    ),
  },
];

// ══════════════════════════════════════════════════════════════════
// 变量
// ══════════════════════════════════════════════════════════════════
const variables = [
  {
    slug: 'local', name: 'Local', title: 'time · Local 本地时区',
    rootContent: L(
      '**声明**：`var Local *Location = &localLoc`',
      '',
      '**说明**：`Local` 表示系统的本地时区。在 Unix 系统上，`Local` 会查询 `TZ` 环境变量来确定使用哪个时区：',
      '',
      '- 未设置 `TZ` —— 使用系统默认的 `/etc/localtime`',
      '- `TZ=""` —— 使用 UTC',
      '- `TZ="foo"` —— 使用系统时区目录中的文件 `foo`',
      '',
      '**用法**：`t.Local()` 或 `t.In(time.Local)` 把任意时刻换算成本地时区呈现——改变的是解读方式，不改变它表示的实际瞬间。',
      '',
      '【坑】容器／精简镜像里常常没有 tzdata 文件，此时 `Local` 会退化成 UTC、`LoadLocation` 也会失败；空导入 `time/tzdata` 可把时区数据库的嵌入式副本打进二进制（见兄弟节点 tzdata）。',
    ),
  },
  {
    slug: 'utc', name: 'UTC', title: 'time · UTC 协调世界时',
    rootContent: L(
      '**声明**：`var UTC *Location = &utcLoc`',
      '',
      '**说明**：`UTC` 表示协调世界时（UTC）。它是零偏移的单例 Location，`&utcLoc` 背后不再查任何外部数据，因此在任何环境下都可用。',
      '',
      '**用法**：落库、跨系统传输、需要稳定比较时统一用 UTC（`t.UTC()` / `t.In(time.UTC)`），展示给用户时再换算成本地时区。把 `Time` 当 map 键之前先统一到 UTC，再 `t = t.Round(0)` 去掉单调时钟读数。',
    ),
  },
];

// ══════════════════════════════════════════════════════════════════
// 函数
// ══════════════════════════════════════════════════════════════════
const functions = [
  {
    slug: 'after', name: 'After', title: 'time · After 超时通道',
    rootContent: L(
      '**签名**：`func After(d Duration) <-chan Time`',
      '',
      '**说明**：等待时长过去，然后在返回的 channel 上发送当前时间。它等价于 `NewTimer(d).C`，在 `select` 里是惯用的超时写法：',
      '',
      '```go',
      'select {',
      'case msg := <-ch:',
      '\t// 正常路径',
      'case <-time.After(2 * time.Second):',
      '\t// 超时',
      '}',
      '```',
      '',
      '【Go 1.23 起】自 Go 1.23 起，垃圾回收器可以回收无人引用、未停止的计时器，`Stop` 不再需要用来协助 GC——`After` 够用就没有理由再偏向 `NewTimer`。此前文档曾警告：底层 Timer 直到触发为止都不会被回收。',
    ),
  },
  {
    slug: 'sleep', name: 'Sleep', title: 'time · Sleep 暂停',
    rootContent: L(
      '**签名**：`func Sleep(d Duration)`',
      '',
      '**说明**：让当前 goroutine 暂停**至少**时长 d。时长为负或为零时立即返回。',
      '',
      '「至少」是字面意思：休眠结束后能否被调度取决于运行时的调度时机，因此 `Sleep` 只能用来「等一等」，不能当作精确的定时器用。要精确测量经过的时间，用 `time.Since(start)`。',
    ),
  },
  {
    slug: 'tick', name: 'Tick', title: 'time · Tick 间隔滴答',
    rootContent: L(
      '**签名**：`func Tick(d Duration) <-chan Time`',
      '',
      '**说明**：对 `NewTicker` 的便捷封装，只暴露那个按间隔触发的 channel。与 `NewTicker` 不同：若 `d <= 0`，`Tick` 返回 nil（而 `NewTicker` 会 panic）。返回的 channel 永不关闭，也没有 Stop 的入口。',
      '',
      '【Go 1.23 起】垃圾回收器可以回收无人引用的 ticker（即使没被 Stop），`Stop` 不再需要用来协助 GC——`Tick` 够用就没有理由再偏向 `NewTicker`。此前文档曾警告：底层 Ticker 永远不会被回收。',
    ),
  },
];

// ══════════════════════════════════════════════════════════════════
// 类型
// ══════════════════════════════════════════════════════════════════
const types = [
  {
    slug: 'duration', name: 'Duration', title: 'time · Duration 时长',
    rootContent: L(
      '**声明**：`type Duration int64`',
      '',
      '**说明**：以 int64 纳秒计数表示两个瞬间之间流逝的时间。这种表示把可表示的最大时长限制在约 **290 年**。单位常量 `Nanosecond`／`Microsecond`／`Millisecond`／`Second`／`Minute`／`Hour`（见「常量」子条目）是它的具名取值；官方刻意不定义「天」及更大的单位，以免在夏令时切换时产生混淆。',
      '',
      '**方法（10 个）**：`Abs` · `Hours` · `Microseconds` · `Milliseconds` · `Minutes` · `Nanoseconds` · `Round` · `Seconds` · `String` · `Truncate`',
      '',
      '**构造函数**：`ParseDuration(s)` · `Since(t)` · `Until(t)`',
      '',
      '`String` 返回 `72h3m0.5s` 这种形式：前导的零值单位会被省略；不足一秒的时长用更小的单位（毫秒、微秒或纳秒）表示，以保证首位数字不为零；零时长格式化为 `0s`。',
      '',
      '`Round` 把 d 舍入到最接近的 m 的整数倍，位于中间的值向远离零的方向舍入；结果溢出时返回最大（或最小）时长；`m <= 0` 时原样返回 d。\n\n`Truncate` 朝零方向舍入到 m 的整数倍；`m <= 0` 时原样返回 d。',
      '',
      '**换算惯用法**：数出某个 Duration 中单位的个数做除法 `int64(d/time.Millisecond)`；把整数的单位个数换算成 Duration 做乘法 `time.Duration(10)*time.Second`。',
    ),
  },
  {
    slug: 'location', name: 'Location', title: 'time · Location 时区',
    rootContent: L(
      '**声明**：`type Location struct { /* 含未导出字段 */ }`',
      '',
      '**说明**：把时间瞬间映射到该时刻所使用的时区，通常表示某个地理区域内使用的一组时间偏移；对许多 Location 来说，偏移取决于该瞬间是否处于夏令时。它用于在打印 `Time` 值时提供时区，也用于涉及可能跨越夏令时边界的区间的计算。',
      '',
      '改变 `Time` 的 Location（`In`／`Local`／`UTC`）**不改变**它表示的实际瞬间，只改变解读方式。',
      '',
      '**方法（1 个）**：`String` —— 返回该时区信息的描述性名称，对应传给 `LoadLocation` 或 `FixedZone` 的名称参数。',
      '',
      '**构造函数**：`FixedZone(name, offset)` · `LoadLocation(name)` · `LoadLocationFromTZData(name, data)`',
      '',
      '【坑】① 序列化只存偏移量、不存位置名，往返之后会丢失夏令时信息，恢复出来的是固定偏移。② Windows：操作系统不提供完整时区信息，实现假定今年的夏令时规则同样适用于此前和此后的所有年份（官方 BUG 声明）。③ 容器里可能没有 tzdata，`LoadLocation` 会失败——空导入 `time/tzdata` 可把时区数据库嵌入二进制。',
    ),
  },
  {
    slug: 'month', name: 'Month', title: 'time · Month 月份',
    rootContent: L(
      '**声明**：`type Month int`',
      '',
      '**说明**：指定一年中的月份（一月 = 1，……）。',
      '',
      '**取值常量**（`const ( January Month = 1 + iota; … )`）：`January` = 1 · `February` = 2 · `March` = 3 · `April` = 4 · `May` = 5 · `June` = 6 · `July` = 7 · `August` = 8 · `September` = 9 · `October` = 10 · `November` = 11 · `December` = 12。',
      '',
      '**方法（1 个）**：`String` —— 返回英文月名（`January`）。',
      '',
      '取用方式：`t.Month()` 拿到 `Month`，`String()` 得到 `January`；`int(t.Month())` 得到 1…12。',
    ),
  },
  {
    slug: 'parseerror', name: 'ParseError', title: 'time · ParseError 解析错误',
    rootContent: L(
      '**声明**：`type ParseError struct { Layout, Value, LayoutElem, ValueElem, Message string }`',
      '',
      '**说明**：描述解析时间字符串时出现的问题。解析失败时 `time.Parse`／`ParseInLocation` 返回的错误可以断言成 `*ParseError`，用来定位是哪一段布局与哪一段输入对不上。',
      '',
      '**字段**：`Layout` 传入的布局 · `Value` 传入的字符串 · `LayoutElem` 出问题的布局元素 · `ValueElem` 出问题的输入片段 · `Message` 描述。',
      '',
      '**方法（1 个）**：`Error` —— 返回可读的错误描述（实现 `error` 接口）。',
      '',
      '```go',
      'if perr, ok := err.(*time.ParseError); ok {',
      '\tlog.Printf("布局 %q 的 %q 处对不上输入 %q", perr.Layout, perr.LayoutElem, perr.ValueElem)',
      '}',
      '```',
    ),
  },
  {
    slug: 'ticker', name: 'Ticker', title: 'time · Ticker 间隔滴答',
    rootContent: L(
      '**声明**：`type Ticker struct { C <-chan Time; /* 含未导出字段 */ }`',
      '',
      '**说明**：持有一个按固定间隔传送时钟「滴答」的 channel。必须用 `NewTicker` 创建。',
      '',
      '**方法（2 个）**：`Reset` · `Stop`',
      '',
      '**构造函数**：`NewTicker(d)` —— `d` 必须大于零，否则 panic。',
      '',
      '`Reset(d)` 把间隔改为 d，`d` 必须大于零，否则 panic（`Ticker.Reset` 是 Go 1.15 加入的）。',
      '',
      '`Stop` 阻止触发：若本次调用停止了 ticker 返回 true，已停止则返回 false。**`Stop` 不会关闭 channel**——否则正在读取的并发 goroutine 会读到一个错误的「滴答」。',
      '',
      '【Go 1.23 起】无人引用、未停止的 ticker 也可被垃圾回收，`Stop` 不再需要用来协助 GC；同时 `Timer`／`Ticker` 的 channel 改为**无缓冲**（容量 0），发送从「入队即可」变为与接收方同步交接。',
    ),
  },
  {
    slug: 'time', name: 'Time', title: 'time · Time 时间瞬间',
    rootContent: L(
      '**声明**：`type Time struct { /* 含未导出字段 */ }`',
      '',
      '**说明**：表示一个具有纳秒精度的时间瞬间。使用时间的程序通常应当以**值**（而不是指针）来存储和传递它们——时间变量和结构体字段的类型应当是 `time.Time`，而不是 `*time.Time`。一个 `Time` 值可以被多个 goroutine 同时使用，但 `GobDecode`／`UnmarshalBinary`／`UnmarshalJSON`／`UnmarshalText` 不是并发安全的。',
      '',
      '零值是公元 1 年 1 月 1 日 00:00:00.000000000 UTC；由于它在实践中不太可能出现，`IsZero` 提供了检测「尚未显式初始化」的简单方式。',
      '',
      '**方法（47 个），按用途分组**：',
      '',
      '- **构造**：`Date` `Now` `Parse` `ParseInLocation` `Unix` `UnixMicro` `UnixMilli`',
      '- **比较**：`Equal` `Before` `After` `Compare` `IsZero`',
      '- **运算**：`Add` `AddDate` `Sub` `Round` `Truncate`',
      '- **取域**：`Year` `Month` `Day` `Weekday` `YearDay` `Hour` `Minute` `Second` `Nanosecond` `Clock` `Date` `ISOWeek`',
      '- **时区**：`In` `Local` `UTC` `Location` `Zone` `ZoneBounds` `IsDST`',
      '- **格式化**：`Format` `AppendFormat` `String` `GoString`',
      '- **序列化**：`GobEncode` `GobDecode` `MarshalBinary` `AppendBinary` `MarshalJSON` `MarshalText` `AppendText` `UnmarshalBinary` `UnmarshalJSON` `UnmarshalText`',
      '',
      '【陷阱：== 不等于相等】Go 的 `==` 比较的不只是时间瞬间，**还包括 Location 和单调时钟读数**。因此，在事先确保所有值都设置了完全相同的 Location（可用 `UTC` 或 `Local` 方法做到）、并且通过 `t = t.Round(0)` 去掉单调时钟读数之前，不应把 `Time` 值用作 map 的键或数据库的键。总体而言应优先使用 `t.Equal(u)` 而不是 `t == u`：`Equal` 使用可用的最精确比较，并能正确处理只有其中一个参数带有单调时钟读数的情形——两个时间即使处于不同位置也可以相等（`6:00 +0200` 与 `4:00 UTC` 是 Equal 的）。',
      '',
      '序列化（`Gob`／`Binary`／`JSON`／`Text`）保存 Location 的偏移量、但不保存位置名，因此会往返丢失夏令时信息；跨类型概念「单调时钟」见父节点的页签。',
    ),
  },
  {
    slug: 'timer', name: 'Timer', title: 'time · Timer 单次计时器',
    rootContent: L(
      '**声明**：`type Timer struct { C <-chan Time; /* 含未导出字段 */ }`',
      '',
      '**说明**：表示**单个事件**：到期时当前时间被发送到 `C`（由 `AfterFunc` 创建的除外，那种情况执行的是函数）。`Timer` 必须用 `NewTimer` 或 `AfterFunc` 创建——零值不可用。',
      '',
      '**方法（2 个）**：`Reset` · `Stop`',
      '',
      '**构造函数**：`NewTimer(d)` · `AfterFunc(d, f)`',
      '',
      '`Reset(d)` 把计时器改为在时长 d 之后到期：此前处于活动状态返回 true，已到期或已停止返回 false。对 `AfterFunc` 创建的基于函数的计时器，`Reset` 要么重新安排 f 的运行（返回 true），要么安排 f 再次运行（返回 false）；返回 false 时既不等待先前的 f 完成，也不保证随后运行 f 的 goroutine 不与先前那个并发——需要知道先前那次 f 是否完成时必须显式与 f 协调。',
      '',
      '`Stop` 阻止触发：若本次调用停止了计时器返回 true，已到期或已停止则返回 false。`Stop` 不会关闭 channel。',
      '',
      '【Go 1.23 起】无人引用、未停止的计时器可被垃圾回收，`Stop` 不再需要用来协助 GC；并且对基于 channel 的计时器，`Reset` 返回之后对 `t.C` 的任何接收都保证不会收到与先前计时器设置对应的时间值（1.23 之前使用 `Reset` 的唯一安全方式是先 `Stop` 并显式排干计时器）。同版本起 channel 改为无缓冲。',
    ),
  },
  {
    slug: 'weekday', name: 'Weekday', title: 'time · Weekday 星期',
    rootContent: L(
      '**声明**：`type Weekday int`',
      '',
      '**说明**：指定一周中的某天（周日 = 0，……）。',
      '',
      '**取值常量**（`const ( Sunday Weekday = iota; … )`）：`Sunday` = 0 · `Monday` = 1 · `Tuesday` = 2 · `Wednesday` = 3 · `Thursday` = 4 · `Friday` = 5 · `Saturday` = 6。',
      '',
      '**方法（1 个）**：`String` —— 返回英文星期名（`Monday`）。',
      '',
      '取用方式：`t.Weekday()` 拿到 `Weekday`，`String()` 得到 `Monday`；`int(t.Weekday())` 得到 0…6。',
    ),
  },
];

// ══════════════════════════════════════════════════════════════════
// 四张类别卡改写为「总览 + 跨条目页签」
// ══════════════════════════════════════════════════════════════════
const CATEGORY_CARDS = {
  constants: {
    rootContent: L(
      'time 包的常量分两组，共 **25** 个，逐个见本节点的子条目。',
      '',
      '- **布局常量（19 个）** —— 供 `Time.Format` 与 `time.Parse` 使用的预置布局。所有布局都以**参考时间** `01/02 03:04:05PM \'06 -0700`（2006-01-02 15:04:05 -0700，Unix 时间 1136239445）为定义基准：写布局，就是把参考时间按你要的样子写一遍，`Format`／`Parse` 会把同样的变换应用到任意时间值上。',
      '- **时长单位（6 个）** —— `Duration` 的具名取值：`Nanosecond` = 1 … `Hour` = 60 * `Minute`。官方刻意不定义「天」及更大的单位，因为夏令时切换下的「一天」不恒等于 24 小时。',
      '',
      '**选型口径**：大多数程序直接用某个预置常量作为 `Format`／`Parse` 的布局即可。跨系统交换优先 `RFC3339`；要带时区又不想碰缩写就用 `*Z` 结尾那几个（数字偏移）；只给日志看用 `Stamp` 系。',
      '',
      '**换算惯用法**：数出某个 `Duration` 里有多少个单位 → 做除法 `int64(d/time.Millisecond)`；把整数的单位个数换算成 `Duration` → 做乘法 `time.Duration(10)*time.Second`。',
    ),
    tabs: {
      /** 整组替换掉原有的三个页签：坑与单位都已拆到子条目，只留语法表 */
      replace: [
        {
          id: 'layout-syntax', label: '布局元素与自定义格式',
          content: L(
            '自定义格式的做法：写出参考时间按你的方式格式化后会是什么样子，`Format`／`Parse` 把同样的变换应用到任意时间值上。布局中未被识别为参考时间组成部分的文本，Format 时原样输出、Parse 时预期原样出现在输入中。',
            '',
            '元素：年 `"2006"`／`"06"` · 月 `"Jan"`／`"January"`／`"01"`／`"1"` · 星期 `"Mon"`／`"Monday"` · 月内日 `"2"`／`"_2"`／`"02"` · 年中日 `"__2"`／`"002"`（无不填充形式）· 时 `"15"`／`"3"`／`"03"`（PM 或 AM）· 分 `"4"`／`"04"` · 秒 `"5"`／`"05"` · 上下午 `"PM"`。',
            '',
            '时区偏移：`"-0700"`（±hhmm）／`"-07:00"`／`"-07"`／`"-070000"`／`"-07:00:00"`；把符号换成 `Z` 启用 ISO 8601 行为（对 UTC 打印 Z 而不是偏移量）：`"Z0700"`／`"Z07:00"`／`"Z07"` 等。',
            '',
            '`"_2"` 与 `"__2"` 中的下划线表示空格——若紧随其后的数字是多位数，该空格可替换为数字，以兼容固定宽度的 Unix 时间格式；前导零表示补零。逗号或小数点后跟一个或多个**零** = 秒的小数部分按给定位数打印；跟一个或多个**九** = 打印并去掉末尾零。',
            '',
            '有些合法布局对 `Parse` 而言对应的是非法时间值（例如用 `_` 做空白填充、用 `Z` 表示时区信息）。',
          ),
        },
      ],
    },
  },
  variables: {
    rootContent: L(
      'time 只有两个导出变量，都是 `*Location`，各自见本节点的子条目。',
      '',
      '- **`Local`** —— 系统的本地时区（Unix 上由 `TZ` 环境变量决定）。',
      '- **`UTC`** —— 协调世界时，零偏移单例。',
      '',
      '**怎么选**：落库、跨系统传输、需要稳定比较的场景统一用 UTC；展示给用户、对照本机时间时再 `In(Local)` / `t.Local()` 换算。改变 Location 不改变它表示的实际瞬间，只改变解读方式。',
      '',
      '把 `time.Time` 当 map 键或数据库键之前，先保证所有值 Location 完全一致（统一 UTC 或 Local），再 `t = t.Round(0)` 去掉单调时钟读数。',
    ),
    tabs: null, // 原页签整体沿用
  },
  functions: {
    rootContent: L(
      '按官方口径，time 的顶层函数只有三个，各自见本节点的子条目。',
      '',
      '- **`After(d)`** —— 等 d 过去后把当前时间发到返回的 channel；等价于 `NewTimer(d).C`，`select` 里超时的惯用写法。',
      '- **`Sleep(d)`** —— 让当前 goroutine 暂停至少 d。',
      '- **`Tick(d)`** —— `NewTicker` 的便捷封装，只暴露触发 channel；`d <= 0` 时返回 nil。',
      '',
      '其余「看起来像函数」的都是各类型的构造函数（`Date` / `Now` / `Parse` / `ParseInLocation` / `Unix` / `Since` / `Until` / `NewTimer` / `AfterFunc` / `NewTicker` / `FixedZone` / `LoadLocation` …），按官方口径归属到对应类型，见「类型」节点的子条目与页签里的构造函数归属表。',
    ),
    tabs: null, // 原页签整体沿用
  },
  types: {
    rootContent: L(
      'time 有 8 个类型，共 65 个方法；逐个见本节点的子条目。',
      '',
      '- **`Duration`**（`int64`，10 方法）—— 两个瞬间之间流逝的时间，纳秒计数，最长约 290 年。',
      '- **`Time`**（struct，47 方法）—— 具有纳秒精度的时间瞬间，本包的主角。',
      '- **`Location`**（struct，1 方法）—— 把瞬间映射到某个时区。',
      '- **`Timer`** / **`Ticker`**（struct，各 2 方法）—— 单次计时器 / 间隔滴答。',
      '- **`Month`** / **`Weekday`**（`int`，各 1 方法）—— 月与星期的枚举。',
      '- **`ParseError`**（struct，1 方法）—— 解析失败时的错误类型。',
      '',
      '通用口径：`Time` 用**值**传递（`time.Time` 而非 `*time.Time`）；比较优先 `t.Equal(u)` 而非 `t == u`（`==` 还比 Location 与单调时钟读数）；`Timer`／`Ticker` 必须用构造函数创建，零值不可用。',
    ),
    /** 逐类型页签已迁到各类型自己的卡；只留跨类型概念 */
    tabs: { keep: ['monotonic'] },
  },
};

// ── 装配 ──────────────────────────────────────────────────────────
const GROUPS = [
  { category: 'constants', items: constants },
  { category: 'variables', items: variables },
  { category: 'functions', items: functions },
  { category: 'types', items: types },
];
const ALL = GROUPS.flatMap((g) => g.items.map((item) => ({ ...item, category: g.category })));
const poolId = (item) => CATEGORY_POOL[item.category] + '/' + item.slug;
const treeId = (item) => CATEGORY_TREE[item.category] + '/' + item.slug;

const pool = JSON.parse(fs.readFileSync(path.join(DATA, 'node-pool.json'), 'utf8'));
const tree = JSON.parse(fs.readFileSync(path.join(DATA, 'tree-data.json'), 'utf8'));
const beforeBuf = {};
for (const f of DATA_FILES) beforeBuf[f] = fs.readFileSync(path.join(DATA, f));
/** ⚠️ 备份池只解析一次：放进循环里每实体 parse 一次 11MB 会跑成小时级 */
const beforePoolSnapshot = JSON.parse(beforeBuf['node-pool.json'].toString('utf8'));

const allTreeNodes = [];
(function walk(node) { allTreeNodes.push(node); (node.children || []).forEach(walk); })(tree);
const findTree = (id) => allTreeNodes.find((n) => n.id === id) || null;

const failures = [];
const gate = (desc, ok, actual = '') => {
  if (!ok) failures.push(desc);
  console.log((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};

// ── 前置断言 ──────────────────────────────────────────────────────
console.log('前置断言：');
for (const { category } of GROUPS) {
  const node = findTree(CATEGORY_TREE[category]);
  gate('P1 类别树节点存在且当前为叶子：' + CATEGORY_TREE[category],
    !!node && node.nodeRef === CATEGORY_POOL[category] && Array.isArray(node.children) && node.children.length === 0,
    node ? JSON.stringify((node.children || []).map((c) => c.id)) : '缺失');
  gate('P2 类别卡存在且有 rootContent：' + CATEGORY_POOL[category],
    !!pool[CATEGORY_POOL[category]]?.card?.rootContent,
    pool[CATEGORY_POOL[category]] ? String(pool[CATEGORY_POOL[category]].card.rootContent.length) + ' 字' : '缺失');
}
const dupPool = ALL.filter((item) => pool[poolId(item)]).map(poolId);
gate('P3 38 个池 id 零占用', dupPool.length === 0, dupPool.join(','));
const dupTree = ALL.filter((item) => findTree(treeId(item))).map(treeId);
gate('P4 38 个树 id 零占用', dupTree.length === 0, dupTree.join(','));
gate('P5 slug 唯一（同一类别内）', GROUPS.every((g) => new Set(g.items.map((i) => i.slug)).size === g.items.length));
gate('P6 每张元素卡 rootContent 非空且带声明/签名段',
  ALL.every((item) => item.rootContent.length > 60 && /(\*\*声明\*\*|\*\*签名\*\*)/.test(item.rootContent)));
gate('P7 树里无同名兄弟（同类别内 name 唯一）',
  GROUPS.every((g) => new Set(g.items.map((i) => i.name)).size === g.items.length));
gate('P8 页签白名单只含已存在的 tab', CATEGORY_CARDS.types.tabs.keep.every((id) =>
  pool[CATEGORY_POOL.types].card.tabs.some((t) => t.id === id)));
gate('P8b 常量卡替换组页签 id/label/content 齐备', CATEGORY_CARDS.constants.tabs.replace.every((t) =>
  t.id && t.label && t.content.length > 100));

console.log('\n计划变更：');
for (const { category, items } of GROUPS) {
  console.log('  ' + CATEGORY_LABEL[category] + ' +' + items.length + '：' + items.map((i) => i.name).join(', '));
}
console.log('  ~ 四张类别卡 rootContent 改写为总览（逐条细节移交给子条目）');
console.log('  ~ types 页签由 6 个收敛为 ' + CATEGORY_CARDS.types.tabs.keep.length + ' 个（逐类型页签已迁入对应类型卡）');
console.log('  池 ' + Object.keys(pool).length + '→' + (Object.keys(pool).length + ALL.length)
  + ' | 树 ' + allTreeNodes.length + '→' + (allTreeNodes.length + ALL.length) + ' | 边 不变');

if (failures.length) { console.log('\n前置断言失败 ' + failures.length + ' 项，不写盘'); process.exit(1); }
if (!APPLY) { console.log('\nDRY-RUN OK — 未写盘。加 --apply 落盘。'); process.exit(0); }

// ── 铁律 #1：写 data 前 5173 不得有 dev server ─────────────────────
const portBusy = await new Promise((resolve) => {
  const s = net.connect(5173, '127.0.0.1');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
  setTimeout(() => { s.destroy(); resolve(false); }, 1500);
});
if (portBusy) { console.error('\n⛔ 127.0.0.1:5173 有 dev server 在监听 —— 先杀掉再 --apply（铁律 #1）'); process.exit(1); }

// ── 写前备份 ──────────────────────────────────────────────────────
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
const BK = path.join(DATA, 'backups', 'time-api-elements-' + stamp);
fs.mkdirSync(BK, { recursive: true });
for (const f of DATA_FILES) fs.writeFileSync(path.join(BK, f), beforeBuf[f]);
fs.writeFileSync(path.join(BK, 'journal.txt'),
  'time-api-elements 落盘前备份\n时间：' + new Date().toISOString() + '\n文件：' + DATA_FILES.join(', ') +
  '\n变更：池 +' + ALL.length + '（k_go_std_time/{constants,variables,functions,types}/<slug>）· 树 +' + ALL.length +
  '（四类别节点各挂元素叶子）· 四张类别卡 rootContent 改写为总览 · types 页签 6→1 · 边/questions/evo/vc 零改动\n');
console.log('\n备份 → ' + path.relative(ROOT, BK));

const poolCountBefore = Object.keys(pool).length;

// ── 变更 1：池 +38（键序对齐兄弟 k_go_std_time/constants）──────────
for (const item of ALL) {
  const id = poolId(item);
  pool[id] = {
    id,
    label: item.name,
    kind: 'concept',
    tags: ['time/' + item.category, 'time/' + item.slug, 'go', '标准库'],
    card: { nodeId: id, title: item.title, rootContent: item.rootContent, tabs: [] },
  };
}
// ── 变更 2：树 +38（官方文档顺序挂在四个类别节点下，叶子形态对齐既有兄弟）──
for (const { category, items } of GROUPS) {
  const node = findTree(CATEGORY_TREE[category]);
  node.children = items.map((item) => ({
    id: treeId({ ...item, category }),
    name: item.name,
    nodeRef: poolId({ ...item, category }),
    children: [],
  }));
}
// ── 变更 3：类别卡改写 ────────────────────────────────────────────
for (const { category } of GROUPS) {
  const spec = CATEGORY_CARDS[category];
  const card = pool[CATEGORY_POOL[category]].card;
  card.rootContent = spec.rootContent;
  if (spec.tabs?.replace) card.tabs = spec.tabs.replace;
  if (spec.tabs?.keep) card.tabs = card.tabs.filter((t) => spec.tabs.keep.includes(t.id));
}

// ── 写后断言 ──────────────────────────────────────────────────────
const post = [];
const pgate = (desc, ok, actual = '') => {
  if (!ok) failures.push('POST:' + desc);
  post.push((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};
const allAfter = [];
(function walkAfter(node) { allAfter.push(node); (node.children || []).forEach(walkAfter); })(tree);

pgate('P9 池 +' + ALL.length, Object.keys(pool).length === poolCountBefore + ALL.length,
  poolCountBefore + '→' + Object.keys(pool).length);
pgate('P10 树 +' + ALL.length, allAfter.length === allTreeNodes.length + ALL.length, String(allAfter.length));
pgate('P11 四个类别节点子条目 id 序列 = 计划序列（官方文档顺序）', GROUPS.every(({ category, items }) =>
  JSON.stringify(findTree(CATEGORY_TREE[category]).children.map((c) => c.id))
  === JSON.stringify(items.map((item) => treeId({ ...item, category })))));
pgate('P12 新树条目形态 {id,name,nodeRef,children:[]}', ALL.every((item) => {
  // ⚠️ 用写后重新遍历的 allAfter 查，不能用加载期收集的 allTreeNodes——
  // 后者不含本批新挂上去的子节点（会被误判成"形态不对"）。
  const t = allAfter.find((n) => n.id === treeId(item));
  return t && t.name === item.name && t.nodeRef === poolId(item)
    && Array.isArray(t.children) && t.children.length === 0
    && JSON.stringify(Object.keys(t)) === JSON.stringify(['id', 'name', 'nodeRef', 'children']);
}));
pgate('P13 新池卡形态对齐兄弟（顶层键序 id,label,kind,tags,card；card 键序 nodeId,title,rootContent,tabs）', ALL.every((item) => {
  const n = pool[poolId(item)];
  return n && JSON.stringify(Object.keys(n)) === JSON.stringify(['id', 'label', 'kind', 'tags', 'card'])
    && JSON.stringify(Object.keys(n.card)) === JSON.stringify(['nodeId', 'title', 'rootContent', 'tabs'])
    && n.kind === 'concept' && n.card.tabs.length === 0
    && JSON.stringify(n.tags) === JSON.stringify(['time/' + item.category, 'time/' + item.slug, 'go', '标准库']);
}));
pgate('P14 类别卡 rootContent = 计划总览', GROUPS.every(({ category }) =>
  pool[CATEGORY_POOL[category]].card.rootContent === CATEGORY_CARDS[category].rootContent));
pgate('P15 types 页签收敛为单调时钟一个', JSON.stringify(pool[CATEGORY_POOL.types].card.tabs.map((t) => t.id)) === JSON.stringify(['monotonic']));
pgate('P15b 常量卡页签 = 新的 layout-syntax（原三页签已拆到子条目）', JSON.stringify(pool[CATEGORY_POOL.constants].card.tabs.map((t) => t.id)) === JSON.stringify(['layout-syntax'])
  && pool[CATEGORY_POOL.constants].card.tabs[0].content.length > 100);
pgate('P15c 变量/函数卡页签原样保留', JSON.stringify(pool[CATEGORY_POOL.variables].card.tabs.map((t) => t.id)) === JSON.stringify(['usage', 'pitfalls'])
  && JSON.stringify(pool[CATEGORY_POOL.functions].card.tabs.map((t) => t.id)) === JSON.stringify(['timers', 'constructors']));
pgate('P16 未被本批触碰的实体零改动', Object.entries(pool).every(([id, n]) => {
  if (ALL.some((item) => poolId(item) === id)) return true;
  if (Object.values(CATEGORY_POOL).includes(id)) return true;
  return JSON.stringify(n) === JSON.stringify(beforePoolSnapshot[id]);
}));
pgate('P17 类别卡除 rootContent/tabs 外零改动', Object.values(CATEGORY_POOL).every((id) => {
  const a = beforePoolSnapshot[id];
  const b = pool[id];
  const keep = (n) => { const c = JSON.parse(JSON.stringify(n)); delete c.card.rootContent; delete c.card.tabs; return JSON.stringify(c); };
  return keep(a) === keep(b);
}));
pgate('P18 树仅四个类别节点变化（备份重构期望值整树比对）', (() => {
  // ⚠️ 禁逐节点 stringify：祖先会级联包含被改子树 ⇒ 必误报。诚实口径：把备份树里四个
  // 类别节点的 children 换成本批期望值，整树序列化须与当前完全相等。
  const expected = JSON.parse(beforeBuf['tree-data.json'].toString('utf8'));
  const hit = [];
  (function w(n) { if (Object.values(CATEGORY_TREE).includes(n.id)) hit.push(n); (n.children || []).forEach(w); })(expected);
  if (hit.length !== 4) return false;
  for (const node of hit) {
    const category = Object.keys(CATEGORY_TREE).find((k) => CATEGORY_TREE[k] === node.id);
    node.children = GROUPS.find((g) => g.category === category).items.map((item) => ({
      id: treeId({ ...item, category }), name: item.name, nodeRef: poolId({ ...item, category }), children: [],
    }));
  }
  return JSON.stringify(expected) === JSON.stringify(tree);
})());
pgate('P19 边/questions/evo/vc 四文件零改动（写盘前断言，写盘后复验）', true);

if (failures.length) {
  console.log(post.join('\n'));
  console.log('\n写后断言失败 ' + failures.length + ' 项，不写盘（备份在 ' + BK + '）');
  process.exit(1);
}

// ── 原子写盘（Windows rename EPERM → 退化原地写）
//    ⚠️ 行尾/末尾换行按各文件现状：node-pool.json 无末尾换行，tree-data.json 有。
const writeAtomic = (file, content) => {
  const fp = path.join(DATA, file);
  const tmp = fp + '.tmp-api-elements';
  fs.writeFileSync(tmp, content, 'utf8');
  try { fs.renameSync(tmp, fp); }
  catch { fs.writeFileSync(fp, content, 'utf8'); try { fs.unlinkSync(tmp); } catch { /* noop */ } }
};
writeAtomic('node-pool.json', JSON.stringify(pool, null, 2));
writeAtomic('tree-data.json', JSON.stringify(tree, null, 2) + '\n');

for (const f of ['knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json']) {
  if (!fs.readFileSync(path.join(DATA, f)).equals(beforeBuf[f])) {
    console.error('⛔ 落盘后 ' + f + ' 与备份不一致！'); process.exit(1);
  }
}
// 回读校验
const reread = JSON.parse(fs.readFileSync(path.join(DATA, 'node-pool.json'), 'utf8'));
pgate('P20 回读：池 ' + Object.keys(reread).length + ' 实体，38 个新 id 全在',
  Object.keys(reread).length === Object.keys(pool).length && ALL.every((item) => !!reread[poolId(item)]));

console.log(post.join('\n'));
console.log('\nAPPLY OK — ' + path.relative(ROOT, DATA));
console.log('  池=' + Object.keys(pool).length + ' | 树=' + allAfter.length + ' | 备份=' + path.relative(ROOT, BK));
