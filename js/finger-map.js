// キーごとの指の割り当て（設定の「指の割り当て」。初期値はふつうのタッチタイピング）と、それを使った bigram・trigram の分類。
// IKI のページ（js/ngram-page.js）で使う。決まりは docs/analysis_iki.md の「指と行(row)で分けた bigram・trigram」
const FingerMap = (function () {
  "use strict";

  // キーの行と列。行：0 数字キーの行、1 上の行、2 ホーム行、3 下の行（奥から手前へ）。
  // 列：数字キーの行の ` を 0 とし、1・q・a・z が同じ列 1（5・t・g・b が 5、6・y・h・n が 6）。キーボードのずれ（スタッガー）は数えない
  const ROWS = ["`1234567890-=", "qwertyuiop[]\\", "asdfghjkl;'", "zxcvbnm,./"];
  const FINGER_NAME = { 1: "人差し指", 2: "中指", 3: "薬指", 4: "小指" };

  // 指の番号：1 人差し指、2 中指、3 薬指、4 小指（内側から外側へ）。割り当てていないキーは分類しない
  const info = {};
  ROWS.forEach(function (row, r) {
    Array.from(row).forEach(function (ch, i) { info[ch] = { row: r, col: r === 0 ? i : i + 1 }; });
  });
  const assigned = {};
  const map = Settings.get("fingerMap");
  Settings.FINGER_KEYS.forEach(function (f) {
    Array.from(map[f]).forEach(function (ch) {
      if (info[ch]) assigned[ch] = { hand: f[0], finger: Number(f[1]), row: info[ch].row, col: info[ch].col };
    });
  });

  // 各指のホームの列（LSB に使う）：その指に割り当てたホーム行のキーの列。2つ以上あれば、
  // 人差し指は外側の端、小指は内側の端（隣の指に近い方）、中指・薬指は真ん中（2つなら内側）。ホーム行のキーがなければ null
  const homeCol = {};
  ["L", "R"].forEach(function (hand) {
    [1, 2, 3, 4].forEach(function (finger) {
      // 外側へ向かって並べる（左手は列の大きい方が内側、右手は小さい方が内側）
      const cols = Object.keys(assigned).filter(function (ch) {
        const k = assigned[ch];
        return k.hand === hand && k.finger === finger && k.row === 2;
      }).map(function (ch) { return assigned[ch].col; })
        .sort(function (a, b) { return hand === "L" ? b - a : a - b; });
      let col = null;
      if (cols.length) col = finger === 1 ? cols[cols.length - 1] : finger === 4 ? cols[0] : cols[Math.floor((cols.length - 1) / 2)];
      homeCol[hand + finger] = col;
    });
  });

  // キー（QWERTY の文字）の { hand, finger, row, col }。割り当てていないキーは null
  function keyOf(ch) {
    return assigned[ch] || null;
  }

  // 隣の指の組で、短い方の指（scissors の決まり）。人差し指・中指は人差し指、中指・薬指は薬指、薬指・小指は小指
  function shorterOf(a, b) {
    const lo = Math.min(a.finger, b.finger), hi = Math.max(a.finger, b.finger);
    if (lo === 1) return a.finger === 1 ? a : b;
    return a.finger === hi ? a : b;
  }

  // bigram の分類（どれか1つ）："none" 分類しない／"alternation-lr"・"alternation-rl" 異手（左右の手が違う。左手 → 右手・右手 → 左手）／"repeat" 同じキーの連打／
  // "sfb-0"・"sfb-1"・"sfb-2" SFB（行の差。2 は2行以上）／"roll-in-L"・"roll-in-R"・"roll-out-L"・"roll-out-R" ロール（同じ手・別の指。小指 → 人差し指の向きが内向き。L・R は左手・右手）
  function bigramBase(g) {
    const a = keyOf(g[0]), b = keyOf(g[1]);
    if (!a || !b) return "none";
    if (g[0] === g[1]) return "repeat";
    if (a.hand !== b.hand) return a.hand === "L" ? "alternation-lr" : "alternation-rl";
    if (a.finger === b.finger) return "sfb-" + Math.min(2, Math.abs(a.row - b.row));
    return (a.finger > b.finger ? "roll-in-" : "roll-out-") + a.hand;
  }

  // bigram の特徴（重なってよい。同じ手・別の指の組だけ）。返り値は特徴の名前の並び
  //   "stagger-inner-ab"・"stagger-outer-ab"：行(row)違い（内側の指が奥／外側の指が奥。ab は指の組 例 "12" 人差し指と中指）
  //   "hsb"・"fsb"：scissors（隣の指で、短い方の指が奥。1行・2行離れる）
  //   "lsb-12"・"lsb-23"・"lsb-34"：LSB（隣の指で、2つのキーの列の離れ方が、2つの指のホームの列の離れ方より大きい）
  function bigramFeatures(g) {
    const a = keyOf(g[0]), b = keyOf(g[1]);
    if (!a || !b || a.hand !== b.hand || a.finger === b.finger) return [];
    const out = [];
    const inner = a.finger < b.finger ? a : b, outer = inner === a ? b : a;
    const pair = String(inner.finger) + outer.finger;
    const adjacent = outer.finger - inner.finger === 1;
    if (a.row !== b.row) {
      out.push((inner.row < outer.row ? "stagger-inner-" : "stagger-outer-") + pair);
      if (adjacent) {
        const shorter = shorterOf(a, b), longer = shorter === a ? b : a;
        const rows = Math.abs(a.row - b.row);
        if (shorter.row < longer.row && rows <= 2) out.push(rows === 1 ? "hsb" : "fsb");
      }
    }
    if (adjacent) {
      const hi = homeCol[a.hand + inner.finger], ho = homeCol[a.hand + outer.finger];
      if (hi !== null && ho !== null && Math.abs(inner.col - outer.col) > Math.abs(hi - ho)) out.push("lsb-" + pair);
    }
    return out;
  }

  // trigram の分類（どれか1つ）："none" 分類しない／"alternate"・"alternate-sf"・"alternate-sk" 左右交互（1・3キー目が同じ指・同じキー）／
  // "roll-in"・"roll-out" ロール（同じ手の別の指の2キー ＋ もう片方の手の1キー）／"onehand-in"・"onehand-out" 一方向／
  // "redirect"・"redirect-noindex" 向きが変わる（人差し指を含まない）／"other" その他
  function trigramBase(g) {
    const k = [keyOf(g[0]), keyOf(g[1]), keyOf(g[2])];
    if (!k[0] || !k[1] || !k[2]) return "none";
    if (k[0].hand !== k[1].hand && k[1].hand !== k[2].hand) {
      if (g[0] === g[2]) return "alternate-sk";
      return k[0].finger === k[2].finger ? "alternate-sf" : "alternate";
    }
    if (k[0].hand === k[1].hand && k[1].hand === k[2].hand) {
      const f = [k[0].finger, k[1].finger, k[2].finger];
      if (f[0] === f[1] || f[1] === f[2] || f[0] === f[2]) return "other";
      if (f[0] > f[1] && f[1] > f[2]) return "onehand-in";
      if (f[0] < f[1] && f[1] < f[2]) return "onehand-out";
      return f.indexOf(1) === -1 ? "redirect-noindex" : "redirect";
    }
    // 2キーが同じ手、1キーがもう片方の手
    const p = k[0].hand === k[1].hand ? [k[0], k[1]] : [k[1], k[2]];
    if (p[0].finger === p[1].finger) return "other";
    return p[0].finger > p[1].finger ? "roll-in" : "roll-out";
  }

  // trigram の特徴：SFS（1・3キー目が同じ指。間のキーは問わない）。"sfs" 別のキー／"sfs-same" 同じキー。なければ null
  function trigramSfs(g) {
    const a = keyOf(g[0]), c = keyOf(g[2]);
    if (!a || !c || !keyOf(g[1]) || a.hand !== c.hand || a.finger !== c.finger) return null;
    return g[0] === g[2] ? "sfs-same" : "sfs";
  }

  return {
    FINGER_NAME: FINGER_NAME, keyOf: keyOf,
    bigramBase: bigramBase, bigramFeatures: bigramFeatures, trigramBase: trigramBase, trigramSfs: trigramSfs
  };
})();
