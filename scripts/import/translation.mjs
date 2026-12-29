const TARGET_LANGUAGE = 'zh-CN';
const ENGINES = new Set(['auto', 'local', 'mymemory', 'google']);

/** 引擎的显示名（警告文案里用；直接写 `local` 用户看不懂是什么挂了） */
const ENGINE_LABEL = Object.freeze({
  local: '自建翻译服务',
  mymemory: 'MyMemory',
  google: 'Google',
});

/**
 * 自建翻译服务（`local` 引擎）的配置。**地址与模型都不写死在代码里** ——
 * 同一份代码要能指向本机 Ollama、局域网另一台机器、云主机上的 vLLM，
 * 换个地址只改环境变量，不用改代码、不用重新构建。
 *
 * 服务端契约（用户提供，`/workspace/translate_api.py`）：
 *   `POST {endpoint}/translate`  body `{text, direction?, max_length?, num_beams?}`
 *                                 → `{text, direction, model}`
 *   `POST {endpoint}/translate/batch`  body `{texts: [...]}`
 *   `GET  {endpoint}/health`
 */
const LOCAL_ENDPOINT_KEYS = ['KNOWLEDGE_OS_TRANSLATE_ENDPOINT', 'LOCAL_TRANSLATE_ENDPOINT'];
const LOCAL_MODEL_KEY = 'KNOWLEDGE_OS_TRANSLATE_MODEL';
const LOCAL_DIRECTION_KEY = 'KNOWLEDGE_OS_TRANSLATE_DIRECTION';
/** 自建服务走局域网/远程 + beam search，比公网免费引擎慢，超时给得宽一些 */
const LOCAL_TIMEOUT_MS = 60_000;

/**
 * 单次翻译请求的超时。**必须显式设置** —— 引擎都不保证响应，
 * 没有超时的话一条卡住的请求能把整次导入无声挂死（实测 Google 端点在国内网络下
 * 完全不响应，`fetch` 会一直等到系统默认超时）。
 */
const TRANSLATE_TIMEOUT_MS = 8_000;

/**
 * 判断错误是不是**引擎级不可用**（重试注定无用，应当立即熔断）：
 *   · `HTTP 5xx` —— 服务端整体故障，每条都会 5xx，重试只是白等；
 *   · `HTTP 401/403/404/429` —— 端点地址或鉴权配错了 / 额度用完，重试一万次也一样；
 *   · 超时 / 名字解析 / 连接被拒 / 连接重置 —— 端点不可达；
 *   · 响应格式不符合契约 —— 说明端点配错了模型或版本，每条都会错。
 * 只有**真正的单条问题**才值得换引擎或重试：
 *   `HTTP 400/422`（这段内容服务端不接受）、`未返回译文`（这段没内容）。
 */
export function isEngineDownError(error) {
  const message = String(error?.message ?? '');
  if (/^HTTP [45]\d\d\b/.test(message)) {
    // 400/422 是「这段内容有问题」，换条内容仍能成功 ⇒ 不熔断；其余 4xx/5xx 都是端点/服务的问题。
    return !/^HTTP (?:400|422)\b/.test(message);
  }
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return true;
  if (/fetch failed/i.test(message)) return true;
  if (/未返回译文|未返回翻译结果/.test(message)) return false;
  // 契约不符：模型名错、服务版本变了 —— 每条都会错，直接熔断。
  if (/返回格式异常/.test(message)) return true;
  const code = error?.cause?.code ?? error?.code;
  return [
    'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT',
    'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET',
  ].includes(code);
}

