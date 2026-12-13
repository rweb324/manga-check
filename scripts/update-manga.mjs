#!/usr/bin/env node
/**
 * 漫画読書チェック 毎日新作追加スクリプト
 *
 * Kitsu (https://kitsu.io) の公開APIから、直近に連載が始まった漫画を取得し、
 * index.html の作品データ (var M) の末尾に重複なく追加します。
 *
 * 大原則:
 *  - 既存作品の並び順・IDは絶対に変えない (回答がインデックスで保存されているため)。
 *    追加は末尾への append のみ。既存エントリの書き換えは「表紙が無い新作への
 *    表紙補完」だけ。
 *  - 取得に失敗したら何も書かずに異常終了する (壊れたデータを公開しない)。
 *  - 表紙が取れない作品はタイトル表示のまま追加し、次回以降の実行で補完を試みる。
 *
 * 環境変数:
 *  LOOKBACK_DAYS  連載開始日を何日前までさかのぼって探すか (既定 120)
 *  MAX_ADD        1回の実行で追加する上限 (既定 80。超えた分は翌日以降に追加)
 *  DRY_RUN=1      書き込まず、追加予定だけ表示する (--dry-run でも可)
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const INDEX = join(ROOT, "index.html");
const COVER_DIR = join(ROOT, "assets", "covers");
const API = "https://kitsu.io/api/edge/manga";
const LOOKBACK_DAYS = Number(process.env.LOOKBACK_DAYS || 120);
const MAX_ADD = Number(process.env.MAX_ADD || 80);
const DRY_RUN = process.env.DRY_RUN === "1" || process.argv.includes("--dry-run");
const PAGE_LIMIT = 20;
const MAX_PAGES = 40; // 暴走防止: 最大800件まで走査
const MAX_COVER_BYTES = 600_000;

/* Kitsu のカテゴリ名 (英語) -> このサイトのジャンル名。
   未登録のカテゴリは英語名のまま GENRES の末尾に追加される。 */
const CATEGORY_JA = {
  Shounen: "少年", Shoujo: "少女", Seinen: "青年", Josei: "女性", Kids: "子供向け",
  Action: "アクション", Adventure: "冒険", Comedy: "コメディ", Drama: "ドラマ",
  Fantasy: "ファンタジー", Horror: "ホラー", Mystery: "ミステリー",
  Psychological: "心理", Romance: "恋愛", "Sci-Fi": "SF", "Slice of Life": "日常",
  Sports: "スポーツ", Supernatural: "超常", Thriller: "スリラー",
  "School Life": "学園", School: "学園", College: "大学", Historical: "歴史",
  Magic: "魔法", "Martial Arts": "格闘", Mecha: "ロボット", Military: "ミリタリー",
  Music: "音楽", Space: "宇宙", Vampire: "ヴァンパイア", Demons: "悪魔",
  Harem: "ハーレム", "Reverse Harem": "逆ハーレム", Ecchi: "エッチ",
  Yaoi: "BL", Yuri: "百合", Parody: "パロディ", Police: "警察", Samurai: "侍",
  Ninja: "忍者", Mafia: "マフィア", Cooking: "料理", Workplace: "お仕事",
  Isekai: "異世界", "Super Power": "超能力", Racing: "モータースポーツ",
  Gore: "ゴア", Detective: "探偵", Crime: "犯罪", War: "戦争", Politics: "政治",
  Family: "家族", Friendship: "友情", "Office Lady": "OL", Idol: "アイドル",
  Zombie: "ゾンビ", Ghost: "幽霊", Elf: "エルフ", Dragon: "ドラゴン",
  Angel: "天使", Religion: "宗教", Dystopia: "ディストピア",
  "Post-Apocalyptic": "終末世界", "Time Travel": "タイムトラベル",
  "Parallel World": "並行世界", "Virtual Reality": "VR", Cyberpunk: "サイバーパンク",
  Robot: "ロボット", Android: "アンドロイド", Cyborg: "サイボーグ",
  Aliens: "宇宙人", Future: "未来", Disaster: "災害", "Battle Royale": "Battle Royale",
  Assassin: "暗殺者", "Magical Girl": "魔法少女", "Gender Bender": "性転換",
  "Dark Fantasy": "ダークファンタジー", Steampunk: "スチームパンク",
  Transformation: "変身", Revenge: "復讐", Delinquent: "不良", Maid: "メイド",
  Game: "カードゲーム", Baseball: "野球", Soccer: "サッカー",
  Basketball: "バスケ", Boxing: "ボクシング", Hero: "ヒーロー",
  "Coming of Age": "成長", Pirates: "海賊", Slapstick: "スラップスティック",
  Satire: "風刺", "Unrequited Love": "片思い", Buddhism: "仏教",
  "Swordplay": "剣術", "Sengoku Period": "戦国時代", Tokyo: "東京",
  "Beast People": "獣人", "High School": "高校", Club: "部活",
  Conspiracy: "陰謀", Survival: "災害", Reincarnation: "異世界",
};

