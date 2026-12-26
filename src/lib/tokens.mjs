// Light syntax colouring: comments, strings, keywords, numbers and calls. No dependency, no HTML.
const WORDS = {
  python: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case None True False self',
  js: 'as async await break case catch class const continue default delete do else enum export extends false finally for from function get if implements import in instanceof interface let new null of private protected public readonly return set static super switch this throw true try type typeof undefined var void while yield',
  java: 'abstract as boolean break byte case catch char class companion const continue data default do double else enum extends false final finally float for foreach fun func function guard if implements import in init instanceof int interface internal is let long namespace new nil null object open operator out override package private protected public record return sealed self short static string struct super suspend switch synchronized this throw throws true try using val var virtual void volatile when where while yield',
  go: 'break case chan const continue default defer else fallthrough false for func go goto if import interface iota map nil package range return select struct switch true type var string int int64 float64 bool byte error',
  rust: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while u8 u32 u64 usize i32 i64 f32 f64 bool str String Vec Option Result',
  c: 'alignas auto bool break case catch char class const constexpr continue default delete do double else enum explicit extern false final float for friend goto if inline int long namespace new noexcept nullptr operator override private protected public register return short signed sizeof static struct switch template this throw true try typedef typename union unsigned using virtual void volatile while __global__ __device__ __host__ size_t',
  sql: 'select from where join left right inner outer on group by order having insert into values update set delete create table index view alter drop primary key foreign references not null unique default and or as in is like limit offset union all distinct case when then else end with',
  data: 'true false null',
};
const HASH = new Set(['python', 'data']);
/** Returns lines of [kind, text]; kind is '' for plain text. */
export function tokenLines(text, lang) {
  if (lang === 'text') return text.split('\n').map((l) => [[/^\s*(#{1,6}\s|=+$|-{3,}$)/.test(l) ? 'k' : '', l]]);
  const words = new Set((WORDS[lang] || '').split(' '));
  const comment = HASH.has(lang) ? '#[^\\n]*' : lang === 'sql' ? '--[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)';
  const re = new RegExp(`(${comment})|("""[\\s\\S]*?(?:"""|$)|'''[\\s\\S]*?(?:'''|$)|\`(?:\\\\[\\s\\S]|[^\`\\\\])*\`?|"(?:\\\\.|[^"\\\\\\n])*"?|'(?:\\\\.|[^'\\\\\\n])*'?)|\\b(\\d[\\w.]*)\\b|([A-Za-z_$][\\w$]*)(?=(\\s*\\()?)`, 'g');
  const lines = [[]];
  const put = (kind, s) => s.split('\n').forEach((piece, i) => {
    if (i) lines.push([]);
    if (!piece) return;
    const line = lines.at(-1), last = line.at(-1);
    if (last && last[0] === kind) last[1] += piece; else line.push([kind, piece]);
  });
  let at = 0, m;
  while ((m = re.exec(text))) {
    if (!m[0]) { re.lastIndex++; continue; }
    if (m.index > at) put('', text.slice(at, m.index));
    const word = lang === 'sql' ? m[4]?.toLowerCase() : m[4];
    put(m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : words.has(word) ? 'k' : m[5] ? 'f' : '', m[0]);
    at = m.index + m[0].length;
  }
  if (at < text.length) put('', text.slice(at));
  return lines;
}