export function decodeHtmlEntities(value) {
  return String(value)
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&ndash;/g, '\u2013')
    .replace(/&mdash;/g, '\u2014')
    .replace(/&hellip;/g, '\u2026')
    .replace(/&laquo;/g, '\u00AB')
    .replace(/&raquo;/g, '\u00BB')
    .replace(/&lsquo;/g, '\u2018')
    .replace(/&rsquo;/g, '\u2019')
    .replace(/&ldquo;/g, '\u201C')
    .replace(/&rdquo;/g, '\u201D')
    .replace(/&times;/g, '\u00D7')
    .replace(/&divide;/g, '\u00F7')
    .replace(/&deg;/g, '\u00B0')
    .replace(/&plusmn;/g, '\u00B1')
    .replace(/&minus;/g, '\u2212')
    .replace(/&alpha;/g, '\u03B1')
    .replace(/&beta;/g, '\u03B2')
    .replace(/&gamma;/g, '\u03B3')
    .replace(/&delta;/g, '\u03B4')
    .replace(/&epsilon;/g, '\u03B5')
    .replace(/&pi;/g, '\u03C0')
    .replace(/&sigma;/g, '\u03C3')
    .replace(/&theta;/g, '\u03B8')
    .replace(/&lambda;/g, '\u03BB')
    .replace(/&mu;/g, '\u03BC')
    .replace(/&omega;/g, '\u03A9')
    .replace(/&infin;/g, '\u221E')
    .replace(/&le;/g, '\u2264')
    .replace(/&ge;/g, '\u2265')
    .replace(/&ne;/g, '\u2260')
    .replace(/&approx;/g, '\u2248')
    .replace(/&prop;/g, '\u221D')
    .replace(/&harr;/g, '\u2194')
    .replace(/&larr;/g, '\u2190')
    .replace(/&rarr;/g, '\u2192')
    .replace(/&uarr;/g, '\u2191')
    .replace(/&darr;/g, '\u2193')
    .replace(/&trade;/g, '\u2122')
    .replace(/&copy;/g, '\u00A9')
    .replace(/&reg;/g, '\u00AE')
    .replace(/&sect;/g, '\u00A7')
    .replace(/&para;/g, '\u00B6')
    .replace(/&middot;/g, '\u00B7')
    .replace(/&bull;/g, '\u2022')
    .replace(/&prime;/g, '\u2032')
    .replace(/&Prime;/g, '\u2033')
    .replace(/&euro;/g, '\u20AC')
    .replace(/&pound;/g, '\u00A3')
    .replace(/&cent;/g, '\u00A2')
    .replace(/&yen;/g, '\u00A5')
    .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number(number)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function splitText(text, maxLength = 480) {
  const segments = [];
  for (const paragraph of text.split(/(\n\n+)/)) {
    if (paragraph.length <= maxLength) {
      segments.push(paragraph);
      continue;
    }

    let current = '';
    for (const line of paragraph.split(/(?<=\n)/)) {
      if ((current + line).length <= maxLength) {
        current += line;
      } else {
        if (current) segments.push(current);
        current = line;
      }
    }
    if (current) segments.push(current);
  }
  return segments;
}

function fixMarkdownSpacing(value) {
  return value
    .replace(/\*\s+\*/g, '**')
    .replace(/\]\s+\(/g, '](')
    .replace(/\[\s+/g, '[')
    .replace(/\s+\]/g, ']')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\*\* +(\S)/g, '**$1')
    .replace(/(\S) +\*\*/g, '$1**');
}

/**
 * 引擎尝试顺序。**`auto` 把自建服务排在最前** —— 它是自己机器上的服务，
 * 质量可控、不限额度、不受公网影响；排第一意味着一旦配好就自动接管，
 * 两个公网免费引擎退化成兜底（它们本来就不稳定：额度按天 / 端点不可达）。
 * 显式指定某个引擎时则只用该引擎（`local` 只用自建），不偷偷回退。
 */
function engineOrder(engine) {
  if (engine === 'google') return ['google', 'mymemory'];
  if (engine === 'mymemory') return ['mymemory', 'google'];
  if (engine === 'local') return ['local'];
  return ['local', 'mymemory', 'google'];
}

/** 从环境变量里读自建翻译服务地址（没配就是空串，调用方负责报错） */
function readLocalEndpoint(runtimeEnv) {
  for (const key of LOCAL_ENDPOINT_KEYS) {
    const value = String(runtimeEnv?.[key] ?? '').trim();
    if (value) return value.replace(/\/+$/, '');
  }
  return '';
}