function todayJST() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date());
}
function addDays(iso, days) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJSON(url) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          Accept: "application/vnd.api+json",
          "User-Agent": "manga-check-daily-updater/1.0 (GitHub Actions; +https://rweb324.github.io/manga-check/)",
        },
      });
      if (res.ok) return await res.json();
      lastErr = new Error(`HTTP ${res.status} for ${url}`);
      if (res.status !== 429 && res.status < 500) break; // 4xx はリトライしない
    } catch (e) {
      lastErr = e;
    }
    if (attempt < 3) await sleep(2000 * attempt);
  }
  throw lastErr;
}

/** 直近 LOOKBACK_DAYS 日に連載開始した作品を、新しい順に走査して集める */
async function fetchRecent(cutoff) {
  const items = [];
  const seen = new Set();
  for (let page = 0; page < MAX_PAGES; page++) {
    const url =
      `${API}?sort=-startDate&page%5Blimit%5D=${PAGE_LIMIT}` +
      `&page%5Boffset%5D=${page * PAGE_LIMIT}&include=categories`;
    const json = await fetchJSON(url);
    const data = json.data || [];
    if (!data.length) break;
    const catTitle = new Map(
      (json.included || [])
        .filter((x) => x.type === "categories")
        .map((x) => [x.id, x.attributes && x.attributes.title])
    );
    for (const entry of data) {
      if (seen.has(entry.id)) continue; // ページング中の順序ずれによる重複除去
      seen.add(entry.id);
      const rel = (entry.relationships?.categories?.data || [])
        .map((c) => catTitle.get(c.id))
        .filter(Boolean);
      items.push({ id: Number(entry.id), attr: entry.attributes || {}, categories: rel });
    }
    const dates = data.map((x) => x.attributes?.startDate).filter(Boolean);
    if (dates.length && dates.every((d) => d < cutoff)) break;
    await sleep(300); // API への配慮
  }
  return items;
}

/**
 * 追加条件 (低品質・対象外の作品で無制限に膨らまないための線引き):
 *  - subtype が manga (読み切り・同人・小説・manhwa/manhua 等は除く)
 *  - status が current / finished (未発売・発売日未定は除く)
 *  - 連載開始日が直近 LOOKBACK_DAYS 日以内で、未来日でない
 *  - 日本語タイトル (titles.ja_jp) があり、かな・漢字を含む (日本で読める作品)
 *  - ageRating が R18 でない (一般向けサイトのため)
 *  - Kitsu 利用者数 2 以上、または連載誌 (serialization) が登録されている
 *    (これ未満でも、窓の中にいる間に条件を満たせば後の実行で追加される)
 */
function isEligible(item, cutoff, today) {
  const a = item.attr;
  if (a.subtype !== "manga") return false;
  if (a.status !== "current" && a.status !== "finished") return false;
  if (!a.startDate || a.startDate < cutoff || a.startDate > today) return false;
  const ja = (a.titles && a.titles.ja_jp || "").trim();
  if (!ja || !/[぀-ヿ一-鿿]/.test(ja)) return false;
  if (a.ageRating === "R18") return false;
  if (!((a.userCount || 0) >= 2 || a.serialization)) return false;
  return true;
}

