/**
 * 文本变体归一化（繁简、异体、全半角、冒号变体）。
 *
 * 识别层使用「保长归一化」：逐 UTF-16 码元映射为等长的规范字符，
 * 因此归一化文本里匹配到的下标可以直接切回原文，展示层保留用户原文。
 */
import { T2S_KEYS, T2S_VALUES } from './variants-data.js';

const T2S = new Map();
for (let i = 0; i < T2S_KEYS.length; i += 1) {
  T2S.set(T2S_KEYS.charCodeAt(i), T2S_VALUES.charCodeAt(i));
}

// 常见日文新字体 / 异体写法（不在 OpenCC 繁简表中，但 NGA 用户可能混用）
const EXTRA_T2S_PAIRS =
  '価价円圆図图発发変变髪发広广険险剣剑売卖続续読读転转軽轻鉄铁楽乐薬药戦战戯戏経经済济実实検检験验権权対对応应営营栄荣桜樱沢泽択择訳译釈释気气帰归斉齐歳岁焼烧縁缘総总聴听脳脑顔颜竜龙亀龟黒黑黙默歯齿児儿県县悪恶圧压囲围隠隐恵惠絵绘拡扩覚觉関关歓欢観观勧劝厳严処处奨奖証证浄净縄绳譲让醸酿粋粹酔醉摂摄専专銭钱捜搜挿插巣巢窓窗騒骚増增蔵藏帯带滝泷単单団团弾弹遅迟鋳铸庁厅徴征懲惩塚冢逓递伝传闘斗悩恼覇霸廃废拝拜抜拔浜滨仏佛辺边舗铺歩步豊丰満满揺摇様样謡谣頼赖覧览両两猟猎緑绿涙泪塁垒霊灵齢龄暦历労劳';
for (let i = 0; i + 1 < EXTRA_T2S_PAIRS.length; i += 2) {
  T2S.set(EXTRA_T2S_PAIRS.charCodeAt(i), EXTRA_T2S_PAIRS.charCodeAt(i + 1));
}

// 形似冒号的字符统一为半角冒号
const COLON_LOOKALIKES = new Set([0x2236, 0xfe30, 0xfe55]);

function mapCodeUnit(code) {
  // 全角 ASCII（！到 ～）→ 半角，长度不变
  if (code >= 0xff01 && code <= 0xff5e) return code - 0xfee0;
  if (code === 0x3000) return 0x20; // 全角空格
  const mapped = T2S.get(code);
  if (mapped !== undefined) return mapped;
  if (COLON_LOOKALIKES.has(code)) return 0x3a;
  if (code === 0x301c) return 0x7e; // 〜 日文波浪线 → ~（连接符）
  if (code === 0x2015) return 0x2d; // ― 水平线 → -（连接符）
  // CJK 兼容表意文字（U+F900–FAFF）按 NFKC 还原为统一汉字后再繁→简
  if (code >= 0xf900 && code <= 0xfaff) {
    try {
      const compat = String.fromCharCode(code).normalize('NFKC');
      if (compat.length === 1 && compat.charCodeAt(0) !== code) return mapCodeUnit(compat.charCodeAt(0));
    } catch {
      // 忽略规范化失败
    }
  }
  return code;
}

/**
 * 识别用归一化：繁体/异体→简体、全角→半角、冒号变体→半角冒号。
 * 严格逐码元 1:1 映射，输出与输入等长，便于把匹配下标切回原文。
 */
export function normalizeDetection(input) {
  const text = String(input ?? '');
  let out = '';
  let last = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const mapped = mapCodeUnit(code);
    if (mapped !== code) {
      out += text.slice(last, i) + String.fromCharCode(mapped);
      last = i + 1;
    }
  }
  return last === 0 ? text : out + text.slice(last);
}

/**
 * 从原文中按正则捕获组下标截取原始文本（正则需带 d 标志）。
 * 归一化文本与原文等长，因此下标可直接复用，展示时保留原文写法。
 */
export function matchSlice(original, match, groupIndex = 0) {
  const indices = match && match.indices && match.indices[groupIndex];
  if (!indices) return match ? (match[groupIndex] ?? '') : '';
  return String(original ?? '').slice(indices[0], indices[1]);
}