/**
 * 翻译服务。**语义约定：翻译是增强，不是导入的必需品。**
 *
 * 引擎全挂时 `translate()` **返回原文**（并把 `degraded` 置真 + 报一次警告），
 * **绝不抛错**。这曾是线上一个真实事故：`context` 导入失败并不是包本身有问题，
 * 而是 MyMemory 当天额度耗尽 + Google 端点不响应，`translate()` 把 `fetch failed`
 * 抛穿 `translateDocumentation` → `importGoDocLink`，在 `write` 之前就炸掉 ——
 * 抓取与解析好的整棵四层结构一个节点都没落盘，用户白等几分钟一无所获。
 * 派生索引重建失败都只提示不致命（见 `go-doc-importer.mjs::rebuildDerivedIndex`），
 * 翻译更不该反过来成为致命项。
 *
 * 三个机制配套，缺一不可：
 *   ① **熔断** —— 引擎级故障（429 / 配错地址 / 网络层）本会话内不再尝试，避免每条都重试 3 次；
 *   ② **超时** —— 没有超时的话一条卡住的请求能无声挂死整次导入；
 *   ③ **降级** —— 引擎全不可用时返回原文，让导入照常完成，并把真实状态暴露给调用方
 *      （`degraded` / `unavailableEngines`），前端据此显示「未翻译」而不是假报成功。
 *
 * 引擎（`engineOrder`）：
 *   `local` —— **自建服务**，`POST {KNOWLEDGE_OS_TRANSLATE_ENDPOINT}/translate`。
 *     配好后 `auto` 会优先用它（不限额度、可控、离线可用），两个公网引擎退成兜底。
 *   `mymemory` / `google` —— 公网免费引擎：前者额度按天计（用完 429），后者国内不可达。
 */
