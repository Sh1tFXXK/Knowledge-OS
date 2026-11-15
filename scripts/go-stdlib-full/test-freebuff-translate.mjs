// freebuff-translate.py 的逻辑自测（is_prose / collect_jobs / fill_back / parse_translation）。
//
// ⛔ 必须走文件而不是 bash -c：反引号会被 shell 吃掉，测出来的形状是假的。
//   （踩过：`'^[-*]\\s+`'` 看起来不匹配，其实是**测试串**被 bash 改了。）
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';

const BT = String.fromCharCode(96);
const PY = process.argv[2] ?? 'python';

const probe = `
import importlib.util, json
spec = importlib.util.spec_from_file_location('ft', r'scripts/go-stdlib-full/freebuff-translate.py')
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
BT = chr(96)
out = {}

# ── is_prose：只有「无中文 + 非围栏代码 + 非符号清单」才算待译散文
cases = [
    ('已中文化', 'FileInfoNames 扩展了 fs.FileInfo。', False),
    ('围栏代码', BT*3 + 'go' + chr(10) + 'type Format int' + chr(10) + BT*3, False),
    ('符号清单(带粗体)', '- **' + BT + 'TypeReg' + BT + '** — ' + BT + chr(39) + '0' + chr(39) + BT, False),
    ('符号清单(无粗体)', '- ' + BT + 'ErrHeader' + BT + ' — var x', False),
    ('英文散文', 'Format represents the tar archive format.', True),
    ('多行散文', 'Header describes a single tar archive entry.' + chr(10) + 'It is a mix of:', True),
    ('表格散文', '| Format | Name | Length |' + chr(10) + '| --- | --- | --- |', True),
    ('空段', '   ', False),
]
out['is_prose'] = {k: m.is_prose(v) for k, v, _ in cases}
out['is_prose_expect'] = {k: w for k, _, w in cases}

# ── collect_jobs：代码段/中文段不进作业表
items = [{'id': 'a', 'pending': [{'field': 'rootContent', 'segs': [
    'Hello world.',
    BT*3 + 'go' + chr(10) + 'x' + chr(10) + BT*3,
    '- **' + BT + 'A' + BT + '** — ' + BT + '1' + BT,
]}]}]
out['jobs'] = m.collect_jobs(items)

# ── fill_back：按坐标回填
by_id, missing = m.fill_back([{'i': 0, 't': '你好，世界。'}], out['jobs'])
out['fill_back'] = by_id
out['fill_missing'] = missing
_, missing_none = m.fill_back([], out['jobs'])
out['missing_all'] = missing_none

# ── parse_translation：认新的 {i,t} 形状
out['parse_new'] = m.parse_translation('[{"i":0,"t":"译"},{"i":1,"t":"译2"}]')
out['parse_fenced'] = m.parse_translation(BT*3 + 'json' + chr(10) + '[{"i":0,"t":"译"}]' + chr(10) + BT*3)
out['parse_noise'] = m.parse_translation('thinking... [{\"i\":0,\"t\":\"译\"}] End session')
out['parse_junk'] = m.parse_translation('没有 JSON')

# ── ★★★ 流式分块：一轮输出被切成多个**并排**的 JSON 数组
#   实测一条 AI 消息里有 6 个 text 块，起始 i 分别是 0/13/39/63/67/71
NL = chr(10)
multi = ('[{"i":0,"t":"a0"}]' + NL + '[{"i":13,"t":"a13"}]' + NL + '[{"i":39,"t":"a39"}]')
got_multi = m.parse_translation(multi) or []
out['parse_multi_is'] = [e['i'] for e in got_multi]
out['parse_multi_len'] = len(got_multi)

# 分块边界重叠（i=1 出现两次）必须去重，但**不能**把新条目（i=2）也丢掉
dup = '[{"i":0,"t":"a"},{"i":1,"t":"b"}]' + NL + '[{"i":1,"t":"b"},{"i":2,"t":"c"}]'
out['parse_dup_is'] = [e['i'] for e in (m.parse_translation(dup) or [])]
out['parse_dup_cnt'] = len(m.parse_translation(dup) or [])

out['parse_single_is'] = [e['i'] for e in (m.parse_translation('[{"i":0,"t":"a"},{"i":1,"t":"b"}]') or [])]

print(json.dumps(out, ensure_ascii=False))
`;

const raw = execFileSync(PY, ['-c', probe], { encoding: 'utf8' });
const r = JSON.parse(raw);
let bad = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad += 1;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `  得到 ${JSON.stringify(got)} 期望 ${JSON.stringify(want)}`}`);
};

for (const [k, got] of Object.entries(r.is_prose)) check(`is_prose/${k}`, got, r.is_prose_expect[k]);
check('collect_jobs 数量', r.jobs.length, 1);
check('collect_jobs 坐标', [r.jobs[0].id, r.jobs[0].field, r.jobs[0].idx], ['a', 'rootContent', 0]);
check('fill_back 回填', r.fill_back, { a: { rootContent: { 0: '你好，世界。' } } });
check('fill_back 漏译', r.fill_missing, []);
check('空回复全漏', r.missing_all.length, 1);
check('parse/{i,t}', r.parse_new, [{ i: 0, t: '译' }, { i: 1, t: '译2' }]);
check('parse/围栏', r.parse_fenced, [{ i: 0, t: '译' }]);
check('parse/夹噪声', r.parse_noise, [{ i: 0, t: '译' }]);
check('parse/无JSON', r.parse_junk, null);

// ── ★★★ 流式分块：一轮输出被切成多个**并排**的 JSON 数组。
//   实测一条 AI 消息里有 6 个 text 块，起始 i 分别是 0/13/39/63/67/71。
//   只取最后一块、或只捞一个数组 ⇒ 丢掉 5/6 的译文。
check('parse/多块并排全捞', r.parse_multi_is, [0, 13, 39]);
check('parse/多块条目数', r.parse_multi_len, 3);
check('parse/重复条目去重且不丢新条目', r.parse_dup_is, [0, 1, 2]);
check('parse/单块不受影响', r.parse_single_is, [0, 1]);

console.log(bad === 0 ? '\n总判定: ALL OK' : `\n总判定: ${bad} 例失败`);
process.exit(bad === 0 ? 0 : 1);
