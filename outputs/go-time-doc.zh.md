# Go `time` 包文档（中文）

> **页面依据**：[pkg.go.dev/time](https://pkg.go.dev/time)　·　**内容源**：本机 `go doc -all time`（go1.25.1 windows/amd64）与源码示例
> 示例真源：`$(go env GOROOT)/src/time`　·　示例数：**46**（39 个数带 `Output` 会被 `go test` 实测）　·　导出日期：2026-10-01
> **API 核对**：页面 Index 的 94 个导出符号与本机逐条比对 → **完全一致**
> **正文语言**：说明文字为 `go doc` **英文原文的中译**（覆盖 171/171 段正文）；英文原文逐条保留在同名 `.json`（字段 `doc`，译文位于 `docZh`），可逐段对照。译文层以「指针 + 英文前缀守卫」比对，原文变动会硬报错，不会静默张冠李戴。

> **阅读约定**：下文代码块均为 Go 源码 / `go doc` 输出的**声明原文** —— 常量是 `const (...)` 块、类型是 `type X struct {...}`、方法是 `func (r X) M(...)`，都按源码形式原样呈现（含其中的英文注释），不是排版错误，也不是漏译。说明文字已按段落重排（`go doc` 原本的 80 列硬换行已合并为自然段）。

## 目录

- [一、包概述](#一包概述)
- [二、API 索引](#二api-索引)
- [三、常量](#三常量)
- [四、包级变量](#四包级变量)
- [五、包级函数](#五包级函数)
- [六、类型](#六类型)
- [七、官方示例](#七官方示例)
- [附：BUG 说明](#附bug-说明)
- [附：源文件与子目录](#附源文件与子目录)

---

## 一、包概述

time 包提供测量与显示时间的功能。

其中的历法计算一律假定使用公历（格里高利历），不考虑闰秒。

### 单调时钟

操作系统同时提供“墙上时钟”（会被时钟同步改动）和“单调时钟”（不会被改动）。一般规则是：墙上时钟用于告知时间，单调时钟用于测量时间。本包没有把 API 拆开，而是让 time.Now 返回的 Time 同时包含墙上时钟读数和单调时钟读数；之后的“告知时间”类操作使用墙上时钟读数，而“测量时间”类操作（具体说来是比较与相减）使用单调时钟读数。

例如，下面这段代码总会算出一个约 20 毫秒的正的耗时，即使在被计时的这段时间里墙上时钟被调整过也是如此：

    start := time.Now()
    ... operation that takes 20 milliseconds ...
    t := time.Now()
    elapsed := t.Sub(start)

其他惯用法，如 time.Since(start)、time.Until(deadline) 和 time.Now().Before(deadline)，同样能抵御墙上时钟被重置的影响。

本节余下部分给出了各操作如何使用单调时钟的精确细节，但要使用本包并不需要理解这些细节。

time.Now 返回的 Time 带有单调时钟读数。若 Time 值 t 带有单调时钟读数，则 t.Add 会把同一时长同时加到墙上时钟读数和单调时钟读数上以计算结果。由于 t.AddDate(y, m, d)、t.Round(d) 和 t.Truncate(d) 都是墙上时间计算，它们总会从结果中去掉任何单调时钟读数。由于 t.In、t.Local 和 t.UTC 的作用在于影响墙上时间的解读方式，它们同样会从结果中去掉单调时钟读数。去掉单调时钟读数的标准做法是 t = t.Round(0)。

若 Time 值 t 和 u 都带有单调时钟读数，则 t.After(u)、t.Before(u)、t.Equal(u)、t.Compare(u) 和 t.Sub(u) 这些操作仅使用单调时钟读数，忽略墙上时钟读数。若 t 或 u 中有一个不带单调时钟读数，这些操作就退回到使用墙上时钟读数。

在某些系统上，计算机进入睡眠时单调时钟会停止。在这样的系统上，t.Sub(u) 可能无法准确反映 t 与 u 之间实际流逝的时间。其他做时间相减的函数与方法同理，例如 Since、Until、Time.Before、Time.After、Time.Add、Time.Equal 和 Time.Compare。有些情况下你可能需要去掉单调时钟读数才能得到准确结果。

由于单调时钟读数在当前进程之外没有意义，t.GobEncode、t.MarshalBinary、t.MarshalJSON 和 t.MarshalText 生成的序列化形式都会省略单调时钟读数，t.Format 也不为它提供格式。类似地，构造函数 time.Date、time.Parse、time.ParseInLocation 和 time.Unix，以及反序列化方法 t.GobDecode、t.UnmarshalBinary、t.UnmarshalJSON 和 t.UnmarshalText，总是创建不带单调时钟读数的时间。

单调时钟读数只存在于 Time 值中。它不属于 Duration 值，也不属于 t.Unix 及其同类方法返回的 Unix 时间。

注意 Go 的 == 运算符比较的不只是时间瞬间，还包括 Location 和单调时钟读数。关于 Time 值的相等性判断，详见 Time 类型的文档。

为便于调试，t.String 的结果在存在单调时钟读数时会把它包含进去。若 t != u 是因为单调时钟读数不同，那么打印 t.String() 和 u.String() 时这个差异会显现出来。

### 计时器精度

计时器精度取决于 Go 运行时、操作系统和底层硬件。在 Unix 上精度约 1ms。在 Windows 1803 及更高版本上精度约 0.5ms。在较旧的 Windows 版本上默认精度约 16ms，但可以用 golang.org/x/sys/windows.TimeBeginPeriod 请求更高的精度。

<details><summary>英文原文</summary>

```text
Package time provides functionality for measuring and displaying time.

The calendrical calculations always assume a Gregorian calendar, with no leap seconds.

# Monotonic Clocks

Operating systems provide both a “wall clock,” which is subject to changes for clock synchronization, and a “monotonic clock,” which is not. The general rule is that the wall clock is for telling time and the monotonic clock is for measuring time. Rather than split the API, in this package the Time returned by time.Now contains both a wall clock reading and a monotonic clock reading; later time-telling operations use the wall clock reading, but later time-measuring operations, specifically comparisons and subtractions, use the monotonic clock reading.

For example, this code always computes a positive elapsed time of approximately 20 milliseconds, even if the wall clock is changed during the operation being timed:

    start := time.Now()
    ... operation that takes 20 milliseconds ...
    t := time.Now()
    elapsed := t.Sub(start)

Other idioms, such as time.Since(start), time.Until(deadline), and time.Now().Before(deadline), are similarly robust against wall clock resets.

The rest of this section gives the precise details of how operations use monotonic clocks, but understanding those details is not required to use this package.

The Time returned by time.Now contains a monotonic clock reading. If Time t has a monotonic clock reading, t.Add adds the same duration to both the wall clock and monotonic clock readings to compute the result. Because t.AddDate(y, m, d), t.Round(d), and t.Truncate(d) are wall time computations, they always strip any monotonic clock reading from their results. Because t.In, t.Local, and t.UTC are used for their effect on the interpretation of the wall time, they also strip any monotonic clock reading from their results. The canonical way to strip a monotonic clock reading is to use t = t.Round(0).

If Times t and u both contain monotonic clock readings, the operations t.After(u), t.Before(u), t.Equal(u), t.Compare(u), and t.Sub(u) are carried out using the monotonic clock readings alone, ignoring the wall clock readings. If either t or u contains no monotonic clock reading, these operations fall back to using the wall clock readings.

On some systems the monotonic clock will stop if the computer goes to sleep. On such a system, t.Sub(u) may not accurately reflect the actual time that passed between t and u. The same applies to other functions and methods that subtract times, such as Since, Until, Time.Before, Time.After, Time.Add, Time.Equal and Time.Compare. In some cases, you may need to strip the monotonic clock to get accurate results.

Because the monotonic clock reading has no meaning outside the current process, the serialized forms generated by t.GobEncode, t.MarshalBinary, t.MarshalJSON, and t.MarshalText omit the monotonic clock reading, and t.Format provides no format for it. Similarly, the constructors time.Date, time.Parse, time.ParseInLocation, and time.Unix, as well as the unmarshalers t.GobDecode, t.UnmarshalBinary. t.UnmarshalJSON, and t.UnmarshalText always create times with no monotonic clock reading.

The monotonic clock reading exists only in Time values. It is not a part of Duration values or the Unix times returned by t.Unix and friends.

Note that the Go == operator compares not just the time instant but also the Location and the monotonic clock reading. See the documentation for the Time type for a discussion of equality testing for Time values.

For debugging, the result of t.String does include the monotonic clock reading if present. If t != u because of different monotonic clock readings, that difference will be visible when printing t.String() and u.String().

# Timer Resolution

Timer resolution varies depending on the Go runtime, the operating system and the underlying hardware. On Unix, the resolution is ~1ms. On Windows version 1803 and newer, the resolution is ~0.5ms. On older Windows versions, the default resolution is ~16ms, but a higher resolution may be requested using golang.org/x/sys/windows.TimeBeginPeriod.
```

</details>

---

## 二、API 索引

### 常量

- `Layout`、`ANSIC`、`UnixDate`、`RubyDate`、`RFC822`、`RFC822Z`、`RFC850`、`RFC1123`、`RFC1123Z`、`RFC3339`、`RFC3339Nano`、`Kitchen`、`Stamp`、`StampMilli`、`StampMicro`、`StampNano`、`DateTime`、`DateOnly`、`TimeOnly`
- `Nanosecond`、`Microsecond`、`Millisecond`、`Second`、`Minute`、`Hour`

### 变量

- `Local`
- `UTC`

### 函数

- [`After`](#after)
- [`Sleep`](#sleep)
- [`Tick`](#tick)

### 类型

- [`Duration`](#type-duration)
  - [`ParseDuration`](#parseduration)　*（构造 / 返回 `Duration` 的包级函数）*
  - [`Since`](#since)　*（构造 / 返回 `Duration` 的包级函数）*
  - [`Until`](#until)　*（构造 / 返回 `Duration` 的包级函数）*
  - [`Duration.Abs`](#duration-abs)
  - [`Duration.Hours`](#duration-hours)
  - [`Duration.Microseconds`](#duration-microseconds)
  - [`Duration.Milliseconds`](#duration-milliseconds)
  - [`Duration.Minutes`](#duration-minutes)
  - [`Duration.Nanoseconds`](#duration-nanoseconds)
  - [`Duration.Round`](#duration-round)
  - [`Duration.Seconds`](#duration-seconds)
  - [`Duration.String`](#duration-string)
  - [`Duration.Truncate`](#duration-truncate)
- [`Location`](#type-location)
  - [`FixedZone`](#fixedzone)　*（构造 / 返回 `Location` 的包级函数）*
  - [`LoadLocation`](#loadlocation)　*（构造 / 返回 `Location` 的包级函数）*
  - [`LoadLocationFromTZData`](#loadlocationfromtzdata)　*（构造 / 返回 `Location` 的包级函数）*
  - [`Location.String`](#location-string)
- [`Month`](#type-month)
  - 相关常量：`January`、`February`、`March`、`April`、`May`、`June`、`July`、`August`、`September`、`October`、`November`、`December`
  - [`Month.String`](#month-string)
- [`ParseError`](#type-parseerror)
  - [`ParseError.Error`](#parseerror-error)
- [`Ticker`](#type-ticker)
  - [`NewTicker`](#newticker)　*（构造 / 返回 `Ticker` 的包级函数）*
  - [`Ticker.Reset`](#ticker-reset)
  - [`Ticker.Stop`](#ticker-stop)
- [`Time`](#type-time)
  - [`Date`](#date)　*（构造 / 返回 `Time` 的包级函数）*
  - [`Now`](#now)　*（构造 / 返回 `Time` 的包级函数）*
  - [`Parse`](#parse)　*（构造 / 返回 `Time` 的包级函数）*
  - [`ParseInLocation`](#parseinlocation)　*（构造 / 返回 `Time` 的包级函数）*
  - [`Unix`](#unix)　*（构造 / 返回 `Time` 的包级函数）*
  - [`UnixMicro`](#unixmicro)　*（构造 / 返回 `Time` 的包级函数）*
  - [`UnixMilli`](#unixmilli)　*（构造 / 返回 `Time` 的包级函数）*
  - [`Time.Add`](#time-add)
  - [`Time.AddDate`](#time-adddate)
  - [`Time.After`](#time-after)
  - [`Time.AppendBinary`](#time-appendbinary)
  - [`Time.AppendFormat`](#time-appendformat)
  - [`Time.AppendText`](#time-appendtext)
  - [`Time.Before`](#time-before)
  - [`Time.Clock`](#time-clock)
  - [`Time.Compare`](#time-compare)
  - [`Time.Date`](#time-date)
  - [`Time.Day`](#time-day)
  - [`Time.Equal`](#time-equal)
  - [`Time.Format`](#time-format)
  - [`Time.GoString`](#time-gostring)
  - [`Time.GobDecode`](#time-gobdecode)
  - [`Time.GobEncode`](#time-gobencode)
  - [`Time.Hour`](#time-hour)
  - [`Time.ISOWeek`](#time-isoweek)
  - [`Time.In`](#time-in)
  - [`Time.IsDST`](#time-isdst)
  - [`Time.IsZero`](#time-iszero)
  - [`Time.Local`](#time-local)
  - [`Time.Location`](#time-location)
  - [`Time.MarshalBinary`](#time-marshalbinary)
  - [`Time.MarshalJSON`](#time-marshaljson)
  - [`Time.MarshalText`](#time-marshaltext)
  - [`Time.Minute`](#time-minute)
  - [`Time.Month`](#time-month)
  - [`Time.Nanosecond`](#time-nanosecond)
  - [`Time.Round`](#time-round)
  - [`Time.Second`](#time-second)
  - [`Time.String`](#time-string)
  - [`Time.Sub`](#time-sub)
  - [`Time.Truncate`](#time-truncate)
  - [`Time.UTC`](#time-utc)
  - [`Time.Unix`](#time-unix)
  - [`Time.UnixMicro`](#time-unixmicro)
  - [`Time.UnixMilli`](#time-unixmilli)
  - [`Time.UnixNano`](#time-unixnano)
  - [`Time.UnmarshalBinary`](#time-unmarshalbinary)
  - [`Time.UnmarshalJSON`](#time-unmarshaljson)
  - [`Time.UnmarshalText`](#time-unmarshaltext)
  - [`Time.Weekday`](#time-weekday)
  - [`Time.Year`](#time-year)
  - [`Time.YearDay`](#time-yearday)
  - [`Time.Zone`](#time-zone)
  - [`Time.ZoneBounds`](#time-zonebounds)
- [`Timer`](#type-timer)
  - [`AfterFunc`](#afterfunc)　*（构造 / 返回 `Timer` 的包级函数）*
  - [`NewTimer`](#newtimer)　*（构造 / 返回 `Timer` 的包级函数）*
  - [`Timer.Reset`](#timer-reset)
  - [`Timer.Stop`](#timer-stop)
- [`Weekday`](#type-weekday)
  - 相关常量：`Sunday`、`Monday`、`Tuesday`、`Wednesday`、`Thursday`、`Friday`、`Saturday`
  - [`Weekday.String`](#weekday-string)

---

## 三、常量

```go
const (
	Layout      = "01/02 03:04:05PM '06 -0700" // The reference time, in numerical order.
	ANSIC       = "Mon Jan _2 15:04:05 2006"
	UnixDate    = "Mon Jan _2 15:04:05 MST 2006"
	RubyDate    = "Mon Jan 02 15:04:05 -0700 2006"
	RFC822      = "02 Jan 06 15:04 MST"
	RFC822Z     = "02 Jan 06 15:04 -0700" // RFC822 with numeric zone
	RFC850      = "Monday, 02-Jan-06 15:04:05 MST"
	RFC1123     = "Mon, 02 Jan 2006 15:04:05 MST"
	RFC1123Z    = "Mon, 02 Jan 2006 15:04:05 -0700" // RFC1123 with numeric zone
	RFC3339     = "2006-01-02T15:04:05Z07:00"
	RFC3339Nano = "2006-01-02T15:04:05.999999999Z07:00"
	Kitchen     = "3:04PM"
	// Handy time stamps.
	Stamp      = "Jan _2 15:04:05"
	StampMilli = "Jan _2 15:04:05.000"
	StampMicro = "Jan _2 15:04:05.000000"
	StampNano  = "Jan _2 15:04:05.000000000"
	DateTime   = "2006-01-02 15:04:05"
	DateOnly   = "2006-01-02"
	TimeOnly   = "15:04:05"
)
```

以下是为 Time.Format 与 time.Parse 预定义的布局。这些布局所用的参考时间是如下特定的时间戳：

    01/02 03:04:05PM '06 -0700

（2006 年 1 月 2 日 15:04:05，处于 GMT 以西七小时的时区。）该值记录在下面所列名为 Layout 的常量中。按 Unix 时间计为 1136239445。由于 MST 是 GMT-0700，用 Unix 的 date 命令打印这个参考时间会得到：

    Mon Jan 2 15:04:05 MST 2006

这个日期沿用了「把月份数字放在日期之前」的美式惯例，是一个令人遗憾的历史错误。

Time.Format 的示例详细演示了布局字符串的工作方式，是一份很好的参考。

注意 RFC822、RFC850 和 RFC1123 这几种格式只应用于本地时间。把它们用于 UTC 时间时会使用 "UTC" 作为时区缩写，而严格说来这些 RFC 在该情形下要求使用 "GMT"。用 RFC1123 或 RFC1123Z 格式做解析时要注意：这些格式为「月内日期」部分规定了一个前导零，而 RFC 1123 并不严格允许这样做。这会导致解析某月前 9 天的日期字符串时报错。总体而言，对于坚持该格式的服务器应当用 RFC1123Z 而不是 RFC1123，新协议则应优先选用 RFC3339。RFC3339、RFC822、RFC822Z、RFC1123 和 RFC1123Z 很适合用于格式化；但配合 time.Parse 使用时，它们并不接受 RFC 允许的全部时间格式，却会接受 RFC 未正式定义的某些时间格式。RFC3339Nano 格式会去掉秒字段的末尾零，因此格式化之后可能无法正确排序。

大多数程序都可以用某个已定义常量作为传给 Format 或 Parse 的布局。除非你要自建布局字符串，否则本注释余下部分可以略过。

要定义自己的格式，只需写出参考时间按你的方式格式化后会是什么样子；可参考 ANSIC、StampMicro 或 Kitchen 等常量的取值。其思路是示范参考时间的样式，使 Format 和 Parse 方法能把同样的变换应用到任意时间值上。

下面汇总布局字符串的各个组成部分。每个元素都以示例说明参考时间中某个元素的格式化方式。只有这些取值会被识别。布局字符串中未被识别为参考时间组成部分的文本，会在 Format 时原样输出，并在 Parse 时预期原样出现在输入中。

    Year: "2006" "06"
    Month: "Jan" "January" "01" "1"
    Day of the week: "Mon" "Monday"
    Day of the month: "2" "_2" "02"
    Day of the year: "__2" "002"
    Hour: "15" "3" "03" (PM or AM)
    Minute: "4" "04"
    Second: "5" "05"
    AM/PM mark: "PM"

数字形式的时区偏移按下述方式格式化：

    "-0700"     ±hhmm
    "-07:00"    ±hh:mm
    "-07"       ±hh
    "-070000"   ±hhmmss
    "-07:00:00" ±hh:mm:ss

把格式中的符号换成 Z 会启用 ISO 8601 的行为：对 UTC 时区打印 Z 而不是偏移量。于是：

    "Z0700"      Z or ±hhmm
    "Z07:00"     Z or ±hh:mm
    "Z07"        Z or ±hh
    "Z070000"    Z or ±hhmmss
    "Z07:00:00"  Z or ±hh:mm:ss

在格式串中，"_2" 和 "__2" 里的下划线表示空格——若紧随其后的数字是多位数，该空格可以替换为数字，以便兼容固定宽度的 Unix 时间格式。前导零表示补零后的值。

格式 __2 和 002 分别是空白填充和零填充的三字符「一年中的第几天」；不存在不填充的「一年中的第几天」格式。

逗号或小数点后跟一个或多个零表示秒的小数部分，按给定的小数位数打印。逗号或小数点后跟一个或多个九表示秒的小数部分，按给定的小数位数打印并去掉末尾零。例如 "15:04:05,000" 或 "15:04:05.000" 以毫秒精度格式化或解析。

有些合法布局对 time.Parse 而言对应的是非法时间值，原因在于诸如用 _ 做空白填充、用 Z 表示时区信息这类格式。

<details><summary>英文原文</summary>

```text
These are predefined layouts for use in Time.Format and time.Parse. The reference time used in these layouts is the specific time stamp:

    01/02 03:04:05PM '06 -0700

(January 2, 15:04:05, 2006, in time zone seven hours west of GMT). That value is recorded as the constant named Layout, listed below. As a Unix time, this is 1136239445. Since MST is GMT-0700, the reference would be printed by the Unix date command as:

    Mon Jan 2 15:04:05 MST 2006

It is a regrettable historic error that the date uses the American convention of putting the numerical month before the day.

The example for Time.Format demonstrates the working of the layout string in detail and is a good reference.

Note that the RFC822, RFC850, and RFC1123 formats should be applied only to local times. Applying them to UTC times will use "UTC" as the time zone abbreviation, while strictly speaking those RFCs require the use of "GMT" in that case. When using the RFC1123 or RFC1123Z formats for parsing, note that these formats define a leading zero for the day-in-month portion, which is not strictly allowed by RFC 1123. This will result in an error when parsing date strings that occur in the first 9 days of a given month. In general RFC1123Z should be used instead of RFC1123 for servers that insist on that format, and RFC3339 should be preferred for new protocols. RFC3339, RFC822, RFC822Z, RFC1123, and RFC1123Z are useful for formatting; when used with time.Parse they do not accept all the time formats permitted by the RFCs and they do accept time formats not formally defined. The RFC3339Nano format removes trailing zeros from the seconds field and thus may not sort correctly once formatted.

Most programs can use one of the defined constants as the layout passed to Format or Parse. The rest of this comment can be ignored unless you are creating a custom layout string.

To define your own format, write down what the reference time would look like formatted your way; see the values of constants like ANSIC, StampMicro or Kitchen for examples. The model is to demonstrate what the reference time looks like so that the Format and Parse methods can apply the same transformation to a general time value.

Here is a summary of the components of a layout string. Each element shows by example the formatting of an element of the reference time. Only these values are recognized. Text in the layout string that is not recognized as part of the reference time is echoed verbatim during Format and expected to appear verbatim in the input to Parse.

    Year: "2006" "06"
    Month: "Jan" "January" "01" "1"
    Day of the week: "Mon" "Monday"
    Day of the month: "2" "_2" "02"
    Day of the year: "__2" "002"
    Hour: "15" "3" "03" (PM or AM)
    Minute: "4" "04"
    Second: "5" "05"
    AM/PM mark: "PM"

Numeric time zone offsets format as follows:

    "-0700"     ±hhmm
    "-07:00"    ±hh:mm
    "-07"       ±hh
    "-070000"   ±hhmmss
    "-07:00:00" ±hh:mm:ss

Replacing the sign in the format with a Z triggers the ISO 8601 behavior of printing Z instead of an offset for the UTC zone. Thus:

    "Z0700"      Z or ±hhmm
    "Z07:00"     Z or ±hh:mm
    "Z07"        Z or ±hh
    "Z070000"    Z or ±hhmmss
    "Z07:00:00"  Z or ±hh:mm:ss

Within the format string, the underscores in "_2" and "__2" represent spaces that may be replaced by digits if the following number has multiple digits, for compatibility with fixed-width Unix time formats. A leading zero represents a zero-padded value.

The formats __2 and 002 are space-padded and zero-padded three-character day of year; there is no unpadded day of year format.

A comma or decimal point followed by one or more zeros represents a fractional second, printed to the given number of decimal places. A comma or decimal point followed by one or more nines represents a fractional second, printed to the given number of decimal places, with trailing zeros removed. For example "15:04:05,000" or "15:04:05.000" formats or parses with millisecond precision.

Some valid layouts are invalid time values for time.Parse, due to formats such as _ for space padding and Z for zone information.
```

</details>

```go
const (
	Nanosecond  Duration = 1
	Microsecond          = 1000 * Nanosecond
	Millisecond          = 1000 * Microsecond
	Second               = 1000 * Millisecond
	Minute               = 60 * Second
	Hour                 = 60 * Minute
)
```

常用时长。这里没有定义「天」及更大的单位，以免在夏令时时区切换时产生混淆。

要数出某个 Duration 中单位的个数，做除法：

    second := time.Second
    fmt.Print(int64(second/time.Millisecond)) // prints 1000

要把整数的单位个数换算成 Duration，做乘法：

    seconds := 10
    fmt.Print(time.Duration(seconds)*time.Second) // prints 10s

<details><summary>英文原文</summary>

```text
Common durations. There is no definition for units of Day or larger to avoid confusion across daylight savings time zone transitions.

To count the number of units in a Duration, divide:

    second := time.Second
    fmt.Print(int64(second/time.Millisecond)) // prints 1000

To convert an integer number of units to a Duration, multiply:

    seconds := 10
    fmt.Print(time.Duration(seconds)*time.Second) // prints 10s
```

</details>

---

## 四、包级变量

### `Local`

```go
var Local *Location = &localLoc
```

Local 表示系统的本地时区。在 Unix 系统上，Local 会查询 TZ 环境变量来确定使用哪个时区。未设置 TZ 表示使用系统默认的 /etc/localtime。TZ="" 表示使用 UTC。TZ="foo" 表示使用系统时区目录中的文件 foo。

<details><summary>英文原文</summary>

```text
Local represents the system's local time zone. On Unix systems, Local consults the TZ environment variable to find the time zone to use. No TZ means use the system default /etc/localtime. TZ="" means use UTC. TZ="foo" means use file foo in the system timezone directory.
```

</details>

### `UTC`

```go
var UTC *Location = &utcLoc
```

UTC 表示协调世界时（UTC）。

<details><summary>英文原文</summary>

```text
UTC represents Universal Coordinated Time (UTC).
```

</details>

---

## 五、包级函数

### `After`

```go
func After(d Duration) <-chan Time
```

After 等待时长过去，然后在返回的 channel 上发送当前时间。它等价于 NewTimer(d).C。

在 Go 1.23 之前，本文档曾警告：底层的 Timer 直到触发为止都不会被垃圾回收器回收，如果在意效率，代码应当改用 NewTimer，并在不再需要该计时器时调用 Timer.Stop。自 Go 1.23 起，垃圾回收器可以回收无人引用、未停止的计时器。既然 After 够用，就没有理由再偏向 NewTimer。

<details><summary>英文原文</summary>

```text
After waits for the duration to elapse and then sends the current time on the returned channel. It is equivalent to NewTimer(d).C.

Before Go 1.23, this documentation warned that the underlying Timer would not be recovered by the garbage collector until the timer fired, and that if efficiency was a concern, code should use NewTimer instead and call Timer.Stop if the timer is no longer needed. As of Go 1.23, the garbage collector can recover unreferenced, unstopped timers. There is no reason to prefer NewTimer when After will do.
```

</details>

### `Sleep`

```go
func Sleep(d Duration)
```

Sleep 让当前 goroutine 暂停至少时长 d。时长为负或为零时 Sleep 会立即返回。

<details><summary>英文原文</summary>

```text
Sleep pauses the current goroutine for at least the duration d. A negative or zero duration causes Sleep to return immediately.
```

</details>

### `Tick`

```go
func Tick(d Duration) <-chan Time
```

Tick 是对 NewTicker 的便捷封装，只暴露那个按间隔触发的 channel。与 NewTicker 不同，若 d <= 0，Tick 会返回 nil。

在 Go 1.23 之前，本文档曾警告：底层的 Ticker 永远不会被垃圾回收器回收，如果在意效率，代码应当改用 NewTicker，并在不再需要该 ticker 时调用 Ticker.Stop。自 Go 1.23 起，垃圾回收器可以回收无人引用的 ticker，即使它们尚未被停止。Stop 方法不再需要用来协助垃圾回收。既然 Tick 够用，就再也没有理由偏向 NewTicker。

<details><summary>英文原文</summary>

```text
Tick is a convenience wrapper for NewTicker providing access to the ticking channel only. Unlike NewTicker, Tick will return nil if d <= 0.

Before Go 1.23, this documentation warned that the underlying Ticker would never be recovered by the garbage collector, and that if efficiency was a concern, code should use NewTicker instead and call Ticker.Stop when the ticker is no longer needed. As of Go 1.23, the garbage collector can recover unreferenced tickers, even if they haven't been stopped. The Stop method is no longer necessary to help the garbage collector. There is no longer any reason to prefer NewTicker when Tick will do.
```

</details>

---

## 六、类型

### `type Duration`

```go
type Duration int64
```

Duration 以 int64 纳秒计数表示两个瞬间之间流逝的时间。这种表示把可表示的最大时长限制在约 290 年。

<details><summary>英文原文</summary>

```text
A Duration represents the elapsed time between two instants as an int64 nanosecond count. The representation limits the largest representable duration to approximately 290 years.
```

</details>

*构造与相关函数（包级，返回 `Duration`）—— 共 3 个*

#### `ParseDuration`

```go
func ParseDuration(s string) (Duration, error)
```

ParseDuration 解析一个时长字符串。时长字符串是可能带符号的一串十进制数，每个数可带小数部分并可带单位后缀，例如 "300ms"、"-1.5h" 或 "2h45m"。合法单位有 "ns"、"us"（或 "µs"）、"ms"、"s"、"m"、"h"。

<details><summary>英文原文</summary>

```text
ParseDuration parses a duration string. A duration string is a possibly signed sequence of decimal numbers, each with optional fraction and a unit suffix, such as "300ms", "-1.5h" or "2h45m". Valid time units are "ns", "us" (or "µs"), "ms", "s", "m", "h".
```

</details>

#### `Since`

```go
func Since(t Time) Duration
```

Since 返回自 t 以来流逝的时间。它是 time.Now().Sub(t) 的简写。

<details><summary>英文原文</summary>

```text
Since returns the time elapsed since t. It is shorthand for time.Now().Sub(t).
```

</details>

#### `Until`

```go
func Until(t Time) Duration
```

Until 返回距 t 还有多长时长。它是 t.Sub(time.Now()) 的简写。

<details><summary>英文原文</summary>

```text
Until returns the duration until t. It is shorthand for t.Sub(time.Now()).
```

</details>

#### `Duration.Abs`

```go
func (d Duration) Abs() Duration
```

Abs 返回 d 的绝对值。作为一种特殊情况，Duration(math.MinInt64) 会被转换为 Duration(math.MaxInt64)，其量值因此减小了 1 纳秒。

<details><summary>英文原文</summary>

```text
Abs returns the absolute value of d. As a special case, Duration(math.MinInt64) is converted to Duration(math.MaxInt64), reducing its magnitude by 1 nanosecond.
```

</details>

#### `Duration.Hours`

```go
func (d Duration) Hours() float64
```

Hours 把该时长返回为浮点数的「小时」数。

<details><summary>英文原文</summary>

```text
Hours returns the duration as a floating point number of hours.
```

</details>

#### `Duration.Microseconds`

```go
func (d Duration) Microseconds() int64
```

Microseconds 把该时长返回为整数的微秒计数。

<details><summary>英文原文</summary>

```text
Microseconds returns the duration as an integer microsecond count.
```

</details>

#### `Duration.Milliseconds`

```go
func (d Duration) Milliseconds() int64
```

Milliseconds 把该时长返回为整数的毫秒计数。

<details><summary>英文原文</summary>

```text
Milliseconds returns the duration as an integer millisecond count.
```

</details>

#### `Duration.Minutes`

```go
func (d Duration) Minutes() float64
```

Minutes 把该时长返回为浮点数的「分钟」数。

<details><summary>英文原文</summary>

```text
Minutes returns the duration as a floating point number of minutes.
```

</details>

#### `Duration.Nanoseconds`

```go
func (d Duration) Nanoseconds() int64
```

Nanoseconds 把该时长返回为整数的纳秒计数。

<details><summary>英文原文</summary>

```text
Nanoseconds returns the duration as an integer nanosecond count.
```

</details>

#### `Duration.Round`

```go
func (d Duration) Round(m Duration) Duration
```

Round 返回把 d 舍入到最接近的 m 的整数倍所得的结果。位于中间的值向远离零的方向舍入。若结果超出 Duration 可存储的最大（或最小）值，Round 返回最大（或最小）时长。若 m <= 0，Round 原样返回 d。

<details><summary>英文原文</summary>

```text
Round returns the result of rounding d to the nearest multiple of m. The rounding behavior for halfway values is to round away from zero. If the result exceeds the maximum (or minimum) value that can be stored in a Duration, Round returns the maximum (or minimum) duration. If m <= 0, Round returns d unchanged.
```

</details>

#### `Duration.Seconds`

```go
func (d Duration) Seconds() float64
```

Seconds 把该时长返回为浮点数的「秒」数。

<details><summary>英文原文</summary>

```text
Seconds returns the duration as a floating point number of seconds.
```

</details>

#### `Duration.String`

```go
func (d Duration) String() string
```

String 返回以 "72h3m0.5s" 这种形式表示该时长的字符串。前导的零值单位会被省略。作为一种特殊情况，不足一秒的时长会用更小的单位（毫秒、微秒或纳秒）表示，以保证首位数字不为零。零时长格式化为 0s。

<details><summary>英文原文</summary>

```text
String returns a string representing the duration in the form "72h3m0.5s". Leading zero units are omitted. As a special case, durations less than one second format use a smaller unit (milli-, micro-, or nanoseconds) to ensure that the leading digit is non-zero. The zero duration formats as 0s.
```

</details>

#### `Duration.Truncate`

```go
func (d Duration) Truncate(m Duration) Duration
```

Truncate 返回把 d 朝零方向舍入到 m 的整数倍所得的结果。若 m <= 0，Truncate 原样返回 d。

<details><summary>英文原文</summary>

```text
Truncate returns the result of rounding d toward zero to a multiple of m. If m <= 0, Truncate returns d unchanged.
```

</details>

### `type Location`

```go
type Location struct {
	// Has unexported fields.
}
```

Location 把时间瞬间映射到该时刻所使用的时区。通常 Location 表示某个地理区域内使用的一组时间偏移。对许多 Location 来说，时间偏移取决于该时间瞬间是否处于夏令时。

Location 用于在打印 Time 值时提供时区，也用于涉及可能跨越夏令时边界的区间的计算。

<details><summary>英文原文</summary>

```text
A Location maps time instants to the zone in use at that time. Typically, the Location represents the collection of time offsets in use in a geographical area. For many Locations the time offset varies depending on whether daylight savings time is in use at the time instant.

Location is used to provide a time zone in a printed Time value and for calculations involving intervals that may cross daylight savings time boundaries.
```

</details>

*构造与相关函数（包级，返回 `Location`）—— 共 3 个*

#### `FixedZone`

```go
func FixedZone(name string, offset int) *Location
```

FixedZone 返回一个始终使用给定时区名和偏移量（UTC 以东的秒数）的 Location。

<details><summary>英文原文</summary>

```text
FixedZone returns a Location that always uses the given zone name and offset (seconds east of UTC).
```

</details>

#### `LoadLocation`

```go
func LoadLocation(name string) (*Location, error)
```

LoadLocation 返回给定名称的 Location。

若名称是 "" 或 "UTC"，LoadLocation 返回 UTC。若名称是 "Local"，LoadLocation 返回 Local。

否则，该名称被视为 IANA 时区数据库中某个文件对应的位置名，例如 "America/New_York"。

LoadLocation 按以下顺序查找 IANA 时区数据库：

  - the directory or uncompressed zip file named by the ZONEINFO environment
    variable
  - on a Unix system, the system standard installation location
  - $GOROOT/lib/time/zoneinfo.zip
  - the time/tzdata package, if it was imported

<details><summary>英文原文</summary>

```text
LoadLocation returns the Location with the given name.

If the name is "" or "UTC", LoadLocation returns UTC. If the name is "Local", LoadLocation returns Local.

Otherwise, the name is taken to be a location name corresponding to a file in the IANA Time Zone database, such as "America/New_York".

LoadLocation looks for the IANA Time Zone database in the following locations in order:

  - the directory or uncompressed zip file named by the ZONEINFO environment
    variable
  - on a Unix system, the system standard installation location
  - $GOROOT/lib/time/zoneinfo.zip
  - the time/tzdata package, if it was imported
```

</details>

#### `LoadLocationFromTZData`

```go
func LoadLocationFromTZData(name string, data []byte) (*Location, error)
```

LoadLocationFromTZData 返回一个名为给定名称的 Location，其内容由 IANA 时区数据库格式的数据初始化。这些数据应为标准 IANA 时区文件的形式（例如 Unix 系统上 /etc/localtime 的内容）。

<details><summary>英文原文</summary>

```text
LoadLocationFromTZData returns a Location with the given name initialized from the IANA Time Zone database-formatted data. The data should be in the format of a standard IANA time zone file (for example, the content of /etc/localtime on Unix systems).
```

</details>

#### `Location.String`

```go
func (l *Location) String() string
```

String 返回该时区信息的描述性名称，对应于传给 LoadLocation 或 FixedZone 的名称参数。

<details><summary>英文原文</summary>

```text
String returns a descriptive name for the time zone information, corresponding to the name argument to LoadLocation or FixedZone.
```

</details>

### `type Month`

```go
type Month int
```

Month 指定一年中的月份（一月 = 1，……）。

<details><summary>英文原文</summary>

```text
A Month specifies a month of the year (January = 1, ...).
```

</details>

```go
const (
	January Month = 1 + iota
	February
	March
	April
	May
	June
	July
	August
	September
	October
	November
	December
)
```

#### `Month.String`

```go
func (m Month) String() string
```

String 返回该月份的英文名称（"January"、"February"、……）。

<details><summary>英文原文</summary>

```text
String returns the English name of the month ("January", "February", ...).
```

</details>

### `type ParseError`

```go
type ParseError struct {
	Layout     string
	Value      string
	LayoutElem string
	ValueElem  string
	Message    string
}
```

ParseError 描述解析时间字符串时出现的问题。

<details><summary>英文原文</summary>

```text
ParseError describes a problem parsing a time string.
```

</details>

#### `ParseError.Error`

```go
func (e *ParseError) Error() string
```

Error 返回 ParseError 的字符串表示。

<details><summary>英文原文</summary>

```text
Error returns the string representation of a ParseError.
```

</details>

### `type Ticker`

```go
type Ticker struct {
	C <-chan Time // The channel on which the ticks are delivered.
	// Has unexported fields.
}
```

Ticker 持有一个按固定间隔传送时钟「滴答」的 channel。

<details><summary>英文原文</summary>

```text
A Ticker holds a channel that delivers “ticks” of a clock at intervals.
```

</details>

*构造与相关函数（包级，返回 `Ticker`）—— 共 1 个*

#### `NewTicker`

```go
func NewTicker(d Duration) *Ticker
```

NewTicker 返回一个新的 Ticker，其中包含一个 channel，每次滴答后会在该 channel 上发送当前时间。滴答的周期由时长参数指定。ticker 会调整时间间隔或丢弃滴答，以补偿处理过慢的接收方。时长 d 必须大于零，否则 NewTicker 会 panic。

在 Go 1.23 之前，垃圾回收器不会回收尚未到期或尚未停止的 ticker，因此代码常常在调用 NewTicker 之后立即 defer t.Stop，以便不再需要该 ticker 时它能被回收。自 Go 1.23 起，垃圾回收器可以回收无人引用的 ticker，即使它们尚未被停止。Stop 方法不再需要用来协助垃圾回收。（代码当然仍可能因为其他原因想调用 Stop 来停止 ticker。）

<details><summary>英文原文</summary>

```text
NewTicker returns a new Ticker containing a channel that will send the current time on the channel after each tick. The period of the ticks is specified by the duration argument. The ticker will adjust the time interval or drop ticks to make up for slow receivers. The duration d must be greater than zero; if not, NewTicker will panic.

Before Go 1.23, the garbage collector did not recover tickers that had not yet expired or been stopped, so code often immediately deferred t.Stop after calling NewTicker, to make the ticker recoverable when it was no longer needed. As of Go 1.23, the garbage collector can recover unreferenced tickers, even if they haven't been stopped. The Stop method is no longer necessary to help the garbage collector. (Code may of course still want to call Stop to stop the ticker for other reasons.)
```

</details>

#### `Ticker.Reset`

```go
func (t *Ticker) Reset(d Duration)
```

Reset 停止一个 ticker，并把它的周期重置为指定时长。下一次滴答将在新周期过去之后到来。时长 d 必须大于零，否则 Reset 会 panic。

<details><summary>英文原文</summary>

```text
Reset stops a ticker and resets its period to the specified duration. The next tick will arrive after the new period elapses. The duration d must be greater than zero; if not, Reset will panic.
```

</details>

#### `Ticker.Stop`

```go
func (t *Ticker) Stop()
```

Stop 关闭一个 ticker。Stop 之后不再发送任何滴答。Stop 不会关闭 channel，以免正在从该 channel 读取的并发 goroutine 读到一个错误的「滴答」。

<details><summary>英文原文</summary>

```text
Stop turns off a ticker. After Stop, no more ticks will be sent. Stop does not close the channel, to prevent a concurrent goroutine reading from the channel from seeing an erroneous "tick".
```

</details>

### `type Time`

```go
type Time struct {
	// Has unexported fields.
}
```

Time 表示一个具有纳秒精度的时间瞬间。

使用时间的程序通常应当以值（而不是指针）来存储和传递它们。也就是说，时间变量和结构体字段的类型应当是 time.Time，而不是 *time.Time。

一个 Time 值可以被多个 goroutine 同时使用，但 Time.GobDecode、Time.UnmarshalBinary、Time.UnmarshalJSON 和 Time.UnmarshalText 这几个方法不是并发安全的。

时间瞬间可以用 Time.Before、Time.After 和 Time.Equal 方法比较。Time.Sub 方法把两个瞬间相减，得到 Duration。Time.Add 方法把一个 Time 和一个 Duration 相加，得到 Time。

Time 类型的零值是公元 1 年 1 月 1 日 00:00:00.000000000 UTC。由于这个时间在实践中不太可能出现，Time.IsZero 方法提供了一种简单的方式来检测尚未显式初始化的时间。

每个时间都关联着一个 Location。Time.Local、Time.UTC 和 Time.In 方法返回带特定 Location 的 Time。用这些方法改变 Time 值的 Location 并不会改变它所表示的实际瞬间，只会改变解读它所用的时区。

Time.GobEncode、Time.MarshalBinary、Time.AppendBinary、Time.MarshalJSON、Time.MarshalText 和 Time.AppendText 方法保存的 Time 值表示会存储 Time.Location 的偏移量，但不存储位置名。因此它们会丢失夏令时相关的信息。

除了必需的「墙上时钟」读数之外，Time 还可能包含对当前进程单调时钟的可选读数，以便在比较或相减时提供额外的精度。详见包文档中的「单调时钟」一节。

注意 Go 的 == 运算符比较的不只是时间瞬间，还包括 Location 和单调时钟读数。因此，在事先确保所有值都设置了完全相同的 Location（可以通过使用 UTC 或 Local 方法做到），并且通过设置 t = t.Round(0) 去掉了单调时钟读数之前，不应把 Time 值用作 map 的键或数据库的键。总体而言，应优先使用 t.Equal(u) 而不是 t == u，因为 t.Equal 使用可用的最精确比较，并能正确处理只有其中一个参数带有单调时钟读数的情形。

<details><summary>英文原文</summary>

```text
A Time represents an instant in time with nanosecond precision.

Programs using times should typically store and pass them as values, not pointers. That is, time variables and struct fields should be of type time.Time, not *time.Time.

A Time value can be used by multiple goroutines simultaneously except that the methods Time.GobDecode, Time.UnmarshalBinary, Time.UnmarshalJSON and Time.UnmarshalText are not concurrency-safe.

Time instants can be compared using the Time.Before, Time.After, and Time.Equal methods. The Time.Sub method subtracts two instants, producing a Duration. The Time.Add method adds a Time and a Duration, producing a Time.

The zero value of type Time is January 1, year 1, 00:00:00.000000000 UTC. As this time is unlikely to come up in practice, the Time.IsZero method gives a simple way of detecting a time that has not been initialized explicitly.

Each time has an associated Location. The methods Time.Local, Time.UTC, and Time.In return a Time with a specific Location. Changing the Location of a Time value with these methods does not change the actual instant it represents, only the time zone in which to interpret it.

Representations of a Time value saved by the Time.GobEncode, Time.MarshalBinary, Time.AppendBinary, Time.MarshalJSON, Time.MarshalText and Time.AppendText methods store the Time.Location's offset, but not the location name. They therefore lose information about Daylight Saving Time.

In addition to the required “wall clock” reading, a Time may contain an optional reading of the current process's monotonic clock, to provide additional precision for comparison or subtraction. See the “Monotonic Clocks” section in the package documentation for details.

Note that the Go == operator compares not just the time instant but also the Location and the monotonic clock reading. Therefore, Time values should not be used as map or database keys without first guaranteeing that the identical Location has been set for all values, which can be achieved through use of the UTC or Local method, and that the monotonic clock reading has been stripped by setting t = t.Round(0). In general, prefer t.Equal(u) to t == u, since t.Equal uses the most accurate comparison available and correctly handles the case when only one of its arguments has a monotonic clock reading.
```

</details>

*构造与相关函数（包级，返回 `Time`）—— 共 7 个*

#### `Date`

```go
func Date(year int, month Month, day, hour, min, sec, nsec int, loc *Location) Time
```

Date 返回对应于

    yyyy-mm-dd hh:mm:ss + nsec nanoseconds

的时间，并落在给定 Location 中该时刻所适用的时区里。

month、day、hour、min、sec 和 nsec 的取值可以超出它们通常的范围，转换期间会被规范化。例如 10 月 32 日会转换成 11 月 1 日。

夏令时切换会跳过或重复某些时间。例如在美国，2011 年 3 月 13 日凌晨 2:15 从未出现过，而 2011 年 11 月 6 日凌晨 1:15 出现了两次。这种情况下时区的选择——因而时间的选择——并没有明确定义。Date 返回的时间在切换所涉及的两个时区之一中是正确的，但也不保证是哪一个。

若 loc 为 nil，Date 会 panic。

<details><summary>英文原文</summary>

```text
Date returns the Time corresponding to

    yyyy-mm-dd hh:mm:ss + nsec nanoseconds

in the appropriate zone for that time in the given location.

The month, day, hour, min, sec, and nsec values may be outside their usual ranges and will be normalized during the conversion. For example, October 32 converts to November 1.

A daylight savings time transition skips or repeats times. For example, in the United States, March 13, 2011 2:15am never occurred, while November 6, 2011 1:15am occurred twice. In such cases, the choice of time zone, and therefore the time, is not well-defined. Date returns a time that is correct in one of the two zones involved in the transition, but it does not guarantee which.

Date panics if loc is nil.
```

</details>

#### `Now`

```go
func Now() Time
```

Now 返回当前的本地时间。

<details><summary>英文原文</summary>

```text
Now returns the current local time.
```

</details>

#### `Parse`

```go
func Parse(layout, value string) (Time, error)
```

Parse 解析一个格式化字符串并返回它所表示的时间值。如何表示格式请参见名为 Layout 的常量的文档。第二个参数必须能用第一个参数给出的格式串（布局）解析。

Time.Format 的示例详细演示了布局字符串的工作方式，是一份很好的参考。

解析时（仅解析时）输入可以在秒字段之后紧接着包含秒的小数部分字段，即使布局并未表明它的存在。此时，逗号或小数点后跟最长的一串数字会被解析为秒的小数部分。秒的小数部分会被截断到纳秒精度。

布局中省略的元素被假定为零，或者在零不可能时假定为一，因此解析 "3:04pm" 会返回对应于公元 0 年 1 月 1 日 15:04:00 UTC 的时间（注意：由于年份为 0，这个时间早于零值 Time）。年份必须在 0000..9999 范围内。星期几只做语法检查，除此之外被忽略。

对于指定两位年份 06 的布局，取值 NN >= 69 会被当作 19NN，NN < 69 会被当作 20NN。

本注释余下部分说明时区的处理方式。

在没有时区指示符的情况下，Parse 返回 UTC 时间。

解析带有诸如 -0700 这类时区偏移量的时间时，若该偏移量对应于当前位置（Local）所使用的某个时区，则 Parse 在返回的时间中使用该 Location 和时区。否则它把该时间记录在一个临时构造的 Location 中，时间固定为给定的时区偏移量。

解析带有诸如 MST 这类时区缩写的时间时，若该缩写在当前位置中有已定义的偏移量，就使用该偏移量。时区缩写 "UTC" 无论位置如何都被识别为 UTC。若该时区缩写未知，Parse 会把该时间记录在一个临时构造的 Location 中，使用给定的时区缩写和零偏移量。这一选择意味着这样的时间可以用同一布局无损地解析并重新格式化，但该表示所用的确切瞬间会因实际时区偏移量而有差异。为避免这类问题，应优先使用带数字时区偏移量的时间布局，或者使用 ParseInLocation。

<details><summary>英文原文</summary>

```text
Parse parses a formatted string and returns the time value it represents. See the documentation for the constant called Layout to see how to represent the format. The second argument must be parseable using the format string (layout) provided as the first argument.

The example for Time.Format demonstrates the working of the layout string in detail and is a good reference.

When parsing (only), the input may contain a fractional second field immediately after the seconds field, even if the layout does not signify its presence. In that case either a comma or a decimal point followed by a maximal series of digits is parsed as a fractional second. Fractional seconds are truncated to nanosecond precision.

Elements omitted from the layout are assumed to be zero or, when zero is impossible, one, so parsing "3:04pm" returns the time corresponding to Jan 1, year 0, 15:04:00 UTC (note that because the year is 0, this time is before the zero Time). Years must be in the range 0000..9999. The day of the week is checked for syntax but it is otherwise ignored.

For layouts specifying the two-digit year 06, a value NN >= 69 will be treated as 19NN and a value NN < 69 will be treated as 20NN.

The remainder of this comment describes the handling of time zones.

In the absence of a time zone indicator, Parse returns a time in UTC.

When parsing a time with a zone offset like -0700, if the offset corresponds to a time zone used by the current location (Local), then Parse uses that location and zone in the returned time. Otherwise it records the time as being in a fabricated location with time fixed at the given zone offset.

When parsing a time with a zone abbreviation like MST, if the zone abbreviation has a defined offset in the current location, then that offset is used. The zone abbreviation "UTC" is recognized as UTC regardless of location. If the zone abbreviation is unknown, Parse records the time as being in a fabricated location with the given zone abbreviation and a zero offset. This choice means that such a time can be parsed and reformatted with the same layout losslessly, but the exact instant used in the representation will differ by the actual zone offset. To avoid such problems, prefer time layouts that use a numeric zone offset, or use ParseInLocation.
```

</details>

#### `ParseInLocation`

```go
func ParseInLocation(layout, value string, loc *Location) (Time, error)
```

ParseInLocation 类似 Parse，但有两点重要区别。第一，在没有时区信息时，Parse 把时间解释为 UTC，而 ParseInLocation 把时间解释为处于给定位置。第二，当给定的是时区偏移量或缩写时，Parse 会尝试把它与 Local 位置匹配，而 ParseInLocation 使用给定的位置。

<details><summary>英文原文</summary>

```text
ParseInLocation is like Parse but differs in two important ways. First, in the absence of time zone information, Parse interprets a time as UTC; ParseInLocation interprets the time as in the given location. Second, when given a zone offset or abbreviation, Parse tries to match it against the Local location; ParseInLocation uses the given location.
```

</details>

#### `Unix`

```go
func Unix(sec int64, nsec int64) Time
```

Unix 返回对应于给定 Unix 时间（自 1970 年 1 月 1 日 UTC 起的 sec 秒、nsec 纳秒）的本地 Time。传入 [0, 999999999] 范围之外的 nsec 是合法的。并非所有 sec 值都有对应的时间值，1<<63-1（int64 的最大值）就是这样一个值。

<details><summary>英文原文</summary>

```text
Unix returns the local Time corresponding to the given Unix time, sec seconds and nsec nanoseconds since January 1, 1970 UTC. It is valid to pass nsec outside the range [0, 999999999]. Not all sec values have a corresponding time value. One such value is 1<<63-1 (the largest int64 value).
```

</details>

#### `UnixMicro`

```go
func UnixMicro(usec int64) Time
```

UnixMicro 返回对应于给定 Unix 时间（自 1970 年 1 月 1 日 UTC 起的 usec 微秒）的本地 Time。

<details><summary>英文原文</summary>

```text
UnixMicro returns the local Time corresponding to the given Unix time, usec microseconds since January 1, 1970 UTC.
```

</details>

#### `UnixMilli`

```go
func UnixMilli(msec int64) Time
```

UnixMilli 返回对应于给定 Unix 时间（自 1970 年 1 月 1 日 UTC 起的 msec 毫秒）的本地 Time。

<details><summary>英文原文</summary>

```text
UnixMilli returns the local Time corresponding to the given Unix time, msec milliseconds since January 1, 1970 UTC.
```

</details>

#### `Time.Add`

```go
func (t Time) Add(d Duration) Time
```

Add 返回时间 t+d。

<details><summary>英文原文</summary>

```text
Add returns the time t+d.
```

</details>

#### `Time.AddDate`

```go
func (t Time) AddDate(years int, months int, days int) Time
```

AddDate 返回把给定的年数、月数、天数加到 t 上所得的时间。例如对 2011 年 1 月 1 日应用 AddDate(-1, 2, 3) 返回 2010 年 3 月 4 日。

注意日期与时区是根本绑定在一起的，诸如「天」这样的历法周期并没有固定时长。AddDate 用该 Time 值的 Location 来确定这些时长。这意味着同样的 AddDate 参数会根据基准 Time 值及其 Location 产生不同的绝对时间偏移。例如对 3 月 27 日 12:00 应用 AddDate(0, 0, 1) 总是返回 3 月 28 日 12:00。在某些位置和某些年份这是 24 小时的偏移，在另一些情况下则因夏令时切换而是 23 小时的偏移。

AddDate 按与 Date 相同的方式对结果做规范化，因此例如给 10 月 31 日加一个月得到 12 月 1 日，即 11 月 31 日的规范化形式。

<details><summary>英文原文</summary>

```text
AddDate returns the time corresponding to adding the given number of years, months, and days to t. For example, AddDate(-1, 2, 3) applied to January 1, 2011 returns March 4, 2010.

Note that dates are fundamentally coupled to timezones, and calendrical periods like days don't have fixed durations. AddDate uses the Location of the Time value to determine these durations. That means that the same AddDate arguments can produce a different shift in absolute time depending on the base Time value and its Location. For example, AddDate(0, 0, 1) applied to 12:00 on March 27 always returns 12:00 on March 28. At some locations and in some years this is a 24 hour shift. In others it's a 23 hour shift due to daylight savings time transitions.

AddDate normalizes its result in the same way that Date does, so, for example, adding one month to October 31 yields December 1, the normalized form for November 31.
```

</details>

#### `Time.After`

```go
func (t Time) After(u Time) bool
```

After 报告时间瞬间 t 是否晚于 u。

<details><summary>英文原文</summary>

```text
After reports whether the time instant t is after u.
```

</details>

#### `Time.AppendBinary`

```go
func (t Time) AppendBinary(b []byte) ([]byte, error)
```

AppendBinary 实现 encoding.BinaryAppender 接口。

<details><summary>英文原文</summary>

```text
AppendBinary implements the encoding.BinaryAppender interface.
```

</details>

#### `Time.AppendFormat`

```go
func (t Time) AppendFormat(b []byte, layout string) []byte
```

AppendFormat 类似 Time.Format，但把文本表示追加到 b 并返回扩展后的缓冲区。

<details><summary>英文原文</summary>

```text
AppendFormat is like Time.Format but appends the textual representation to b and returns the extended buffer.
```

</details>

#### `Time.AppendText`

```go
func (t Time) AppendText(b []byte) ([]byte, error)
```

AppendText 实现 encoding.TextAppender 接口。时间按 RFC 3339 格式以亚秒精度格式化。若该时间戳无法表示为合法的 RFC 3339（例如年份超出范围），则返回错误。

<details><summary>英文原文</summary>

```text
AppendText implements the encoding.TextAppender interface. The time is formatted in RFC 3339 format with sub-second precision. If the timestamp cannot be represented as valid RFC 3339 (e.g., the year is out of range), then an error is returned.
```

</details>

#### `Time.Before`

```go
func (t Time) Before(u Time) bool
```

Before 报告时间瞬间 t 是否早于 u。

<details><summary>英文原文</summary>

```text
Before reports whether the time instant t is before u.
```

</details>

#### `Time.Clock`

```go
func (t Time) Clock() (hour, min, sec int)
```

Clock 返回 t 所指定的这一天内的小时、分钟和秒。

<details><summary>英文原文</summary>

```text
Clock returns the hour, minute, and second within the day specified by t.
```

</details>

#### `Time.Compare`

```go
func (t Time) Compare(u Time) int
```

Compare 把时间瞬间 t 与 u 相比较。若 t 早于 u 返回 -1；若 t 晚于 u 返回 +1；若二者相同返回 0。

<details><summary>英文原文</summary>

```text
Compare compares the time instant t with u. If t is before u, it returns -1; if t is after u, it returns +1; if they're the same, it returns 0.
```

</details>

#### `Time.Date`

```go
func (t Time) Date() (year int, month Month, day int)
```

Date 返回 t 所处的年份、月份和日期。

<details><summary>英文原文</summary>

```text
Date returns the year, month, and day in which t occurs.
```

</details>

#### `Time.Day`

```go
func (t Time) Day() int
```

Day 返回 t 所指定的月内日期。

<details><summary>英文原文</summary>

```text
Day returns the day of the month specified by t.
```

</details>

#### `Time.Equal`

```go
func (t Time) Equal(u Time) bool
```

Equal 报告 t 和 u 是否表示同一时间瞬间。两个时间即使处于不同位置也可以相等。例如 6:00 +0200 与 4:00 UTC 是 Equal 的。关于把 == 用于 Time 值的陷阱，参见 Time 类型的文档；大多数代码应当改用 Equal。

<details><summary>英文原文</summary>

```text
Equal reports whether t and u represent the same time instant. Two times can be equal even if they are in different locations. For example, 6:00 +0200 and 4:00 UTC are Equal. See the documentation on the Time type for the pitfalls of using == with Time values; most code should use Equal instead.
```

</details>

#### `Time.Format`

```go
func (t Time) Format(layout string) string
```

Format 返回按参数所定义布局格式化后的时间值的文本表示。如何表示布局格式请参见名为 Layout 的常量的文档。

Time.Format 的可执行示例详细演示了布局字符串的工作方式，是一份很好的参考。

<details><summary>英文原文</summary>

```text
Format returns a textual representation of the time value formatted according to the layout defined by the argument. See the documentation for the constant called Layout to see how to represent the layout format.

The executable example for Time.Format demonstrates the working of the layout string in detail and is a good reference.
```

</details>

#### `Time.GoString`

```go
func (t Time) GoString() string
```

GoString 实现 fmt.GoStringer，并把 t 格式化为可在 Go 源码中打印的形式。

<details><summary>英文原文</summary>

```text
GoString implements fmt.GoStringer and formats t to be printed in Go source code.
```

</details>

#### `Time.GobDecode`

```go
func (t *Time) GobDecode(data []byte) error
```

GobDecode 实现 gob.GobDecoder 接口。

<details><summary>英文原文</summary>

```text
GobDecode implements the gob.GobDecoder interface.
```

</details>

#### `Time.GobEncode`

```go
func (t Time) GobEncode() ([]byte, error)
```

GobEncode 实现 gob.GobEncoder 接口。

<details><summary>英文原文</summary>

```text
GobEncode implements the gob.GobEncoder interface.
```

</details>

#### `Time.Hour`

```go
func (t Time) Hour() int
```

Hour 返回 t 所指定的这一天内的小时，范围为 [0, 23]。

<details><summary>英文原文</summary>

```text
Hour returns the hour within the day specified by t, in the range [0, 23].
```

</details>

#### `Time.ISOWeek`

```go
func (t Time) ISOWeek() (year, week int)
```

ISOWeek 返回 t 所处的 ISO 8601 年份和周数。周的范围是 1 到 53。第 n 年的 1 月 1 日至 1 月 3 日可能属于第 n-1 年的第 52 或 53 周，而 12 月 29 日至 12 月 31 日可能属于第 n+1 年的第 1 周。

<details><summary>英文原文</summary>

```text
ISOWeek returns the ISO 8601 year and week number in which t occurs. Week ranges from 1 to 53. Jan 01 to Jan 03 of year n might belong to week 52 or 53 of year n-1, and Dec 29 to Dec 31 might belong to week 1 of year n+1.
```

</details>

#### `Time.In`

```go
func (t Time) In(loc *Location) Time
```

In 返回 t 的一个副本，表示同一时间瞬间，但出于显示目的把副本的位置信息设为 loc。

若 loc 为 nil，In 会 panic。

<details><summary>英文原文</summary>

```text
In returns a copy of t representing the same time instant, but with the copy's location information set to loc for display purposes.

In panics if loc is nil.
```

</details>

#### `Time.IsDST`

```go
func (t Time) IsDST() bool
```

IsDST 报告所配置位置的时间是否处于夏令时。

<details><summary>英文原文</summary>

```text
IsDST reports whether the time in the configured location is in Daylight Savings Time.
```

</details>

#### `Time.IsZero`

```go
func (t Time) IsZero() bool
```

IsZero 报告 t 是否表示零值时间瞬间，即公元 1 年 1 月 1 日 00:00:00 UTC。

<details><summary>英文原文</summary>

```text
IsZero reports whether t represents the zero time instant, January 1, year 1, 00:00:00 UTC.
```

</details>

#### `Time.Local`

```go
func (t Time) Local() Time
```

Local 返回把位置设为本地时间的 t。

<details><summary>英文原文</summary>

```text
Local returns t with the location set to local time.
```

</details>

#### `Time.Location`

```go
func (t Time) Location() *Location
```

Location 返回与 t 关联的时区信息。

<details><summary>英文原文</summary>

```text
Location returns the time zone information associated with t.
```

</details>

#### `Time.MarshalBinary`

```go
func (t Time) MarshalBinary() ([]byte, error)
```

MarshalBinary 实现 encoding.BinaryMarshaler 接口。

<details><summary>英文原文</summary>

```text
MarshalBinary implements the encoding.BinaryMarshaler interface.
```

</details>

#### `Time.MarshalJSON`

```go
func (t Time) MarshalJSON() ([]byte, error)
```

MarshalJSON 实现 encoding/json.Marshaler 接口。时间是一个带引号的字符串，采用 RFC 3339 格式并带亚秒精度。若该时间戳无法表示为合法的 RFC 3339（例如年份超出范围），则报告错误。

<details><summary>英文原文</summary>

```text
MarshalJSON implements the encoding/json.Marshaler interface. The time is a quoted string in the RFC 3339 format with sub-second precision. If the timestamp cannot be represented as valid RFC 3339 (e.g., the year is out of range), then an error is reported.
```

</details>

#### `Time.MarshalText`

```go
func (t Time) MarshalText() ([]byte, error)
```

MarshalText 实现 encoding.TextMarshaler 接口。输出与调用 Time.AppendText 方法一致。

更多信息参见 Time.AppendText。

<details><summary>英文原文</summary>

```text
MarshalText implements the encoding.TextMarshaler interface. The output matches that of calling the Time.AppendText method.

See Time.AppendText for more information.
```

</details>

#### `Time.Minute`

```go
func (t Time) Minute() int
```

Minute 返回 t 所指定的这一小时内分钟的偏移，范围为 [0, 59]。

<details><summary>英文原文</summary>

```text
Minute returns the minute offset within the hour specified by t, in the range [0, 59].
```

</details>

#### `Time.Month`

```go
func (t Time) Month() Month
```

Month 返回 t 所指定的月份。

<details><summary>英文原文</summary>

```text
Month returns the month of the year specified by t.
```

</details>

#### `Time.Nanosecond`

```go
func (t Time) Nanosecond() int
```

Nanosecond 返回 t 所指定的这一秒内纳秒的偏移，范围为 [0, 999999999]。

<details><summary>英文原文</summary>

```text
Nanosecond returns the nanosecond offset within the second specified by t, in the range [0, 999999999].
```

</details>

#### `Time.Round`

```go
func (t Time) Round(d Duration) Time
```

Round 返回把 t 舍入到（自零值时间起算的）最接近的 d 的整数倍所得的结果。位于中间的值向上舍入。若 d <= 0，Round 返回去掉了任何单调时钟读数、除此之外保持不变的 t。

Round 把时间当作自零值时间起算的绝对时长来运算，并不针对时间的呈现形式运算。因此 Round(Hour) 可能返回分钟非零的时间，这取决于该时间的 Location。

<details><summary>英文原文</summary>

```text
Round returns the result of rounding t to the nearest multiple of d (since the zero time). The rounding behavior for halfway values is to round up. If d <= 0, Round returns t stripped of any monotonic clock reading but otherwise unchanged.

Round operates on the time as an absolute duration since the zero time; it does not operate on the presentation form of the time. Thus, Round(Hour) may return a time with a non-zero minute, depending on the time's Location.
```

</details>

#### `Time.Second`

```go
func (t Time) Second() int
```

Second 返回 t 所指定的这一分钟内秒的偏移，范围为 [0, 59]。

<details><summary>英文原文</summary>

```text
Second returns the second offset within the minute specified by t, in the range [0, 59].
```

</details>

#### `Time.String`

```go
func (t Time) String() string
```

String 返回按如下格式串格式化后的时间：

    "2006-01-02 15:04:05.999999999 -0700 MST"

若该时间带有单调时钟读数，返回的字符串会在末尾包含一个字段 "m=±<value>"，其中 value 是格式化为十进制秒数的单调时钟读数。

返回的字符串是供调试用的；若需要稳定的序列化表示，请使用 t.MarshalText、t.MarshalBinary，或配合显式格式串使用 t.Format。

<details><summary>英文原文</summary>

```text
String returns the time formatted using the format string

    "2006-01-02 15:04:05.999999999 -0700 MST"

If the time has a monotonic clock reading, the returned string includes a final field "m=±<value>", where value is the monotonic clock reading formatted as a decimal number of seconds.

The returned string is meant for debugging; for a stable serialized representation, use t.MarshalText, t.MarshalBinary, or t.Format with an explicit format string.
```

</details>

#### `Time.Sub`

```go
func (t Time) Sub(u Time) Duration
```

Sub 返回时长 t-u。若结果超出 Duration 可存储的最大（或最小）值，则返回最大（或最小）时长。要用时长 d 计算 t-d，请使用 t.Add(-d)。

<details><summary>英文原文</summary>

```text
Sub returns the duration t-u. If the result exceeds the maximum (or minimum) value that can be stored in a Duration, the maximum (or minimum) duration will be returned. To compute t-d for a duration d, use t.Add(-d).
```

</details>

#### `Time.Truncate`

```go
func (t Time) Truncate(d Duration) Time
```

Truncate 返回把 t 向下舍入到（自零值时间起算的）d 的整数倍所得的结果。若 d <= 0，Truncate 返回去掉了任何单调时钟读数、除此之外保持不变的 t。

Truncate 把时间当作自零值时间起算的绝对时长来运算，并不针对时间的呈现形式运算。因此 Truncate(Hour) 可能返回分钟非零的时间，这取决于该时间的 Location。

<details><summary>英文原文</summary>

```text
Truncate returns the result of rounding t down to a multiple of d (since the zero time). If d <= 0, Truncate returns t stripped of any monotonic clock reading but otherwise unchanged.

Truncate operates on the time as an absolute duration since the zero time; it does not operate on the presentation form of the time. Thus, Truncate(Hour) may return a time with a non-zero minute, depending on the time's Location.
```

</details>

#### `Time.UTC`

```go
func (t Time) UTC() Time
```

UTC 返回把位置设为 UTC 的 t。

<details><summary>英文原文</summary>

```text
UTC returns t with the location set to UTC.
```

</details>

#### `Time.Unix`

```go
func (t Time) Unix() int64
```

Unix 把 t 返回为 Unix 时间，即自 1970 年 1 月 1 日 UTC 起流逝的秒数。结果不依赖于与 t 关联的位置。类 Unix 操作系统常用 32 位秒计数记录时间，但此处方法返回 64 位值，因此对过去或未来数十亿年都有效。

<details><summary>英文原文</summary>

```text
Unix returns t as a Unix time, the number of seconds elapsed since January 1, 1970 UTC. The result does not depend on the location associated with t. Unix-like operating systems often record time as a 32-bit count of seconds, but since the method here returns a 64-bit value it is valid for billions of years into the past or future.
```

</details>

#### `Time.UnixMicro`

```go
func (t Time) UnixMicro() int64
```

UnixMicro 把 t 返回为 Unix 时间，即自 1970 年 1 月 1 日 UTC 起流逝的微秒数。若以微秒计的 Unix 时间无法用 int64 表示（即早于公元 -290307 年或晚于 294246 年的日期），结果未定义。结果不依赖于与 t 关联的位置。

<details><summary>英文原文</summary>

```text
UnixMicro returns t as a Unix time, the number of microseconds elapsed since January 1, 1970 UTC. The result is undefined if the Unix time in microseconds cannot be represented by an int64 (a date before year -290307 or after year 294246). The result does not depend on the location associated with t.
```

</details>

#### `Time.UnixMilli`

```go
func (t Time) UnixMilli() int64
```

UnixMilli 把 t 返回为 Unix 时间，即自 1970 年 1 月 1 日 UTC 起流逝的毫秒数。若以毫秒计的 Unix 时间无法用 int64 表示（即与 1970 年相差超过约 2.92 亿年的日期），结果未定义。结果不依赖于与 t 关联的位置。

<details><summary>英文原文</summary>

```text
UnixMilli returns t as a Unix time, the number of milliseconds elapsed since January 1, 1970 UTC. The result is undefined if the Unix time in milliseconds cannot be represented by an int64 (a date more than 292 million years before or after 1970). The result does not depend on the location associated with t.
```

</details>

#### `Time.UnixNano`

```go
func (t Time) UnixNano() int64
```

UnixNano 把 t 返回为 Unix 时间，即自 1970 年 1 月 1 日 UTC 起流逝的纳秒数。若以纳秒计的 Unix 时间无法用 int64 表示（即早于 1678 年或晚于 2262 年的日期），结果未定义。注意这意味着对零值 Time 调用 UnixNano 的结果是未定义的。结果不依赖于与 t 关联的位置。

<details><summary>英文原文</summary>

```text
UnixNano returns t as a Unix time, the number of nanoseconds elapsed since January 1, 1970 UTC. The result is undefined if the Unix time in nanoseconds cannot be represented by an int64 (a date before the year 1678 or after 2262). Note that this means the result of calling UnixNano on the zero Time is undefined. The result does not depend on the location associated with t.
```

</details>

#### `Time.UnmarshalBinary`

```go
func (t *Time) UnmarshalBinary(data []byte) error
```

UnmarshalBinary 实现 encoding.BinaryUnmarshaler 接口。

<details><summary>英文原文</summary>

```text
UnmarshalBinary implements the encoding.BinaryUnmarshaler interface.
```

</details>

#### `Time.UnmarshalJSON`

```go
func (t *Time) UnmarshalJSON(data []byte) error
```

UnmarshalJSON 实现 encoding/json.Unmarshaler 接口。时间必须是 RFC 3339 格式的带引号字符串。

<details><summary>英文原文</summary>

```text
UnmarshalJSON implements the encoding/json.Unmarshaler interface. The time must be a quoted string in the RFC 3339 format.
```

</details>

#### `Time.UnmarshalText`

```go
func (t *Time) UnmarshalText(data []byte) error
```

UnmarshalText 实现 encoding.TextUnmarshaler 接口。时间必须是 RFC 3339 格式。

<details><summary>英文原文</summary>

```text
UnmarshalText implements the encoding.TextUnmarshaler interface. The time must be in the RFC 3339 format.
```

</details>

#### `Time.Weekday`

```go
func (t Time) Weekday() Weekday
```

Weekday 返回 t 所指定的星期几。

<details><summary>英文原文</summary>

```text
Weekday returns the day of the week specified by t.
```

</details>

#### `Time.Year`

```go
func (t Time) Year() int
```

Year 返回 t 所处的年份。

<details><summary>英文原文</summary>

```text
Year returns the year in which t occurs.
```

</details>

#### `Time.YearDay`

```go
func (t Time) YearDay() int
```

YearDay 返回 t 所指定的一年中的第几天，非闰年范围为 [1,365]，闰年为 [1,366]。

<details><summary>英文原文</summary>

```text
YearDay returns the day of the year specified by t, in the range [1,365] for non-leap years, and [1,366] in leap years.
```

</details>

#### `Time.Zone`

```go
func (t Time) Zone() (name string, offset int)
```

Zone 计算 t 时刻生效的时区，返回该时区的缩写名（如 "CET"）以及自 UTC 以东的偏移秒数。

<details><summary>英文原文</summary>

```text
Zone computes the time zone in effect at time t, returning the abbreviated name of the zone (such as "CET") and its offset in seconds east of UTC.
```

</details>

#### `Time.ZoneBounds`

```go
func (t Time) ZoneBounds() (start, end Time)
```

ZoneBounds 返回 t 时刻生效时区的边界。该时区始于 start，下一个时区始于 end。若该时区始于时间之始，start 会作为零值 Time 返回。若该时区永无止境，end 会作为零值 Time 返回。返回的时间的 Location 与 t 相同。

<details><summary>英文原文</summary>

```text
ZoneBounds returns the bounds of the time zone in effect at time t. The zone begins at start and the next zone begins at end. If the zone begins at the beginning of time, start will be returned as a zero Time. If the zone goes on forever, end will be returned as a zero Time. The Location of the returned times will be the same as t.
```

</details>

### `type Timer`

```go
type Timer struct {
	C <-chan Time
	// Has unexported fields.
}
```

Timer 类型表示单个事件。Timer 到期时，当前时间会被发送到 C，除非该 Timer 是由 AfterFunc 创建的。Timer 必须用 NewTimer 或 AfterFunc 创建。

<details><summary>英文原文</summary>

```text
The Timer type represents a single event. When the Timer expires, the current time will be sent on C, unless the Timer was created by AfterFunc. A Timer must be created with NewTimer or AfterFunc.
```

</details>

*构造与相关函数（包级，返回 `Timer`）—— 共 2 个*

#### `AfterFunc`

```go
func AfterFunc(d Duration, f func()) *Timer
```

AfterFunc 等待时长过去，然后在它自己的 goroutine 中调用 f。它返回一个 Timer，可用其 Stop 方法取消该调用。返回的 Timer 的 C 字段不被使用，其值为 nil。

<details><summary>英文原文</summary>

```text
AfterFunc waits for the duration to elapse and then calls f in its own goroutine. It returns a Timer that can be used to cancel the call using its Stop method. The returned Timer's C field is not used and will be nil.
```

</details>

#### `NewTimer`

```go
func NewTimer(d Duration) *Timer
```

NewTimer 创建一个新的 Timer，它会在至少经过时长 d 之后在其 channel 上发送当前时间。

在 Go 1.23 之前，垃圾回收器不会回收尚未到期或尚未停止的计时器，因此代码常常在调用 NewTimer 之后立即 defer t.Stop，以便不再需要该计时器时它能被回收。自 Go 1.23 起，垃圾回收器可以回收无人引用的计时器，即使它们尚未到期或尚未被停止。Stop 方法不再需要用来协助垃圾回收。（代码当然仍可能因为其他原因想调用 Stop 来停止计时器。）

在 Go 1.23 之前，与 Timer 关联的 channel 是异步的（有缓冲，容量为 1），这意味着即使在 Timer.Stop 或 Timer.Reset 返回之后，仍可能接收到陈旧的时间值。自 Go 1.23 起，该 channel 是同步的（无缓冲，容量为 0），消除了出现这类陈旧值的可能。

GODEBUG 设置 asynctimerchan=1 会恢复 Go 1.23 之前的两种行为：设置后，未到期的计时器不会被垃圾回收，channel 也会带缓冲容量。该设置可能在 Go 1.27 或之后被移除。

<details><summary>英文原文</summary>

```text
NewTimer creates a new Timer that will send the current time on its channel after at least duration d.

Before Go 1.23, the garbage collector did not recover timers that had not yet expired or been stopped, so code often immediately deferred t.Stop after calling NewTimer, to make the timer recoverable when it was no longer needed. As of Go 1.23, the garbage collector can recover unreferenced timers, even if they haven't expired or been stopped. The Stop method is no longer necessary to help the garbage collector. (Code may of course still want to call Stop to stop the timer for other reasons.)

Before Go 1.23, the channel associated with a Timer was asynchronous (buffered, capacity 1), which meant that stale time values could be received even after Timer.Stop or Timer.Reset returned. As of Go 1.23, the channel is synchronous (unbuffered, capacity 0), eliminating the possibility of those stale values.

The GODEBUG setting asynctimerchan=1 restores both pre-Go 1.23 behaviors: when set, unexpired timers won't be garbage collected, and channels will have buffered capacity. This setting may be removed in Go 1.27 or later.
```

</details>

#### `Timer.Reset`

```go
func (t *Timer) Reset(d Duration) bool
```

Reset 把计时器改为在时长 d 之后到期。若该计时器此前处于活动状态则返回 true，若已到期或已停止则返回 false。

对于用 AfterFunc(d, f) 创建的基于函数的计时器，Reset 要么重新安排 f 的运行时间（此时 Reset 返回 true），要么安排 f 再次运行（此时返回 false）。当 Reset 返回 false 时，Reset 既不会等待先前的 f 完成后再返回，也不保证随后运行 f 的 goroutine 不会与先前那个并发运行。若调用方需要知道先前那次 f 是否已完成，必须显式与 f 协调。

对于用 NewTimer 创建的基于 channel 的计时器，自 Go 1.23 起，在 Reset 返回之后对 t.C 的任何接收都保证不会收到与先前计时器设置相对应的时间值；若程序尚未从 t.C 接收过且计时器正在运行，Reset 保证返回 true。在 Go 1.23 之前，使用 Reset 的唯一安全方式是先调用 Timer.Stop 并显式排干计时器。更多细节参见 NewTimer 的文档。

<details><summary>英文原文</summary>

```text
Reset changes the timer to expire after duration d. It returns true if the timer had been active, false if the timer had expired or been stopped.

For a func-based timer created with AfterFunc(d, f), Reset either reschedules when f will run, in which case Reset returns true, or schedules f to run again, in which case it returns false. When Reset returns false, Reset neither waits for the prior f to complete before returning nor does it guarantee that the subsequent goroutine running f does not run concurrently with the prior one. If the caller needs to know whether the prior execution of f is completed, it must coordinate with f explicitly.

For a chan-based timer created with NewTimer, as of Go 1.23, any receive from t.C after Reset has returned is guaranteed not to receive a time value corresponding to the previous timer settings; if the program has not received from t.C already and the timer is running, Reset is guaranteed to return true. Before Go 1.23, the only safe way to use Reset was to call Timer.Stop and explicitly drain the timer first. See the NewTimer documentation for more details.
```

</details>

#### `Timer.Stop`

```go
func (t *Timer) Stop() bool
```

Stop 阻止该 Timer 触发。若本次调用停止了计时器则返回 true，若计时器已到期或已停止则返回 false。

对于用 AfterFunc(d, f) 创建的基于函数的计时器，若 t.Stop 返回 false，则该计时器已到期且函数 f 已在它自己的 goroutine 中启动；Stop 不会等待 f 完成后再返回。若调用方需要知道 f 是否已完成，必须显式与 f 协调。

对于用 NewTimer(d) 创建的基于 channel 的计时器，自 Go 1.23 起，在 Stop 返回之后对 t.C 的任何接收都保证会阻塞，而不会收到 Stop 之前的陈旧时间值；若程序尚未从 t.C 接收过且计时器正在运行，Stop 保证返回 true。在 Go 1.23 之前，使用 Stop 的唯一安全方式是在 Stop 返回 false 时插入一次额外的 <-t.C 来排干可能存在的陈旧值。更多细节参见 NewTimer 的文档。

<details><summary>英文原文</summary>

```text
Stop prevents the Timer from firing. It returns true if the call stops the timer, false if the timer has already expired or been stopped.

For a func-based timer created with AfterFunc(d, f), if t.Stop returns false, then the timer has already expired and the function f has been started in its own goroutine; Stop does not wait for f to complete before returning. If the caller needs to know whether f is completed, it must coordinate with f explicitly.

For a chan-based timer created with NewTimer(d), as of Go 1.23, any receive from t.C after Stop has returned is guaranteed to block rather than receive a stale time value from before the Stop; if the program has not received from t.C already and the timer is running, Stop is guaranteed to return true. Before Go 1.23, the only safe way to use Stop was insert an extra <-t.C if Stop returned false to drain a potential stale value. See the NewTimer documentation for more details.
```

</details>

### `type Weekday`

```go
type Weekday int
```

Weekday 指定一周中的某天（周日 = 0，……）。

<details><summary>英文原文</summary>

```text
A Weekday specifies a day of the week (Sunday = 0, ...).
```

</details>

```go
const (
	Sunday Weekday = iota
	Monday
	Tuesday
	Wednesday
	Thursday
	Friday
	Saturday
)
```

#### `Weekday.String`

```go
func (d Weekday) String() string
```

String 返回该天的英文名称（"Sunday"、"Monday"、……）。

<details><summary>英文原文</summary>

```text
String returns the English name of the day ("Sunday", "Monday", ...).
```

</details>

---

## 七、官方示例

共 46 个示例，其中 39 个带 `// Output:` 注释会被 `go test` 实际执行并比对输出，其余只参与编译。

### 一、时长 Duration

*time.Duration 的解析、换算、舍入与度量。　共 14 例*

#### `Duration`

**要点**：用 time.Now() 前后取差，演示 time.Duration 度量一段代码的耗时（例中 expensiveCall 是空函数，运行耗时取决于机器）。

```go
func ExampleDuration() {
	t0 := time.Now()
	expensiveCall()
	t1 := time.Now()
	fmt.Printf("The call took %v to run.\n", t1.Sub(t0))
```

> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。

#### `Duration.Round`

**要点**：把 1h15m30.918273645s 分别按 1ns/1µs/1ms/1s/2s/1m/10m/1h 八档四舍五入，展示 Round 的进位规则。

```go
func ExampleDuration_Round() {
	d, err := time.ParseDuration("1h15m30.918273645s")
	if err != nil {
		panic(err)
	}

	round := []time.Duration{
		time.Nanosecond,
		time.Microsecond,
		time.Millisecond,
		time.Second,
		2 * time.Second,
		time.Minute,
		10 * time.Minute,
		time.Hour,
	}

	for _, r := range round {
		fmt.Printf("d.Round(%6s) = %s\n", r, d.Round(r).String())
	}
```

**输出**

```text
d.Round(   1ns) = 1h15m30.918273645s
d.Round(   1µs) = 1h15m30.918274s
d.Round(   1ms) = 1h15m30.918s
d.Round(    1s) = 1h15m31s
d.Round(    2s) = 1h15m30s
d.Round(  1m0s) = 1h16m0s
d.Round( 10m0s) = 1h20m0s
d.Round(1h0m0s) = 1h0m0s
```

#### `Duration.Truncate`

**要点**：同一时长按八档截断，与 Round 对照——Truncate 只向零方向丢弃、绝不进位。

```go
func ExampleDuration_Truncate() {
	d, err := time.ParseDuration("1h15m30.918273645s")
	if err != nil {
		panic(err)
	}

	trunc := []time.Duration{
		time.Nanosecond,
		time.Microsecond,
		time.Millisecond,
		time.Second,
		2 * time.Second,
		time.Minute,
		10 * time.Minute,
		time.Hour,
	}

	for _, t := range trunc {
		fmt.Printf("d.Truncate(%6s) = %s\n", t, d.Truncate(t).String())
	}
```

**输出**

```text
d.Truncate(   1ns) = 1h15m30.918273645s
d.Truncate(   1µs) = 1h15m30.918273s
d.Truncate(   1ms) = 1h15m30.918s
d.Truncate(    1s) = 1h15m30s
d.Truncate(    2s) = 1h15m30s
d.Truncate(  1m0s) = 1h15m0s
d.Truncate( 10m0s) = 1h10m0s
d.Truncate(1h0m0s) = 1h0m0s
```

#### `Duration.String`

**要点**：演示 Duration 的默认字符串格式：按最大单位起写、省略为零的中间分量（1h2m0.3s），不足 1 秒时用 ms 等单位。

```go
func ExampleDuration_String() {
	fmt.Println(1*time.Hour + 2*time.Minute + 300*time.Millisecond)
	fmt.Println(300 * time.Millisecond)
```

**输出**

```text
1h2m0.3s
300ms
```

#### `ParseDuration`

**要点**：解析 "10h"、"1h10m10s"、"1µs"；并特别说明包同时接受常见但不规范的微秒前缀 u（"1us"）。

```go
func ExampleParseDuration() {
	hours, _ := time.ParseDuration("10h")
	complex, _ := time.ParseDuration("1h10m10s")
	micro, _ := time.ParseDuration("1µs")
	// The package also accepts the incorrect but common prefix u for micro.
	micro2, _ := time.ParseDuration("1us")

	fmt.Println(hours)
	fmt.Println(complex)
	fmt.Printf("There are %.0f seconds in %v.\n", complex.Seconds(), complex)
	fmt.Printf("There are %d nanoseconds in %v.\n", micro.Nanoseconds(), micro)
	fmt.Printf("There are %6.2e seconds in %v.\n", micro2.Seconds(), micro2)
```

**输出**

```text
10h0m0s
1h10m10s
There are 4210 seconds in 1h10m10s.
There are 1000 nanoseconds in 1µs.
There are 1.00e-06 seconds in 1µs.
```

#### `Duration.Abs`

**要点**：取时长绝对值；边界情况：MinInt64 取绝对值后等于 MaxInt64（因为溢出饱和）。

```go
func ExampleDuration_Abs() {
	positiveDuration := 5 * time.Second
	negativeDuration := -3 * time.Second
	minInt64CaseDuration := time.Duration(math.MinInt64)

	absPositive := positiveDuration.Abs()
	absNegative := negativeDuration.Abs()
	absSpecial := minInt64CaseDuration.Abs() == time.Duration(math.MaxInt64)

	fmt.Printf("Absolute value of positive duration: %v\n", absPositive)
	fmt.Printf("Absolute value of negative duration: %v\n", absNegative)
	fmt.Printf("Absolute value of MinInt64 equal to MaxInt64: %t\n", absSpecial)
```

**输出**

```text
Absolute value of positive duration: 5s
Absolute value of negative duration: 3s
Absolute value of MinInt64 equal to MaxInt64: true
```

#### `Duration.Hours`

**要点**：把 4h30m 换算成小时数，返回浮点数 4.5。

```go
func ExampleDuration_Hours() {
	h, _ := time.ParseDuration("4h30m")
	fmt.Printf("I've got %.1f hours of work left.", h.Hours())
```

**输出**

```text
I've got 4.5 hours of work left.
```

#### `Duration.Minutes`

**要点**：把 1h30m 换算成分钟数，返回 90。

```go
func ExampleDuration_Minutes() {
	m, _ := time.ParseDuration("1h30m")
	fmt.Printf("The movie is %.0f minutes long.", m.Minutes())
```

**输出**

```text
The movie is 90 minutes long.
```

#### `Duration.Seconds`

**要点**：把 1m30s 换算成秒数，返回 90。

```go
func ExampleDuration_Seconds() {
	m, _ := time.ParseDuration("1m30s")
	fmt.Printf("Take off in t-%.0f seconds.", m.Seconds())
```

**输出**

```text
Take off in t-90 seconds.
```

#### `Duration.Milliseconds`

**要点**：把 1s 换算成毫秒数，返回整数 1000。

```go
func ExampleDuration_Milliseconds() {
	u, _ := time.ParseDuration("1s")
	fmt.Printf("One second is %d milliseconds.\n", u.Milliseconds())
```

**输出**

```text
One second is 1000 milliseconds.
```

#### `Duration.Microseconds`

**要点**：把 1s 换算成微秒数，返回整数 1000000。

```go
func ExampleDuration_Microseconds() {
	u, _ := time.ParseDuration("1s")
	fmt.Printf("One second is %d microseconds.\n", u.Microseconds())
```

**输出**

```text
One second is 1000000 microseconds.
```

#### `Duration.Nanoseconds`

**要点**：把 1µs 换算成纳秒数，返回 1000。

```go
func ExampleDuration_Nanoseconds() {
	u, _ := time.ParseDuration("1µs")
	fmt.Printf("One microsecond is %d nanoseconds.\n", u.Nanoseconds())
```

**输出**

```text
One microsecond is 1000 nanoseconds.
```

#### `Since`

**要点**：time.Since(start) 是"取当前时间减起点"的简写，用于度量耗时。

```go
func ExampleSince() {
	start := time.Now()
	expensiveCall()
	elapsed := time.Since(start)
	fmt.Printf("The call took %v to run.\n", elapsed)
```

> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。

#### `Until`

**要点**：计算距离未来时刻还剩多久，例中用 math.Ceil 把结果向上取整成整秒。

```go
func ExampleUntil() {
	futureTime := time.Now().Add(5 * time.Second)
	durationUntil := time.Until(futureTime)
	fmt.Printf("Duration until future time: %.0f seconds", math.Ceil(durationUntil.Seconds()))
```

**输出**

```text
Duration until future time: 5 seconds
```

### 二、时间的构造与拆解

*创建 time.Time、从时间戳互转、以及取回年月日。　共 10 例*

#### `Date`

**要点**：用 time.Date 构造一个 UTC 时刻，再用 t.Local() 转成"本地时区"输出。注意输出 PST 是测试套件造成的：time 包测试的 init() 会调用 ForceUSPacificForTesting() 把 time.Local 固定为 US/Pacific（详见文末附录），并非你的机器时区。

```go
func ExampleDate() {
	t := time.Date(2009, time.November, 10, 23, 0, 0, 0, time.UTC)
	fmt.Printf("Go launched at %s\n", t.Local())
```

**输出**

```text
Go launched at 2009-11-10 15:00:00 -0800 PST
```

#### `Month`

**要点**：从 time.Now().Date() 取出月和日，演示与 time.Month 常量（如 time.November）比较。示例无输出。

```go
func ExampleMonth() {
	_, month, day := time.Now().Date()
	if month == time.November && day == 10 {
		fmt.Println("Happy Go day!")
	}
```

> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。

#### `Time.Date`

**要点**：从一个 Time 拆出年、月、日三个返回值（月为 time.Month 类型，打印为 February）。

```go
func ExampleTime_Date() {
	d := time.Date(2000, 2, 1, 12, 30, 0, 0, time.UTC)
	year, month, day := d.Date()

	fmt.Printf("year = %v\n", year)
	fmt.Printf("month = %v\n", month)
	fmt.Printf("day = %v\n", day)
```

**输出**

```text
year = 2000
month = February
day = 1
```

#### `Time.Day`

**要点**：取出该时刻是当月第几天。

```go
func ExampleTime_Day() {
	d := time.Date(2000, 2, 1, 12, 30, 0, 0, time.UTC)
	day := d.Day()

	fmt.Printf("day = %v\n", day)
```

**输出**

```text
day = 1
```

#### `Parse`

**要点**：演示带时区与不带时区两种布局的解析：布局中无时区信息时结果按 UTC 解释；并展示把布局常量本身当时间值去解析会返回 extra text 错误。

```go
func ExampleParse() {
	// See the example for Time.Format for a thorough description of how
	// to define the layout string to parse a time.Time value; Parse and
	// Format use the same model to describe their input and output.

	// longForm shows by example how the reference time would be represented in
	// the desired layout.
	const longForm = "Jan 2, 2006 at 3:04pm (MST)"
	t, _ := time.Parse(longForm, "Feb 3, 2013 at 7:54pm (PST)")
	fmt.Println(t)

	// shortForm is another way the reference time would be represented
	// in the desired layout; it has no time zone present.
	// Note: without explicit zone, returns time in UTC.
	const shortForm = "2006-Jan-02"
	t, _ = time.Parse(shortForm, "2013-Feb-03")
	fmt.Println(t)

	// Some valid layouts are invalid time values, due to format specifiers
	// such as _ for space padding and Z for zone information.
	// For example the RFC3339 layout 2006-01-02T15:04:05Z07:00
	// contains both Z and a time zone offset in order to handle both valid options:
	// 2006-01-02T15:04:05Z
	// 2006-01-02T15:04:05+07:00
	t, _ = time.Parse(time.RFC3339, "2006-01-02T15:04:05Z")
	fmt.Println(t)
	t, _ = time.Parse(time.RFC3339, "2006-01-02T15:04:05+07:00")
	fmt.Println(t)
	_, err := time.Parse(time.RFC3339, time.RFC3339)
	fmt.Println("error", err) // Returns an error as the layout is not a valid time value
```

**输出**

```text
2013-02-03 19:54:00 -0800 PST
2013-02-03 00:00:00 +0000 UTC
2006-01-02 15:04:05 +0000 UTC
2006-01-02 15:04:05 +0700 +0700
error parsing time "2006-01-02T15:04:05Z07:00": extra text: "07:00"
```

#### `ParseInLocation`

**要点**：与 Parse 类似，但把"不含时区信息"的输入解释为指定 Location 的时间（此处 Europe/Berlin，输出带 CEST）。

```go
func ExampleParseInLocation() {
	loc, _ := time.LoadLocation("Europe/Berlin")

	// This will look for the name CEST in the Europe/Berlin time zone.
	const longForm = "Jan 2, 2006 at 3:04pm (MST)"
	t, _ := time.ParseInLocation(longForm, "Jul 9, 2012 at 5:02am (CEST)", loc)
	fmt.Println(t)

	// Note: without explicit zone, returns time in given location.
	const shortForm = "2006-Jan-02"
	t, _ = time.ParseInLocation(shortForm, "2012-Jul-09", loc)
	fmt.Println(t)
```

**输出**

```text
2012-07-09 05:02:00 +0200 CEST
2012-07-09 00:00:00 +0200 CEST
```

#### `Unix`

**要点**：time.Unix(sec, nsec) 与 Time.Unix() 的互转：秒级时间戳 ↔ time.Time。

```go
func ExampleUnix() {
	unixTime := time.Date(2009, time.November, 10, 23, 0, 0, 0, time.UTC)
	fmt.Println(unixTime.Unix())
	t := time.Unix(unixTime.Unix(), 0).UTC()
	fmt.Println(t)
```

**输出**

```text
1257894000
2009-11-10 23:00:00 +0000 UTC
```

#### `UnixMicro`

**要点**：微秒精度 Unix 时间戳的互转（time.UnixMicro ↔ Time.UnixMicro）。

```go
func ExampleUnixMicro() {
	umt := time.Date(2009, time.November, 10, 23, 0, 0, 0, time.UTC)
	fmt.Println(umt.UnixMicro())
	t := time.UnixMicro(umt.UnixMicro()).UTC()
	fmt.Println(t)
```

**输出**

```text
1257894000000000
2009-11-10 23:00:00 +0000 UTC
```

#### `UnixMilli`

**要点**：毫秒精度 Unix 时间戳的互转（time.UnixMilli ↔ Time.UnixMilli）。

```go
func ExampleUnixMilli() {
	umt := time.Date(2009, time.November, 10, 23, 0, 0, 0, time.UTC)
	fmt.Println(umt.UnixMilli())
	t := time.UnixMilli(umt.UnixMilli()).UTC()
	fmt.Println(t)
```

**输出**

```text
1257894000000
2009-11-10 23:00:00 +0000 UTC
```

#### `Time.Unix`

**要点**：同一个时刻（1e9 秒）用三种参数写法构造，并演示从 Time 反向取出秒与纳秒时间戳。

```go
func ExampleTime_Unix() {
	// 1 billion seconds of Unix, three ways.
	fmt.Println(time.Unix(1e9, 0).UTC())     // 1e9 seconds
	fmt.Println(time.Unix(0, 1e18).UTC())    // 1e18 nanoseconds
	fmt.Println(time.Unix(2e9, -1e18).UTC()) // 2e9 seconds - 1e18 nanoseconds

	t := time.Date(2001, time.September, 9, 1, 46, 40, 0, time.UTC)
	fmt.Println(t.Unix())     // seconds since 1970
	fmt.Println(t.UnixNano()) // nanoseconds since 1970
```

**输出**

```text
2001-09-09 01:46:40 +0000 UTC
2001-09-09 01:46:40 +0000 UTC
2001-09-09 01:46:40 +0000 UTC
1000000000
1000000000000000000
```

### 三、时区与 Location

*时区的加载与手工构造，以及时区对相等性判断的影响。　共 3 例*

#### `FixedZone`

**要点**：用固定偏移（UTC-8）构造时区，并按 RFC822 布局格式化输出。

```go
func ExampleFixedZone() {
	loc := time.FixedZone("UTC-8", -8*60*60)
	t := time.Date(2009, time.November, 10, 23, 0, 0, 0, loc)
	fmt.Println("The time is:", t.Format(time.RFC822))
```

**输出**

```text
The time is: 10 Nov 09 23:00 UTC-8
```

#### `LoadLocation`

**要点**：从系统时区数据库加载 America/Los_Angeles 并做时区转换，输出含夏令时缩写 PDT。

```go
func ExampleLoadLocation() {
	location, err := time.LoadLocation("America/Los_Angeles")
	if err != nil {
		panic(err)
	}

	timeInUTC := time.Date(2018, 8, 30, 12, 0, 0, 0, time.UTC)
	fmt.Println(timeInUTC.In(location))
```

**输出**

```text
2018-08-30 05:00:00 -0700 PDT
```

#### `Location`

**要点**：用 time.FixedZone 手工构造"北京时间"（UTC+8 固定偏移），并演示不同 Location 表示的同一时刻 Equal 为 true。

```go
func ExampleLocation() {
	// China doesn't have daylight saving. It uses a fixed 8 hour offset from UTC.
	secondsEastOfUTC := int((8 * time.Hour).Seconds())
	beijing := time.FixedZone("Beijing Time", secondsEastOfUTC)

	// If the system has a timezone database present, it's possible to load a location
	// from that, e.g.:
	//    newYork, err := time.LoadLocation("America/New_York")

	// Creating a time requires a location. Common locations are time.Local and time.UTC.
	timeInUTC := time.Date(2009, 1, 1, 12, 0, 0, 0, time.UTC)
	sameTimeInBeijing := time.Date(2009, 1, 1, 20, 0, 0, 0, beijing)

	// Although the UTC clock time is 1200 and the Beijing clock time is 2000, Beijing is
	// 8 hours ahead so the two dates actually represent the same instant.
	timesAreEqual := timeInUTC.Equal(sameTimeInBeijing)
	fmt.Println(timesAreEqual)
```

**输出**

```text
true
```

### 四、格式化与序列化

*布局串规则、默认字符串格式、以及三种 Append 系列接口。　共 7 例*

#### `Time.Format`

**要点**：最完整的格式化示例。① 预定义布局常量（UnixDate、Kitchen 等）的用法；② 时区影响输出（同一时刻在 UTC 与 Asia/Shanghai 下不同）；③ 布局串里小数秒写 0 会定宽补零、写 9 会去掉末尾零。

```go
func ExampleTime_Format() {
	// Parse a time value from a string in the standard Unix format.
	t, err := time.Parse(time.UnixDate, "Wed Feb 25 11:06:39 PST 2015")
	if err != nil { // Always check errors even if they should not happen.
		panic(err)
	}

	tz, err := time.LoadLocation("Asia/Shanghai")
	if err != nil { // Always check errors even if they should not happen.
		panic(err)
	}

	// time.Time's Stringer method is useful without any format.
	fmt.Println("default format:", t)

	// Predefined constants in the package implement common layouts.
	fmt.Println("Unix format:", t.Format(time.UnixDate))

	// The time zone attached to the time value affects its output.
	fmt.Println("Same, in UTC:", t.UTC().Format(time.UnixDate))

	fmt.Println("in Shanghai with seconds:", t.In(tz).Format("2006-01-02T15:04:05 -070000"))

	fmt.Println("in Shanghai with colon seconds:", t.In(tz).Format("2006-01-02T15:04:05 -07:00:00"))

	// The rest of this function demonstrates the properties of the
	// layout string used in the format.

	// The layout string used by the Parse function and Format method
	// shows by example how the reference time should be represented.
	// We stress that one must show how the reference time is formatted,
	// not a time of the user's choosing. Thus each layout string is a
	// representation of the time stamp,
	//	Jan 2 15:04:05 2006 MST
	// An easy way to remember this value is that it holds, when presented
	// in this order, the values (lined up with the elements above):
	//	  1 2  3  4  5    6  -7
	// There are some wrinkles illustrated below.

	// Most uses of Format and Parse use constant layout strings such as
	// the ones defined in this package, but the interface is flexible,
	// as these examples show.

	// Define a helper function to make the examples' output look nice.
	do := func(name, layout, want string) {
		got := t.Format(layout)
		if want != got {
			fmt.Printf("error: for %q got %q; expected %q\n", layout, got, want)
			return
		}
		fmt.Printf("%-16s %q gives %q\n", name, layout, got)
	}

	// Print a header in our output.
	fmt.Printf("\nFormats:\n\n")

	// Simple starter examples.
	do("Basic full date", "Mon Jan 2 15:04:05 MST 2006", "Wed Feb 25 11:06:39 PST 2015")
	do("Basic short date", "2006/01/02", "2015/02/25")

	// The hour of the reference time is 15, or 3PM. The layout can express
	// it either way, and since our value is the morning we should see it as
	// an AM time. We show both in one format string. Lower case too.
	do("AM/PM", "3PM==3pm==15h", "11AM==11am==11h")

	// When parsing, if the seconds value is followed by a decimal point
	// and some digits, that is taken as a fraction of a second even if
	// the layout string does not represent the fractional second.
	// Here we add a fractional second to our time value used above.
	t, err = time.Parse(time.UnixDate, "Wed Feb 25 11:06:39.1234 PST 2015")
	if err != nil {
		panic(err)
	}
	// It does not appear in the output if the layout string does not contain
	// a representation of the fractional second.
	do("No fraction", time.UnixDate, "Wed Feb 25 11:06:39 PST 2015")

	// Fractional seconds can be printed by adding a run of 0s or 9s after
	// a decimal point in the seconds value in the layout string.
	// If the layout digits are 0s, the fractional second is of the specified
	// width. Note that the output has a trailing zero.
	do("0s for fraction", "15:04:05.00000", "11:06:39.12340")

	// If the fraction in the layout is 9s, trailing zeros are dropped.
	do("9s for fraction", "15:04:05.99999999", "11:06:39.1234")
```

**输出**

```text
default format: 2015-02-25 11:06:39 -0800 PST
Unix format: Wed Feb 25 11:06:39 PST 2015
Same, in UTC: Wed Feb 25 19:06:39 UTC 2015
in Shanghai with seconds: 2015-02-26T03:06:39 +080000
in Shanghai with colon seconds: 2015-02-26T03:06:39 +08:00:00

Formats:

Basic full date  "Mon Jan 2 15:04:05 MST 2006" gives "Wed Feb 25 11:06:39 PST 2015"
Basic short date "2006/01/02" gives "2015/02/25"
AM/PM            "3PM==3pm==15h" gives "11AM==11am==11h"
No fraction      "Mon Jan _2 15:04:05 MST 2006" gives "Wed Feb 25 11:06:39 PST 2015"
0s for fraction  "15:04:05.00000" gives "11:06:39.12340"
9s for fraction  "15:04:05.99999999" gives "11:06:39.1234"
```

#### `Time.Format (Pad)`

**要点**：演示日期补位：布局里 _2 用空格补齐、02 用零补齐、2 不补齐；宽度已够时自动抑制补位（如秒 39 无需补）。

```go
func ExampleTime_Format_pad() {
	// Parse a time value from a string in the standard Unix format.
	t, err := time.Parse(time.UnixDate, "Sat Mar 7 11:06:39 PST 2015")
	if err != nil { // Always check errors even if they should not happen.
		panic(err)
	}

	// Define a helper function to make the examples' output look nice.
	do := func(name, layout, want string) {
		got := t.Format(layout)
		if want != got {
			fmt.Printf("error: for %q got %q; expected %q\n", layout, got, want)
			return
		}
		fmt.Printf("%-16s %q gives %q\n", name, layout, got)
	}

	// The predefined constant Unix uses an underscore to pad the day.
	do("Unix", time.UnixDate, "Sat Mar  7 11:06:39 PST 2015")

	// For fixed-width printing of values, such as the date, that may be one or
	// two characters (7 vs. 07), use an _ instead of a space in the layout string.
	// Here we print just the day, which is 2 in our layout string and 7 in our
	// value.
	do("No pad", "<2>", "<7>")

	// An underscore represents a space pad, if the date only has one digit.
	do("Spaces", "<_2>", "< 7>")

	// A "0" indicates zero padding for single-digit values.
	do("Zeros", "<02>", "<07>")

	// If the value is already the right width, padding is not used.
	// For instance, the second (05 in the reference time) in our value is 39,
	// so it doesn't need padding, but the minutes (04, 06) does.
	do("Suppressed pad", "04:05", "06:39")
```

**输出**

```text
Unix             "Mon Jan _2 15:04:05 MST 2006" gives "Sat Mar  7 11:06:39 PST 2015"
No pad           "<2>" gives "<7>"
Spaces           "<_2>" gives "< 7>"
Zeros            "<02>" gives "<07>"
Suppressed pad   "04:05" gives "06:39"
```

#### `Time.String`

**要点**：演示 String() 的默认布局；纳秒为零时不输出小数部分，非零时补足 9 位。

```go
func ExampleTime_String() {
	timeWithNanoseconds := time.Date(2000, 2, 1, 12, 13, 14, 15, time.UTC)
	withNanoseconds := timeWithNanoseconds.String()

	timeWithoutNanoseconds := time.Date(2000, 2, 1, 12, 13, 14, 0, time.UTC)
	withoutNanoseconds := timeWithoutNanoseconds.String()

	fmt.Printf("withNanoseconds = %v\n", string(withNanoseconds))
	fmt.Printf("withoutNanoseconds = %v\n", string(withoutNanoseconds))
```

**输出**

```text
withNanoseconds = 2000-02-01 12:13:14.000000015 +0000 UTC
withoutNanoseconds = 2000-02-01 12:13:14 +0000 UTC
```

#### `Time.GoString`

**要点**：输出可粘贴回 Go 代码的字面量形式 time.Date(2009, time.November, 10, ...)，便于调试与 go vet 识别。

```go
func ExampleTime_GoString() {
	t := time.Date(2009, time.November, 10, 23, 0, 0, 0, time.UTC)
	fmt.Println(t.GoString())
	t = t.Add(1 * time.Minute)
	fmt.Println(t.GoString())
	t = t.AddDate(0, 1, 0)
	fmt.Println(t.GoString())
	t, _ = time.Parse("Jan 2, 2006 at 3:04pm (MST)", "Feb 3, 2013 at 7:54pm (UTC)")
	fmt.Println(t.GoString())
```

**输出**

```text
time.Date(2009, time.November, 10, 23, 0, 0, 0, time.UTC)
time.Date(2009, time.November, 10, 23, 1, 0, 0, time.UTC)
time.Date(2009, time.December, 10, 23, 1, 0, 0, time.UTC)
time.Date(2013, time.February, 3, 19, 54, 0, 0, time.UTC)
```

#### `Time.AppendFormat`

**要点**：把格式化结果追加到已有字节切片后面，避免额外分配内存。

```go
func ExampleTime_AppendFormat() {
	t := time.Date(2017, time.November, 4, 11, 0, 0, 0, time.UTC)
	text := []byte("Time: ")

	text = t.AppendFormat(text, time.Kitchen)
	fmt.Println(string(text))
```

**输出**

```text
Time: 11:00AM
```

#### `Time.AppendText`

**要点**：AppendText 写出 RFC 3339 纳秒精度文本（带 T 与 Z 后缀）。

```go
func ExampleTime_AppendText() {
	t := time.Date(2025, 4, 1, 15, 30, 45, 123456789, time.UTC)

	buffer := []byte("t: ")

	buffer, err := t.AppendText(buffer)
	if err != nil {
		panic(err)
	}

	fmt.Printf("%s\n", buffer)
```

**输出**

```text
t: 2025-04-01T15:30:45.123456789Z
```

#### `Time.AppendBinary`

**要点**：二进制序列化往返：AppendBinary 写入缓冲区，UnmarshalBinary 读回，验证与原值相等。

```go
func ExampleTime_AppendBinary() {
	t := time.Date(2025, 4, 1, 15, 30, 45, 123456789, time.UTC)

	var buffer []byte
	buffer, err := t.AppendBinary(buffer)
	if err != nil {
		panic(err)
	}

	var parseTime time.Time
	err = parseTime.UnmarshalBinary(buffer[:])
	if err != nil {
		panic(err)
	}

	fmt.Printf("t: %v\n", t)
	fmt.Printf("parseTime: %v\n", parseTime)
	fmt.Printf("equal: %v\n", parseTime.Equal(t))
```

**输出**

```text
t: 2025-04-01 15:30:45.123456789 +0000 UTC
parseTime: 2025-04-01 15:30:45.123456789 +0000 UTC
equal: true
```

### 五、运算、舍入与比较

*时刻的加减、按刻度舍入、以及时刻比较。　共 8 例*

#### `Time.Add`

**要点**：在起点上叠加秒/分/时/天的 Duration，展示 Add 只做时间轴平移、不处理"日历日"语义。

```go
func ExampleTime_Add() {
	start := time.Date(2009, 1, 1, 12, 0, 0, 0, time.UTC)
	afterTenSeconds := start.Add(time.Second * 10)
	afterTenMinutes := start.Add(time.Minute * 10)
	afterTenHours := start.Add(time.Hour * 10)
	afterTenDays := start.Add(time.Hour * 24 * 10)

	fmt.Printf("start = %v\n", start)
	fmt.Printf("start.Add(time.Second * 10) = %v\n", afterTenSeconds)
	fmt.Printf("start.Add(time.Minute * 10) = %v\n", afterTenMinutes)
	fmt.Printf("start.Add(time.Hour * 10) = %v\n", afterTenHours)
	fmt.Printf("start.Add(time.Hour * 24 * 10) = %v\n", afterTenDays)
```

**输出**

```text
start = 2009-01-01 12:00:00 +0000 UTC
start.Add(time.Second * 10) = 2009-01-01 12:00:10 +0000 UTC
start.Add(time.Minute * 10) = 2009-01-01 12:10:00 +0000 UTC
start.Add(time.Hour * 10) = 2009-01-01 22:00:00 +0000 UTC
start.Add(time.Hour * 24 * 10) = 2009-01-11 12:00:00 +0000 UTC
```

#### `Time.AddDate`

**要点**：按"年/月/日"叠加；关键提醒：跨夏令时切换的一天按 AddDate 推进只有 23 小时（UTC 下仍是 24h）。

```go
func ExampleTime_AddDate() {
	start := time.Date(2023, 03, 25, 12, 0, 0, 0, time.UTC)
	oneDayLater := start.AddDate(0, 0, 1)
	dayDuration := oneDayLater.Sub(start)
	oneMonthLater := start.AddDate(0, 1, 0)
	oneYearLater := start.AddDate(1, 0, 0)

	zurich, err := time.LoadLocation("Europe/Zurich")
	if err != nil {
		panic(err)
	}
	// This was the day before a daylight saving time transition in Zürich.
	startZurich := time.Date(2023, 03, 25, 12, 0, 0, 0, zurich)
	oneDayLaterZurich := startZurich.AddDate(0, 0, 1)
	dayDurationZurich := oneDayLaterZurich.Sub(startZurich)

	fmt.Printf("oneDayLater: start.AddDate(0, 0, 1) = %v\n", oneDayLater)
	fmt.Printf("oneMonthLater: start.AddDate(0, 1, 0) = %v\n", oneMonthLater)
	fmt.Printf("oneYearLater: start.AddDate(1, 0, 0) = %v\n", oneYearLater)
	fmt.Printf("oneDayLaterZurich: startZurich.AddDate(0, 0, 1) = %v\n", oneDayLaterZurich)
	fmt.Printf("Day duration in UTC: %v | Day duration in Zürich: %v\n", dayDuration, dayDurationZurich)
```

**输出**

```text
oneDayLater: start.AddDate(0, 0, 1) = 2023-03-26 12:00:00 +0000 UTC
oneMonthLater: start.AddDate(0, 1, 0) = 2023-04-25 12:00:00 +0000 UTC
oneYearLater: start.AddDate(1, 0, 0) = 2024-03-25 12:00:00 +0000 UTC
oneDayLaterZurich: startZurich.AddDate(0, 0, 1) = 2023-03-26 12:00:00 +0200 CEST
Day duration in UTC: 24h0m0s | Day duration in Zürich: 23h0m0s
```

#### `Time.Sub`

**要点**：两个时刻相减得到 time.Duration。

```go
func ExampleTime_Sub() {
	start := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)
	end := time.Date(2000, 1, 1, 12, 0, 0, 0, time.UTC)

	difference := end.Sub(start)
	fmt.Printf("difference = %v\n", difference)
```

**输出**

```text
difference = 12h0m0s
```

#### `Time.Round`

**要点**：对一天中的时刻按八档四舍五入；注意 1h 档会把 12:15:30 进位成 12:00:00。

```go
func ExampleTime_Round() {
	t := time.Date(0, 0, 0, 12, 15, 30, 918273645, time.UTC)
	round := []time.Duration{
		time.Nanosecond,
		time.Microsecond,
		time.Millisecond,
		time.Second,
		2 * time.Second,
		time.Minute,
		10 * time.Minute,
		time.Hour,
	}

	for _, d := range round {
		fmt.Printf("t.Round(%6s) = %s\n", d, t.Round(d).Format("15:04:05.999999999"))
	}
```

**输出**

```text
t.Round(   1ns) = 12:15:30.918273645
t.Round(   1µs) = 12:15:30.918274
t.Round(   1ms) = 12:15:30.918
t.Round(    1s) = 12:15:31
t.Round(    2s) = 12:15:30
t.Round(  1m0s) = 12:16:00
t.Round( 10m0s) = 12:20:00
t.Round(1h0m0s) = 12:00:00
```

#### `Time.Truncate`

**要点**：对时刻按七档截断（不做进位），并附注"要取本地当天零点应先重新构造 Date"的写法。

```go
func ExampleTime_Truncate() {
	t, _ := time.Parse("2006 Jan 02 15:04:05", "2012 Dec 07 12:15:30.918273645")
	trunc := []time.Duration{
		time.Nanosecond,
		time.Microsecond,
		time.Millisecond,
		time.Second,
		2 * time.Second,
		time.Minute,
		10 * time.Minute,
	}

	for _, d := range trunc {
		fmt.Printf("t.Truncate(%5s) = %s\n", d, t.Truncate(d).Format("15:04:05.999999999"))
	}
	// To round to the last midnight in the local timezone, create a new Date.
	midnight := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.Local)
	_ = midnight
```

**输出**

```text
t.Truncate(  1ns) = 12:15:30.918273645
t.Truncate(  1µs) = 12:15:30.918273
t.Truncate(  1ms) = 12:15:30.918
t.Truncate(   1s) = 12:15:30
t.Truncate(   2s) = 12:15:30
t.Truncate( 1m0s) = 12:15:00
t.Truncate(10m0s) = 12:10:00
```

#### `Time.After`

**要点**：比较两个时刻谁更晚，返回 bool。

```go
func ExampleTime_After() {
	year2000 := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)
	year3000 := time.Date(3000, 1, 1, 0, 0, 0, 0, time.UTC)

	isYear3000AfterYear2000 := year3000.After(year2000) // True
	isYear2000AfterYear3000 := year2000.After(year3000) // False

	fmt.Printf("year3000.After(year2000) = %v\n", isYear3000AfterYear2000)
	fmt.Printf("year2000.After(year3000) = %v\n", isYear2000AfterYear3000)
```

**输出**

```text
year3000.After(year2000) = true
year2000.After(year3000) = false
```

#### `Time.Before`

**要点**：比较两个时刻谁更早，返回 bool。

```go
func ExampleTime_Before() {
	year2000 := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)
	year3000 := time.Date(3000, 1, 1, 0, 0, 0, 0, time.UTC)

	isYear2000BeforeYear3000 := year2000.Before(year3000) // True
	isYear3000BeforeYear2000 := year3000.Before(year2000) // False

	fmt.Printf("year2000.Before(year3000) = %v\n", isYear2000BeforeYear3000)
	fmt.Printf("year3000.Before(year2000) = %v\n", isYear3000BeforeYear2000)
```

**输出**

```text
year2000.Before(year3000) = true
year3000.Before(year2000) = false
```

#### `Time.Equal`

**要点**：关键区别：直接用 == 比较两个 Time 会因时区信息不同而得到 false，用 Equal 比较的是"同一时刻"故为 true。

```go
func ExampleTime_Equal() {
	secondsEastOfUTC := int((8 * time.Hour).Seconds())
	beijing := time.FixedZone("Beijing Time", secondsEastOfUTC)

	// Unlike the equal operator, Equal is aware that d1 and d2 are the
	// same instant but in different time zones.
	d1 := time.Date(2000, 2, 1, 12, 30, 0, 0, time.UTC)
	d2 := time.Date(2000, 2, 1, 20, 30, 0, 0, beijing)

	datesEqualUsingEqualOperator := d1 == d2
	datesEqualUsingFunction := d1.Equal(d2)

	fmt.Printf("datesEqualUsingEqualOperator = %v\n", datesEqualUsingEqualOperator)
	fmt.Printf("datesEqualUsingFunction = %v\n", datesEqualUsingFunction)
```

**输出**

```text
datesEqualUsingEqualOperator = false
datesEqualUsingFunction = true
```

### 六、定时器与延迟

*sleep / ticker / 超时这条并发计时线。　共 4 例*

#### `Sleep`

**要点**：最简单的暂停用法——当前 goroutine 睡眠 100ms。示例无输出。

```go
func ExampleSleep() {
	time.Sleep(100 * time.Millisecond)
```

> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。

#### `After`

**要点**：与 select 搭配实现超时控制：10 秒内没有从通道 c 收到值，就走超时分支打印 timed out。

```go
func ExampleAfter() {
	select {
	case m := <-c:
		handle(m)
	case <-time.After(10 * time.Second):
		fmt.Println("timed out")
	}
```

> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。

#### `Tick`

**要点**：time.Tick(5s) 返回一个只读通道，配合 range 做周期性任务。示例无输出；持续运行的场景应改用 NewTicker 以便显式停止。

```go
func ExampleTick() {
	c := time.Tick(5 * time.Second)
	for next := range c {
		fmt.Printf("%v %s\n", next, statusUpdate())
	}
```

> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。

#### `NewTicker`

**要点**：用 time.NewTicker 做周期任务并 defer Stop()，再用 done 通道退出循环——相比 Tick 可显式释放资源。示例无输出。

```go
func ExampleNewTicker() {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	done := make(chan bool)
	go func() {
		time.Sleep(10 * time.Second)
		done <- true
	}()
	for {
		select {
		case <-done:
			fmt.Println("Done!")
			return
		case t := <-ticker.C:
			fmt.Println("Current time: ", t)
		}
	}
```

> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。

---

## 附：BUG 说明

在 Windows 上，操作系统不提供完整的时区信息。本实现假定今年的夏令时规则同样适用于此前和此后的所有年份。

<details><summary>英文原文</summary>

```text
On Windows, the operating system does not provide complete time zone information. The implementation assumes that this year's rules for daylight savings time apply to all previous and future years as well.
```

</details>

---

## 附：源文件与子目录

- **包定位**：`package time`（源码目录 `$(go env GOROOT)/src/time`）
- **示例源文件**：`example_test.go`（46 个示例）
- **本机 Go 版本**：go1.25.1 windows/amd64

### API 逐条核对

页面 Index 共 94 个导出符号；本机 `go doc -all` 提取 94 个。

**逐条比对结果：完全一致 ✅** —— 页面所属版本与本机 Go 版本的 `time` 包导出 API 无差异，故本文档的签名与说明可放心对应当前本机开发环境。

### 输出环境与本次验证

- **时区固定**：`GOROOT/src/time/internal_test.go` 的 `init()` 调用 `ForceUSPacificForTesting()`，把 `time.Local` 指向 `US/Pacific`；所用时区数据来自 `GOROOT/lib/time/zoneinfo.zip`（`initTestingZone`），不读系统时区源，保证测试可复现。
- **示例何时被执行**：只有带 `// Output:` 注释的示例会被 `go test` 实际运行并比对输出；没有该注释的示例只参与编译。本文档 46 个示例中 39 个带 Output，7 个不带（`Duration` / `Since` / `After` / `Sleep` / `Tick` / `Month` / `NewTicker`，均为度量耗时、并发计时或无确定性输出者）。
- **本次验证**：在 `GOROOT/src/time` 下执行 `go test -run Example -count=1 -v .`，结果 **39 PASS / 0 FAIL**（`ok time 2.349s`），与本机时区 `Asia/Shanghai` 无关；另单独验证 `go run` 直接执行 `t.Local()` 得到 `+0800 CST`，反证 PST 来自测试套件而非系统时区。
- **提取口径**：示例名取自函数名，按 pkg.go.dev 规则还原显示名（`ExampleTime_Format_pad` → `Time.Format (Pad)`）；代码块为该函数体原文（含其内部注释），`// Output:` 块单独作为输出呈现。已与页面清单逐条比对：**46/46 完全一致**。