export function createTranslationService(options = {}) {
  const engine = options.engine ?? 'auto';
  if (!ENGINES.has(engine)) throw new Error(`不支持的翻译引擎: ${engine}`);

  const fetchImpl = options.fetchImpl ?? fetch;
  const wait = options.wait ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  const onWarning = options.onWarning ?? (() => {});
  /** 环境变量：自建翻译服务的地址等从这里读（`link-import-api.mjs` 传的是 dev server 的 env） */
  const runtimeEnv = options.runtimeEnv ?? process.env;
  const cache = new Map();
  /** 本会话内已熔断的引擎（引擎级故障后不再尝试） */
  const unavailable = new Set();
  /** 降级原因；非 null 即表示「本次导入的正文保留了原语言」 */
  let degradedReason = null;

  /**
   * 本次要试的引擎。**未配置自建服务地址时把 `local` 直接摘掉** ——
   * 「没配」是配置状态、不是故障，让它进候选只会给每一条翻译都刷一句
   * 「自建翻译服务翻译失败（未配置…），正在切换备用引擎」的噪音警告
   * （18 条文档 = 18 条），而且永远熔断不了。
   */
  const plannedEngines = () => engineOrder(engine)
    .filter((name) => name !== 'local' || readLocalEndpoint(runtimeEnv));
  const allEnginesDown = () => plannedEngines().every((name) => unavailable.has(name));
  const labelOf = (name) => ENGINE_LABEL[name] ?? name;

  function markDegraded(error) {
    if (degradedReason) return;
    degradedReason = String(error?.message ?? '翻译引擎不可用');
    onWarning(`翻译引擎不可用（${degradedReason}），本次导入的正文保留原语言，其余内容已照常导入。`);
  }

  async function requestWithRetry(url, name, parse, requestOptions = {}) {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetchImpl(url, {
          method: requestOptions.method ?? 'GET',
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; KnowledgeOS-Importer/2.0)',
            Accept: 'application/json',
            ...(requestOptions.body ? { 'Content-Type': 'application/json' } : {}),
            ...(requestOptions.headers ?? {}),
          },
          ...(requestOptions.body ? { body: JSON.stringify(requestOptions.body) } : {}),
          // 不设超时 = 端点不响应时无限等（实测过），必须显式限时。
          signal: AbortSignal.timeout(requestOptions.timeoutMs ?? options.timeoutMs ?? TRANSLATE_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await parse(response);
      } catch (error) {
        lastError = error;
        // ★ 引擎级故障（额度耗尽 / 不可达 / 超时 / 配错地址）**不重试**：重试注定同样的结果，
        //   只会把「3 次 × 超时」的等待白送给用户，并拖住整次导入。直接抛出让上层熔断。
        if (isEngineDownError(error)) throw error;
        if (attempt < 2) {
          const delay = 1000 * (2 ** attempt);
          onWarning(`${name} 翻译失败，${delay / 1000} 秒后重试`);
          await wait(delay);
        }
      }
    }
    throw lastError ?? new Error(`${name} 翻译失败`);
  }

  /**
   * 自建翻译服务。**POST JSON**，响应 `{text, direction, model}`。
   *
   * ⛔ **`direction` 绝不交给服务端自动判**：实测那套服务的判据是
   *   「文本里含中文就译成英文、否则译成中文」—— 而技术文档里本来就常夹中文
   *   （中文引用、中文标点、注释里的中文词），一撞上就**整段反向翻译**，
   *   而且译出来「看着像中文」很容易被当成成功混过去。
   *   本项目只把「非中文内容」译成中文（`translate()` 开头就把 `zh` 短路返回原文了，
   *   所以能走到这里的 `fromLanguage` 必然不是中文）⇒ **恒定 `en2zh`**。
   *   真要译成别的方向，用 `KNOWLEDGE_OS_TRANSLATE_DIRECTION` 显式覆盖。
   *
   * 译文只做 HTML 实体解码、**不套 `fixMarkdownSpacing`** —— 那个是为修
   * MyMemory/Google 的 markdown 空格抖动准备的，会去动 `**`/`[`/`(` 附近的空白；
   * 自建服务返回的是纯文本，套它反而可能破坏正常内容。
   */
  async function translateWithLocal(segment, fromLanguage) {
    const endpoint = readLocalEndpoint(runtimeEnv);
    if (!endpoint) {
      throw new Error(`未配置自建翻译服务地址（环境变量 ${LOCAL_ENDPOINT_KEYS[0]}）`);
    }
    const body = {
      text: segment,
      direction: String(runtimeEnv[LOCAL_DIRECTION_KEY] ?? '').trim() || 'en2zh',
    };
    const model = String(runtimeEnv[LOCAL_MODEL_KEY] ?? '').trim();
    if (model) body.model = model;

    return requestWithRetry(
      `${endpoint}/translate`,
      labelOf('local'),
      async (response) => {
        const json = await response.json();
        const translated = typeof json?.text === 'string' ? json.text : '';
        if (!translated.trim()) throw new Error('自建翻译服务未返回译文');
        return decodeHtmlEntities(translated);
      },
      { method: 'POST', body, timeoutMs: LOCAL_TIMEOUT_MS },
    );
  }

  async function translateWithMyMemory(segment, fromLanguage) {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(segment)}&langpair=${encodeURIComponent(`${fromLanguage}|${TARGET_LANGUAGE}`)}`;
    return requestWithRetry(url, 'MyMemory', async (response) => {
      const json = await response.json();
      const translated = json?.responseData?.translatedText;
      if (!translated) throw new Error('MyMemory 未返回翻译结果');
      return fixMarkdownSpacing(decodeHtmlEntities(translated));
    });
  }

  async function translateWithGoogle(segment, fromLanguage) {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${fromLanguage}&tl=${TARGET_LANGUAGE}&dt=t&q=${encodeURIComponent(segment)}`;
    return requestWithRetry(url, 'Google', async (response) => {
      const json = await response.json();
      if (!Array.isArray(json) || !Array.isArray(json[0])) {
        throw new Error('Google Translate 返回格式异常');
      }
      const translated = json[0].map((item) => item[0] || '').join('');
      if (!translated) throw new Error('Google Translate 未返回翻译结果');
      return fixMarkdownSpacing(decodeHtmlEntities(translated));
    });
  }

  async function translateSegment(segment, fromLanguage) {
    // ★ 熔断：只试**本会话尚未熔断**的引擎 —— 一个引擎挂掉之后，后续每一条都不该
    //   再拿它去浪费一次请求（这正是 MyMemory 429 时「每条都重试 3 次」的病根）。
    const candidates = plannedEngines().filter((name) => !unavailable.has(name));
    let lastError;
    for (const candidate of candidates) {
      try {
        if (candidate === 'local') return await translateWithLocal(segment, fromLanguage);
        if (candidate === 'google') return await translateWithGoogle(segment, fromLanguage);
        return await translateWithMyMemory(segment, fromLanguage);
      } catch (error) {
        lastError = error;
        if (isEngineDownError(error)) {
          unavailable.add(candidate);
          onWarning(`${labelOf(candidate)}不可用（${error.message}），本次导入不再尝试它`);
        } else {
          onWarning(`${labelOf(candidate)}翻译失败（${error.message}），正在切换备用引擎`);
        }
      }
    }
    throw lastError ?? new Error('所有翻译引擎均不可用');
  }

  /**
   * 降级原因。**区分两种「没有引擎可用」**：
   *   - 候选列表为空 = **压根没配**（显式指定了 `local` 却没给地址）⇒ 说「未配置」；
   *   - 候选都在但全熔断 = 配了但**全挂了** ⇒ 说「都不可用」。
   * 混成一句话会让人以为服务挂了去查服务，而真实原因只是少填一个环境变量。
   */
  function noEngineReason() {
    return plannedEngines().length
      ? '所有翻译引擎均不可用'
      : '未配置任何可用的翻译引擎（自建服务需设 KNOWLEDGE_OS_TRANSLATE_ENDPOINT）';
  }

  async function translate(text, fromLanguage) {
    const language = String(fromLanguage ?? '').toLowerCase().split('-')[0];
    if (!language || language === 'zh' || !text.trim()) return text;
    // 没有可用引擎（没配 / 全熔断）⇒ 直接用原文，不再逐条空跑
    // （几十条 × 280ms 的无效节流也是时间）
    if (allEnginesDown()) {
      markDegraded(new Error(noEngineReason()));
      return text;
    }

    const translatedSegments = [];
    for (const segment of splitText(text)) {
      if (!segment.trim()) {
        translatedSegments.push(segment);
        continue;
      }

      if (!cache.has(segment)) {
        if (allEnginesDown()) {
          // 中途全熔断（很可能第一条就挂）⇒ 剩余段落一律保留原文
          markDegraded(new Error(noEngineReason()));
          cache.set(segment, segment);
        } else {
          const trailingWhitespace = segment.match(/\s+$/)?.[0] ?? '';
          try {
            const translated = await translateSegment(segment, language);
            cache.set(segment, translated.replace(/\s+$/, '') + trailingWhitespace);
            await wait(280);
          } catch (error) {
            // ★ 最终兜底：**保留原文，绝不向上冒泡**。
            //   冒泡的代价是整次导入作废，而且是在抓取、解析都已完成的时刻作废 —— 最亏的时机。
            markDegraded(error);
            cache.set(segment, segment);
          }
        }
      }
      translatedSegments.push(cache.get(segment));
    }

    return translatedSegments.join('').replace(/([^\n])\n?(- \[)/g, '$1\n$2');
  }

  return Object.freeze({
    translate,
    /** 是否发生了「引擎全挂 ⇒ 保留原文」的降级。调用方据此如实回报 `translated: false`，别假报成功。 */
    get degraded() { return degradedReason !== null; },
    get degradedReason() { return degradedReason; },
    /** 本会话内被熔断的引擎名（未经 `labelOf` 处理，便于日志/程序判断） */
    get unavailableEngines() { return [...unavailable]; },
    /** 实际配了地址的自建服务地址（没配返回空串）—— 供启动自检/日志使用 */
    get localEndpoint() { return readLocalEndpoint(runtimeEnv); },
  });
}