function normalizeTitle(t) {
  return t.normalize("NFKC").toLowerCase().replace(/[\s　・:：!！?？~〜\-―—_.,、。'"「」『』()（）\[\]]/g, "");
}

/** 表紙を assets/covers/<id>.jpg に保存。取れなければ null (タイトル表示になる) */
async function downloadCover(item) {
  const poster = item.attr.posterImage || {};
  const url = poster.small || poster.medium || poster.large || poster.original;
  if (!url || !/^https:\/\//.test(url)) return null;
  const rel = `assets/covers/${item.id}.jpg`;
  if (existsSync(join(ROOT, rel))) return rel;
  if (DRY_RUN) return rel;
  try {
    const res = await fetch(url, { headers: { "User-Agent": "manga-check-daily-updater/1.0" } });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") || "";
    if (!/^image\/(jpeg|png|webp)/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_COVER_BYTES) return null;
    mkdirSync(COVER_DIR, { recursive: true });
    writeFileSync(join(ROOT, rel), buf);
    return rel;
  } catch {
    return null;
  }
}

function parseCatalog(html) {
  const g = html.match(/var GENRES = (\[.*?\]);/s);
  const m = html.match(/var M = (\[.*?\]);\nvar ANSWERS/s);
  if (!g || !m) throw new Error("index.html から GENRES / M を読み取れませんでした");
  return { genres: JSON.parse(g[1]), manga: JSON.parse(m[1]) };
}

async function main() {
  const today = todayJST();
  const cutoff = addDays(today, -LOOKBACK_DAYS);
  const html = readFileSync(INDEX, "utf8");
  const { genres, manga } = parseCatalog(html);
  if (manga.length < 1000) throw new Error(`既存作品数が想定より少ないため中止: ${manga.length}`);
  const beforeIds = manga.map((x) => x[6]);

  const recent = await fetchRecent(cutoff);
  const existingIds = new Set(beforeIds);
  const existingTitles = new Set(manga.map((x) => normalizeTitle(x[0])));
  const byId = new Map(manga.map((x) => [x[6], x]));

  const candidates = recent
    .filter((item) => isEligible(item, cutoff, today))
    .sort((a, b) => a.attr.startDate.localeCompare(b.attr.startDate) || a.id - b.id);

  let added = [];
  let coverFilled = 0;
  for (const item of candidates) {
    const title = item.attr.titles.ja_jp.trim();
    if (existingIds.has(item.id)) {
      // 既存の新作で表紙がまだ無いものは補完だけ試みる (並び・IDは変えない)
      const entry = byId.get(item.id);
      if (entry && entry[7] && !entry[8]) {
        const cover = await downloadCover(item);
        if (cover) { entry[8] = cover; coverFilled++; }
      }
      continue;
    }
    if (existingTitles.has(normalizeTitle(title))) continue; // 別IDの重複登録を除く
    if (added.length >= MAX_ADD) continue; // 超過分は翌日以降 (窓内に残る)
    const genreIdx = [];
    for (const cat of item.categories) {
      const name = CATEGORY_JA[cat] || cat;
      let idx = genres.indexOf(name);
      if (idx < 0) { genres.push(name); idx = genres.length - 1; }
      if (!genreIdx.includes(idx) && genreIdx.length < 10) genreIdx.push(idx);
    }
    const a = item.attr;
    const entry = [
      title,
      a.volumeCount || 0,
      a.startDate.slice(0, 7),
      a.status === "finished" ? 1 : 0,
      genreIdx,
      a.averageRating ? Math.round(Number(a.averageRating) * 10) : 0,
      item.id,
      today,
    ];
    const cover = await downloadCover(item);
    if (cover) entry.push(cover);
    manga.push(entry);
    existingIds.add(item.id);
    existingTitles.add(normalizeTitle(title));
    added.push({ title, start: a.startDate, cover: Boolean(cover) });
  }

  // 安全確認: 既存の並びが一切変わっていないこと
  const afterIds = manga.map((x) => x[6]);
  if (JSON.stringify(afterIds.slice(0, beforeIds.length)) !== JSON.stringify(beforeIds)) {
    throw new Error("既存作品の並びが変わってしまったため中止 (書き込みなし)");
  }

  console.log(`走査: 直近${LOOKBACK_DAYS}日 (開始日 ${cutoff} 以降) / 候補 ${candidates.length} 件`);
  console.log(`追加: ${added.length} 件 / 表紙補完: ${coverFilled} 件 / 合計 ${manga.length} 作品`);
  for (const x of added) console.log(`  + ${x.start} ${x.title}${x.cover ? "" : " (表紙なし・タイトル表示)"}`);

  if (DRY_RUN) { console.log("DRY_RUN のため書き込みなし"); return; }
  if (!added.length && !coverFilled) { console.log("変更なし"); return; }

  let out = html
    .replace(/var GENRES = \[.*?\];/s, `var GENRES = ${JSON.stringify(genres)};`)
    .replace(/var M = \[.*?\];\nvar ANSWERS/s, `var M = ${JSON.stringify(manga)};\nvar ANSWERS`);
  // 静的HTML側の作品数表示も実数に合わせる (JS表示と二重に担保)
  out = out
    .replace(/(人気漫画)\d+(作品)/g, `$1${manga.length}$2`)
    .replace(/(<span data-total>)\d+(<\/span>)/g, `$1${manga.length}$2`)
    .replace(/(<b data-total>)\d+(<\/b>)/g, `$1${manga.length}$2`)
    .replace(/(回答 0 \/ )\d+/g, `$1${manga.length}`);
  if (parseCatalog(out).manga.length !== manga.length) {
    throw new Error("書き込み前検証に失敗したため中止 (書き込みなし)");
  }
  writeFileSync(INDEX, out);
  console.log("index.html を更新しました");
}

main().catch((e) => {
  console.error("更新に失敗しました。index.html は変更していません:", e.message);
  process.exit(1);
});
