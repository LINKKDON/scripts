// ==UserScript==
// @name         翻译机（修复版）
// @namespace    http://tampermonkey.net/
// @version      1.8.0
// @description  将常用社交网站的内容翻译为中文，直接请求翻译服务，不经过中间服务器。基于 HolynnChen「翻译机」0.99 修复重构。
// @author       HolynnChen（原作者）
// @homepageURL  https://github.com/LINKKDON/scripts
// @supportURL   https://github.com/LINKKDON/scripts/issues
// @updateURL    https://raw.githubusercontent.com/LINKKDON/scripts/main/userscripts/translator.user.js
// @downloadURL  https://raw.githubusercontent.com/LINKKDON/scripts/main/userscripts/translator.user.js
// @match        *://*.twitter.com/*
// @match        *://*.x.com/*
// @match        *://*.youtube.com/*
// @match        *://*.facebook.com/*
// @match        *://*.reddit.com/*
// @match        *://*.5ch.net/*
// @match        *://*.discord.com/*
// @match        *://*.telegram.org/*
// @match        *://*.quora.com/*
// @match        *://*.tiktok.com/*
// @match        *://*.instagram.com/*
// @match        *://*.threads.net/*
// @match        *://*.threads.com/*
// @match        *://*.github.com/*
// @match        *://*.bsky.app/*
// @match        *://news.ycombinator.com/*
// @match        *://www.twitch.tv/*
// @match        *://m.twitch.tv/*
// @match        *://store.steampowered.com/*
// @match        *://steamcommunity.com/*
// @match        *://*.nexusmods.com/*
// @connect      www.bing.com
// @connect      cn.bing.com
// @connect      translate.googleapis.com
// @connect      clients5.google.com
// @connect      m.youdao.com
// @connect      api.interpreter.caiyunai.com
// @connect      api-free.deepl.com
// @connect      api.deepl.com
// @connect      api.cognitive.microsofttranslator.com
// @connect      translation.googleapis.com
// @connect      www.youtube.com
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @grant        GM_addValueChangeListener
// @require      https://cdn.jsdelivr.net/gh/Tampermonkey/utils@3b32b826e84ccc99a0a3e3d8d6e5ce0fa9834f23/requires/gh_2215_make_GM_xhr_more_parallel_again.js#sha256=aa8ec899cd6383602bc80a4a1120f3111fc03bdda5e79c35747efec6cc6bc762
// @run-at       document-body
// ==/UserScript==

'use strict';

/* ============================ 基础设置 ============================ */

const OFF_ENGINE = '关闭翻译';
const DEFAULT_ENGINE = '必应翻译';
const IS_TOP = (() => { try { return window.top === window; } catch (e) { return false; } })();

// site: 可按网站单独设置; option_enable: 还可按单个翻译位置设置(优先级: 翻译位置 > 网站 > 全局)
const BASE_OPTIONS = {
    enable_pass_lang: { declare: '不翻译中文(简体)', default_value: true, site: true },
    enable_pass_lang_cht: { declare: '不翻译中文(繁体)', default_value: true, site: true },
    remove_url: { declare: '自动过滤url', default_value: true, site: true },
    show_info: { declare: '显示翻译源', default_value: true, option_enable: true, site: true },
    fullscrenn_hidden: { declare: '全屏时不显示', default_value: true },
    replace_translate: { declare: '替换式翻译', default_value: false, option_enable: true, site: true },
    compress_storage: { declare: '压缩缓存', default_value: false },
    auto_switch: { declare: '失败时自动切换引擎', default_value: true },
    lazy_translate: { declare: '只翻译滚动到附近的内容', default_value: true, site: true },
    translate_title: { declare: '翻译标题(视频/帖子/模组标题及列表)', default_value: true, site: true },
};
// 旧版本可能把开关存成字符串 'true'/'false'
const normBool = v => (v === 'true' ? true : v === 'false' ? false : v);
const CFG = {};
for (const [key, def] of Object.entries(BASE_OPTIONS)) CFG[key] = normBool(GM_getValue(key, def.default_value));

const enc = encodeURIComponent;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const getStorage = () => { try { return window.sessionStorage; } catch (e) { return null; } };

/* ============================ 网络请求 ============================ */

class TranslateError extends Error {
    constructor(message, { fatal = false, status = 0 } = {}) {
        super(message);
        this.fatal = fatal;
        this.status = status;
    }
}

const HTTP_HINT = { 400: '请求无效', 401: '认证失败', 403: '访问被拒绝', 429: '请求过于频繁', 456: '额度已用完' };

function request(details) {
    return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
            timeout: 15000,
            ...details,
            onload: res => {
                if (res.status >= 200 && res.status < 300) return resolve(res);
                const hint = HTTP_HINT[res.status] ? `（${HTTP_HINT[res.status]}）` : '';
                reject(new TranslateError(`HTTP ${res.status}${hint}`, { status: res.status })); // 是否致命由引擎决定(见 markFatalForKeyed)
            },
            onerror: () => reject(new TranslateError('网络错误')),
            ontimeout: () => reject(new TranslateError('请求超时')),
            onabort: () => reject(new TranslateError('请求被中止')),
        });
    });
}

function parseJSON(text, label) {
    try { return JSON.parse(text); } catch (e) { throw new TranslateError(`${label}返回内容无法解析`); }
}

// shouldContinue: 返回 false 时立即放弃剩余重试(例如其他批次已切换引擎)
async function withRetry(task, times = 3, baseDelay = 600, shouldContinue = null) {
    let lastErr;
    for (let i = 0; i < times; i++) {
        try {
            return await task();
        } catch (err) {
            lastErr = err;
            if (err && err.fatal) break;
            if (shouldContinue && !shouldContinue()) break;
            if (i < times - 1) {
                await sleep(baseDelay * 2 ** i + Math.random() * 300);
                if (shouldContinue && !shouldContinue()) break;
            }
        }
    }
    throw lastErr;
}

/* ============================ 文本工具 ============================ */

const URL_RE = /(https?|ftp|file):\/\/[-A-Za-z0-9+&@#/%?=~_|!:,.;]+[-A-Za-z0-9+&@#/%=~_|]/g;
function urlFilter(text) { return text.replace(URL_RE, ''); }

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
function decodeEntities(str) {
    return String(str).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+)[;；]/gi, (m, e) => {
        if (e[0] === '#') {
            const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            try { return String.fromCodePoint(code); } catch (err) { return m; }
        }
        const v = NAMED_ENTITIES[e.toLowerCase()];
        return v === undefined ? m : v;
    });
}

function htmlToText(html) {
    return decodeEntities(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).trim();
}

function lastMatchIndex(str, re) {
    let idx = -1;
    for (const m of str.matchAll(re)) idx = m.index;
    return idx;
}

// 长文本按 换行 > 句末标点 > 空白/逗号 的优先级切分; 各段直接拼接即为原文
function splitText(text, max) {
    if (text.length <= max) return [text];
    const parts = [];
    let rest = text;
    while (rest.length > max) {
        const win = rest.slice(0, max);
        const minCut = Math.floor(max * 0.3);
        let cut = win.lastIndexOf('\n');
        if (cut < minCut) cut = lastMatchIndex(win, /[.!?。！？;；]/g);
        if (cut < minCut) cut = lastMatchIndex(win, /[\s,，、]/g);
        if (cut < minCut) {
            cut = max - 1;
            if (/[\uD800-\uDBFF]/.test(rest[cut])) cut--;
        }
        parts.push(rest.slice(0, cut + 1));
        rest = rest.slice(cut + 1);
    }
    if (rest) parts.push(rest);
    return parts;
}

function joinChunks(chunks, results) {
    return results.map((r, i) => (chunks[i].endsWith('\n') && !String(r).endsWith('\n') ? r + '\n' : r)).join('').trim();
}

/* ============================ 语言检测(本地, 不再发送给第三方) ============================ */

const RE_HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const RE_KANA = /[\u3040-\u30ff\u31f0-\u31ff]/g;
const RE_HANGUL = /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/g;
const RE_LETTER = /\p{L}/gu;
const TRAD_CHARS = new Set('這個們來時會說對還發經過問題關開點學國實現樣變話應麼將當從進動電給買聽體與無頭見長門車書東區義愛號灣藝歡錢產萬業處邊認識讓請謝氣歲員場報機導讀寫為網頁圖聯統麗陽陰際隊雙雜難靈須顯風飛飯館馬驗魚鳥麥黃齊龍龜歷屬');
const SIMP_CHARS = new Set('这个们来时会说对还发经过问题关开点学国实现样变话应么将当从进动电给买听体与无头见长门车书东区义爱号湾艺欢钱产万业处边认识让请谢气岁员场报机导读写为网页图联统丽阳阴际队双杂难灵须显风飞饭馆马验鱼鸟麦黄齐龙龟历属');
const countOf = (str, re) => (str.match(re) || []).length;
const RE_LATIN = /\p{Script=Latin}/gu;
const RE_LATIN_WORD = /\p{Script=Latin}+/gu;
const RE_HAN_RUN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g;

function detectLang(text) {
    const s = String(text || '');
    const letters = countOf(s, RE_LETTER);
    if (!letters) return 'none';
    // 拉丁字母按「单词」计数: 中文里夹带的代码、命令、产品名(如 TypeScript、npm install、config.yaml)
    // 一个单词就是十几个字母, 按字母算会把整段中文判成外文(GitHub 上尤其常见)
    const words = countOf(s, RE_LATIN_WORD);
    const units = letters - countOf(s, RE_LATIN) + words * 1.5;
    if (countOf(s, RE_KANA) / units > 0.05) return 'ja';
    if (countOf(s, RE_HANGUL) / units > 0.3) return 'ko';
    const han = countOf(s, RE_HAN);
    // 汉字很少、连成一段, 且英文单词较多时, 多半是英文句子里夹的人名/地名(如 visiting 北京大学), 要求更高比例;
    // 「fix: 修复 bug」「求 PR」这类短句英文单词少, 仍按中文处理
    const threshold = han < 6 && words > 3 && countOf(s, RE_HAN_RUN) < 2 ? 0.5 : 0.35;
    if (han && han / units >= threshold) {
        let trad = 0, simp = 0;
        for (const ch of s) {
            if (TRAD_CHARS.has(ch)) trad++;
            else if (SIMP_CHARS.has(ch)) simp++;
        }
        return trad > simp ? 'zh-tw' : 'zh';
    }
    return 'other';
}

function shouldSkip(text, rule = null) {
    const lang = detectLang(text);
    if (lang === 'none') return true;
    if (lang === 'zh') return siteSetting('enable_pass_lang', rule);
    if (lang === 'zh-tw') return siteSetting('enable_pass_lang_cht', rule);
    return false;
}

/* ============================ 编码工具(替代 CryptoJS / js-base64 / LZString) ============================ */

function bytesToB64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}
function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}
function randomHex(len) {
    const bytes = new Uint8Array(Math.ceil(len / 2));
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').slice(0, len);
}
async function deflateToB64(str) {
    const stream = new Blob([str]).stream().pipeThrough(new CompressionStream('deflate'));
    return bytesToB64(new Uint8Array(await new Response(stream).arrayBuffer()));
}
async function inflateFromB64(b64) {
    const stream = new Blob([b64ToBytes(b64)]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Response(stream).text();
}
function caiyunDecode(str) {
    const rot13 = String(str).replace(/[A-Za-z]/g, c => {
        const base = c <= 'Z' ? 65 : 97;
        return String.fromCharCode((c.charCodeAt(0) - base + 13) % 26 + base);
    });
    let b64 = rot13.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    return new TextDecoder().decode(b64ToBytes(b64));
}

/* ============================ 翻译缓存(LRU, 延迟写入, 配额溢出自动淘汰) ============================ */

const Cache = {
    KEY: 'translator-cache-v2',
    MAX_ENTRIES: 3000,
    map: new Map(),
    timer: null,
    async init() {
        const ss = getStorage();
        if (!ss) return;
        try {
            const raw = ss.getItem(this.KEY);
            if (raw) {
                const json = raw.startsWith('z:') ? await inflateFromB64(raw.slice(2)) : raw;
                for (const [k, v] of JSON.parse(json)) if (!this.map.has(k)) this.map.set(k, v);
            }
        } catch (err) {
            // 解压失败(无 DecompressionStream)或数据损坏: 直接丢弃, 避免每次加载都重复失败
            console.warn('[翻译机] 读取缓存失败，已丢弃', err);
            try { ss.removeItem(this.KEY); } catch (e) { /* ignore */ }
        }
        // 清理 0.99 版遗留数据: sessionStorage 压缩缓存 + localStorage 跨标签页同步键
        try { ss.removeItem('translate-merge-cache'); } catch (e) { /* ignore */ }
        try { localStorage.removeItem('translate-merge-cache-sync'); } catch (e) { /* ignore */ }
    },
    key(engine, text) { return engine + '\u0001' + text; },
    get(key) {
        if (!this.map.has(key)) return null;
        const value = this.map.get(key);
        this.map.delete(key);
        this.map.set(key, value);
        return value;
    },
    set(key, value) {
        this.map.delete(key);
        this.map.set(key, value);
        while (this.map.size > this.MAX_ENTRIES) this.map.delete(this.map.keys().next().value);
        this.persistSoon();
    },
    clear() {
        this.map.clear();
        const ss = getStorage();
        try { if (ss) ss.removeItem(this.KEY); } catch (e) { /* ignore */ }
    },
    persistSoon() {
        if (this.timer) return;
        this.timer = setTimeout(() => { this.timer = null; this.persist(); }, 1500);
    },
    async persist() {
        const ss = getStorage();
        if (!ss) return;
        let entries = [...this.map];
        while (entries.length) {
            try {
                let data = JSON.stringify(entries);
                if (CFG.compress_storage && typeof CompressionStream === 'function') data = 'z:' + await deflateToB64(data);
                ss.setItem(this.KEY, data);
                return;
            } catch (err) {
                entries = entries.slice(Math.ceil(entries.length / 2)); // 超出配额: 丢弃较旧的一半
            }
        }
    },
};

/* ============================ 翻译引擎 ============================ */
// 每个引擎: translate(text) -> Promise<string>; 支持批量的引擎另有 translateBatch(texts) -> Promise<string[]>
// maxChars: 单段最大长度(超长自动切分); batchSize / batchChars: 批量请求的条数与总字数上限

function defineEngine(engine) {
    if (!engine.translate && engine.translateBatch) engine.translate = text => engine.translateBatch([text]).then(list => list[0]);
    return engine;
}

function apiKey(name, label) {
    const key = String(GM_getValue('apikey:' + name, '') || '').trim();
    if (!key) throw new TranslateError(`未配置 ${label} API Key，请在油猴菜单「设置 API Key」中填写`, { fatal: true });
    return key;
}

function formBody(obj) { return new URLSearchParams(obj).toString(); }

const ENGINES = {
    '必应翻译': defineEngine({
        maxChars: 1000,
        session: null,
        pending: null,
        pendingCn: null,
        useCn: false,
        auth(force) {
            if (this.session && !force && Date.now() < this.session.expire) return Promise.resolve(this.session);
            // 正在鉴权的站点已被其他批次换掉时重新发起, 不复用旧站点的结果
            if (!this.pending || this.pendingCn !== this.useCn) {
                const wantCn = this.useCn;
                const p = (async () => {
                    const base = wantCn ? 'https://cn.bing.com' : 'https://www.bing.com';
                    const res = await request({ method: 'GET', url: base + '/translator', anonymous: true });
                    const html = res.responseText || '';
                    const IG = (/IG:"([^"]+)"/.exec(html) || [])[1];
                    const IID = (/data-iid="([^"]+)"/.exec(html) || [])[1] || 'translator.5028';
                    const abuse = /params_AbusePreventionHelper\s*=\s*\[(\d+),"([^"]+)",(\d+)/.exec(html);
                    if (!IG || !abuse) throw new TranslateError('必应鉴权信息获取失败');
                    let origin = base;
                    try { if (res.finalUrl) origin = new URL(res.finalUrl).origin; } catch (e) { /* ignore */ }
                    const cn = new URL(origin).hostname === 'cn.bing.com'; // 按实际落地站点记录(www 可能被跳转到 cn)
                    const ttl = Math.min(Number(abuse[3]) || 3600000, 3600000);
                    const session = { cn, origin, IG, IID, sigKey: abuse[1], sig: abuse[2], seq: 1, expire: Date.now() + ttl - 60000 };
                    // 鉴权期间站点已被换掉: 迟到的结果只给本次请求用, 不写入共享会话
                    if (this.useCn === wantCn) { this.useCn = cn; this.session = session; }
                    return session;
                })().finally(() => { if (this.pending === p) this.pending = null; });
                this.pending = p;
                this.pendingCn = wantCn;
            }
            return this.pending;
        },
        async translate(text) {
            // 站点不可用/被拦截/限流时丢弃会话并换另一个站点; cn 取自本次实际使用的站点, 避免并发批次重复翻转
            const failover = cn => { if (this.useCn === cn) { this.session = null; this.useCn = !cn; } };
            let s = null;
            for (let attempt = 0; attempt < 2; attempt++) {
                const tried = this.useCn;
                s = null;
                let res;
                try {
                    s = await this.auth(attempt > 0);
                    res = await request({
                        method: 'POST',
                        url: `${s.origin}/ttranslatev3?isVertical=1&IG=${s.IG}&IID=${s.IID}.${s.seq++}`,
                        data: formBody({ fromLang: 'auto-detect', to: 'zh-Hans', text, tryFetchingGenderDebiasedTranslations: 'true', ['tok' + 'en']: s.sig, key: s.sigKey }),
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': s.origin + '/translator' },
                        anonymous: true,
                    });
                } catch (err) {
                    failover(s ? s.cn : tried); // 鉴权失败/网络错误/被拦截: 下一次重试换站点
                    throw err;
                }
                let data = null;
                try { data = JSON.parse(res.responseText); } catch (e) { /* 验证页等非 JSON 响应 */ }
                const item = Array.isArray(data) && data[0] && data[0].translations && data[0].translations[0];
                if (item && typeof item.text === 'string') return item.text;
                // 205: 会话过期或被限流, 同一会话重试没有意义: 立即换站点并报错
                if (res.status === 205 || (data && data.statusCode === 205)) {
                    failover(s.cn);
                    throw new TranslateError('必应翻译被限流或会话失效（205）');
                }
                // 其他 JSON 错误(如 statusCode 400)通常由文本本身引起, 换会话/站点无用: 直接报错
                if (data && typeof data === 'object' && !Array.isArray(data) && data.statusCode) {
                    throw new TranslateError(`必应翻译返回异常（${data.statusCode}）`);
                }
                // 非 JSON(验证页等): 强制重新鉴权再试一次
            }
            failover(s.cn); // 重新鉴权后仍是验证页: 下次换另一个站点
            throw new TranslateError('必应翻译返回异常');
        },
    }),

    '谷歌翻译': defineEngine({
        maxChars: 800, batchSize: 16, batchChars: 800, // GET 请求, 控制 URL 长度
        prefer: 0,
        endpoints: [
            'https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=zh-CN',
            'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=zh-CN',
        ],
        async translateBatch(texts) {
            let lastErr;
            for (let i = 0; i < this.endpoints.length; i++) {
                const idx = (this.prefer + i) % this.endpoints.length;
                try {
                    const url = this.endpoints[idx] + '&' + texts.map(t => 'q=' + enc(t)).join('&');
                    const res = await request({ method: 'GET', url, anonymous: true, nocache: true });
                    const data = parseJSON(res.responseText, '谷歌翻译');
                    if (!Array.isArray(data)) throw new TranslateError('谷歌翻译返回格式异常');
                    const list = texts.length === 1 && typeof data[0] === 'string' ? [data[0]] : data.map(item => (Array.isArray(item) ? item[0] : item));
                    if (list.length !== texts.length || list.some(v => typeof v !== 'string')) throw new TranslateError('谷歌翻译返回格式异常');
                    this.prefer = idx; // 记住可用的接口
                    return list;
                } catch (err) {
                    lastErr = err;
                }
            }
            throw lastErr;
        },
    }),

    '有道翻译mobile': defineEngine({
        maxChars: 2000,
        async translate(text) {
            const res = await request({
                method: 'POST',
                url: 'https://m.youdao.com/translate',
                data: formBody({ inputtext: text, type: 'AUTO' }),
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                anonymous: true,
            });
            const block = /id="translateResult">([\s\S]*?)<\/ul>/.exec(res.responseText || '');
            const items = block ? [...block[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map(m => htmlToText(m[1])) : [];
            if (!items.length) throw new TranslateError('有道翻译返回异常');
            return items.join('\n');
        },
    }),

    '彩云小译': defineEngine({
        maxChars: 3000, batchSize: 20, batchChars: 3000,
        TOKEN: 'token:qgemv4jr1y38jyq6vhvi',
        session: null,
        pending: null,
        auth(force) {
            if (this.session && !force) return Promise.resolve(this.session);
            if (!this.pending) {
                this.pending = (async () => {
                    const browser_id = randomHex(32);
                    const res = await request({
                        method: 'POST',
                        url: 'https://api.interpreter.caiyunai.com/v1/user/jwt/generate',
                        timeout: 30000,
                        headers: { 'Content-Type': 'application/json', 'X-Authorization': this.TOKEN, 'Origin': 'https://fanyi.caiyunapp.com' },
                        data: JSON.stringify({ browser_id }),
                    });
                    const jwt = parseJSON(res.responseText, '彩云小译').jwt;
                    if (!jwt) throw new TranslateError('彩云小译鉴权失败');
                    this.session = { browser_id, jwt };
                    return this.session;
                })().finally(() => { this.pending = null; });
            }
            return this.pending;
        },
        async translateBatch(texts) {
            const lines = [], spans = [];
            for (const t of texts) {
                const ls = t.split('\n');
                spans.push([lines.length, ls.length]);
                lines.push(...ls);
            }
            for (let attempt = 0; attempt < 2; attempt++) {
                const s = await this.auth(attempt > 0); // jwt 失效时重新鉴权一次
                let res;
                try {
                    res = await request({
                        method: 'POST',
                        url: 'https://api.interpreter.caiyunai.com/v1/translator',
                        timeout: 30000, // 彩云首个请求常需 10 秒以上
                        headers: { 'Content-Type': 'application/json', 'X-Authorization': this.TOKEN, 'T-Authorization': s.jwt },
                        data: JSON.stringify({ source: lines, trans_type: 'auto2zh', detect: true, browser_id: s.browser_id }),
                    });
                } catch (err) {
                    // jwt 过期时服务端返回 401/403: 丢弃缓存的 jwt, 重新鉴权再试一次
                    if ([401, 403].includes(err.status)) {
                        if (this.session === s) this.session = null;
                        if (attempt === 0) continue;
                    }
                    throw err;
                }
                const data = parseJSON(res.responseText, '彩云小译');
                if (Array.isArray(data.target) && data.target.length === lines.length) {
                    const out = data.target.map(caiyunDecode);
                    return spans.map(([start, n]) => out.slice(start, start + n).join('\n'));
                }
            }
            throw new TranslateError('彩云小译返回异常');
        },
    }),

    'DeepL API(需Key)': defineEngine({
        keyId: 'deepl',
        maxChars: 5000, batchSize: 40, batchChars: 20000,
        async translateBatch(texts) {
            const key = apiKey('deepl', 'DeepL');
            const host = /:fx$/.test(key) ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
            const res = await request({
                method: 'POST',
                url: host + '/v2/translate',
                headers: { 'Authorization': 'DeepL-Auth-Key ' + key, 'Content-Type': 'application/json' },
                data: JSON.stringify({ text: texts, target_lang: 'ZH-HANS' }),
                anonymous: true,
            });
            const list = (parseJSON(res.responseText, 'DeepL').translations || []).map(t => t.text);
            if (list.length !== texts.length) throw new TranslateError('DeepL 返回格式异常');
            return list;
        },
    }),

    '微软Azure(需Key)': defineEngine({
        keyId: 'azure',
        maxChars: 5000, batchSize: 50, batchChars: 20000,
        async translateBatch(texts) {
            const key = apiKey('azure', 'Azure Translator');
            const region = String(GM_getValue('apikey:azure_region', '') || '').trim();
            const headers = { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'application/json' };
            if (region) headers['Ocp-Apim-Subscription-Region'] = region;
            const res = await request({
                method: 'POST',
                url: 'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=zh-Hans',
                headers,
                data: JSON.stringify(texts.map(t => ({ Text: t }))),
                anonymous: true,
            });
            const data = parseJSON(res.responseText, 'Azure');
            const list = Array.isArray(data) ? data.map(d => d && d.translations && d.translations[0] && d.translations[0].text) : [];
            if (list.length !== texts.length || list.some(v => typeof v !== 'string')) throw new TranslateError('Azure 返回格式异常');
            return list;
        },
    }),

    'Google Cloud(需Key)': defineEngine({
        keyId: 'gcloud',
        maxChars: 5000, batchSize: 100, batchChars: 20000,
        async translateBatch(texts) {
            const key = apiKey('gcloud', 'Google Cloud Translation');
            const res = await request({
                method: 'POST',
                url: 'https://translation.googleapis.com/language/translate/v2?key=' + enc(key),
                headers: { 'Content-Type': 'application/json' },
                data: JSON.stringify({ q: texts, target: 'zh-CN', format: 'text' }),
                anonymous: true,
            });
            const data = parseJSON(res.responseText, 'Google Cloud');
            const list = ((data.data && data.data.translations) || []).map(t => decodeEntities(t.translatedText));
            if (list.length !== texts.length) throw new TranslateError('Google Cloud 返回格式异常');
            return list;
        },
    }),
};

const API_KEY_FIELDS = [
    ['deepl', 'DeepL API Key（免费版以 :fx 结尾）'],
    ['azure', 'Azure Translator Key'],
    ['azure_region', 'Azure 资源区域（如 eastasia，全局资源可留空）'],
    ['gcloud', 'Google Cloud Translation API Key'],
];

// 已失效/已剔除引擎 -> 迁移目标
const ENGINE_MIGRATION = {
    '谷歌翻译mobile': '谷歌翻译',
    'Deepl翻译': DEFAULT_ENGINE,
    '腾讯翻译': DEFAULT_ENGINE,
    '腾讯AI翻译': DEFAULT_ENGINE,
    '百度翻译': DEFAULT_ENGINE,
    'Papago翻译': DEFAULT_ENGINE,
    '阿里翻译': DEFAULT_ENGINE,
    '爱词霸翻译': DEFAULT_ENGINE,
    '有道翻译': '有道翻译mobile',
};

// rule: 当前网站规则; 网站单独指定了引擎(或关闭翻译)时优先使用
function resolveEngineName(rule = null) {
    if (rule) {
        const site = GM_getValue(siteKey('translate_choice', rule), '');
        if (site === OFF_ENGINE || ENGINES[site]) return site;
    }
    let choice = GM_getValue('translate_choice', DEFAULT_ENGINE);
    if (choice !== OFF_ENGINE && !ENGINES[choice]) {
        const next = ENGINE_MIGRATION[choice] || DEFAULT_ENGINE;
        console.log(`[翻译机] 引擎「${choice}」已失效，自动切换为「${next}」`);
        GM_setValue('translate_choice', next);
        choice = next;
    }
    return choice;
}

/* ============================ 翻译队列(去重 / 合批 / 并发控制 / 重试 / 长文本切分) ============================ */

const Translator = {
    MAX_CONCURRENCY: 4,
    BATCH_WAIT: 40,
    engineName: null,
    engine: null,
    inflight: new Map(),
    queue: [],
    active: 0,
    timer: null,
    FAILURE_COOLDOWN: 15000, // 所有引擎都失败后暂停请求的时长
    downUntil: 0,
    downErr: null,
    downTimer: null,
    preferred: null,         // 用户选择的引擎(自动切换不改变它)
    listeners: new Set(),    // 状态变化(切换引擎/进入或解除冷却)的订阅者: 悬浮球状态、冷却结束后重扫
    onChange(fn) { this.listeners.add(fn); },
    emit() {
        for (const fn of this.listeners) {
            try { fn(); } catch (e) { console.warn('[翻译机] 状态回调出错', e); }
        }
    },
    use(name) {
        this.preferred = name;
        this.switchTo(name);
    },
    switchTo(name) {
        const changed = this.engineName !== name;
        this.engineName = name;
        this.engine = ENGINES[name] || null;
        if (changed) this.emit();
    },
    // opts.urgent: 插到队首(当前字幕句); opts.noStore: 结果不写入持久缓存(字幕句子量大, 会挤掉页面内容的缓存)
    async translate(text, opts = {}) {
        if (!this.engine) throw new TranslateError('未选择翻译引擎', { fatal: true });
        const chunks = splitText(text, this.engine.maxChars || 1000);
        const results = await Promise.all(chunks.map(c => (c.trim() ? this.translateUnit(c, opts) : Promise.resolve({ text: c, engine: null }))));
        const engine = [...new Set(results.map(r => r.engine).filter(Boolean))].join(' + ') || this.engineName;
        const texts = results.map(r => r.text);
        return { text: chunks.length === 1 ? texts[0] : joinChunks(chunks, texts), engine };
    },
    translateUnit(text, opts = {}) {
        const key = Cache.key(this.engineName, text);
        const cached = Cache.get(key);
        if (cached != null) return Promise.resolve({ text: cached, engine: this.engineName });
        // 进行中的请求按原文去重(与引擎无关): 自动切换后同一原文不会重复请求
        if (this.inflight.has(text)) {
            if (opts.urgent) { // 已在排队的普通请求提到队首
                const i = this.queue.findIndex(q => q.text === text);
                if (i > 0) this.queue.unshift(...this.queue.splice(i, 1));
            }
            return this.inflight.get(text);
        }
        const promise = new Promise((resolve, reject) => {
            const item = { text, resolve, reject, noStore: !!opts.noStore }; // 缓存在完成时按实际引擎写入
            if (opts.urgent) this.queue.unshift(item); else this.queue.push(item);
            this.schedule();
        }).finally(() => this.inflight.delete(text));
        this.inflight.set(text, promise);
        return promise;
    },
    schedule() {
        if (this.timer) return;
        this.timer = setTimeout(() => { this.timer = null; this.pump(); }, this.BATCH_WAIT);
    },
    takeBatch() {
        const engine = this.engine;
        if (!engine || !engine.translateBatch) return [this.queue.shift()]; // 翻译已关闭时 run() 会直接拒绝
        const batch = [];
        let chars = 0;
        while (this.queue.length && batch.length < (engine.batchSize || 1)) {
            const next = this.queue[0];
            if (batch.length && chars + next.text.length > (engine.batchChars || Infinity)) break;
            batch.push(this.queue.shift());
            chars += next.text.length;
        }
        return batch;
    },
    pump() {
        while (this.active < this.MAX_CONCURRENCY && this.queue.length) {
            const batch = this.takeBatch();
            this.active++;
            this.run(batch).finally(() => {
                this.active--;
                if (this.queue.length) this.pump();
            });
        }
    },
    async run(batch) {
        const texts = batch.map(item => item.text);
        let lastErr;
        for (;;) {
            if (this.isDown() || !this.engine) break; // 冷却中, 或翻译已在运行中被关闭
            const name = this.engineName, engine = this.engine;
            // 还有备用引擎时少重试一次以尽快切换; 其他批次已切换引擎或已进入冷却时, 立即放弃当前引擎
            const retries = CFG.auto_switch && this.hasFallback(name) ? 2 : 3;
            try {
                const results = await withRetry(() => translateWith(engine, texts).catch(err => { throw markFatalForKeyed(engine, err); }), retries, 600,
                    () => this.engineName === name && !this.isDown());
                this.failedAt.delete(name);
                // 冷却期间仍有引擎成功: 解除冷却并改用它
                if (this.isDown()) {
                    this.downUntil = 0;
                    this.downErr = null;
                    this.failedAt = this.failedSnapshot || new Map(); // 恢复冷却前的失败记录, 避免马上又去试已知故障的引擎
                    this.failedAt.delete(name);
                    this.switchTo(name);
                    clearTimeout(this.downTimer);
                    this.emit();
                }
                batch.forEach((item, i) => {
                    const value = String(results[i] == null ? '' : results[i]);
                    if (value.trim() && !item.noStore) Cache.set(Cache.key(name, item.text), value);
                    item.resolve({ text: value, engine: name });
                });
                return;
            } catch (err) {
                lastErr = err;
                if (err && typeof err === 'object' && !err.engine) err.engine = name; // 出错提示显示实际报错的引擎
                // 等待期间引擎已被用户或其他批次换掉: 不归咎当前选择的引擎, 直接用新引擎重试(关闭翻译则结束)
                if (this.engineName !== name) { if (!this.engine) break; continue; }
                if (!CFG.auto_switch) { if (!this.isDown()) this.markDown(err, name); break; } // 不切换, 只冷却
                if (!this.switchFrom(name, err)) break;
            }
        }
        const err = this.isDown() ? this.downErr : (lastErr || new TranslateError('翻译已关闭', { fatal: true }));
        batch.forEach(item => item.reject(err));
    },
    // 自动切换: 仅当前页面生效, 不修改用户保存的引擎选择
    FAIL_TTL: 60000,         // 引擎失败后这段时间内不会再被自动切换选中
    failedAt: new Map(),
    recentlyFailed(n) { return Date.now() - (this.failedAt.get(n) || 0) < this.FAIL_TTL; },
    fallbackOrder() {
        return Object.keys(ENGINES).filter(n => {
            const e = ENGINES[n];
            return !e.keyId || !!String(GM_getValue('apikey:' + e.keyId, '') || '').trim();
        });
    },
    switchFrom(failedName, err) {
        if (this.isDown()) return false;
        if (this.engineName !== failedName) return true; // 其他批次已切换, 直接用新引擎重试
        this.failedAt.set(failedName, Date.now());
        const next = this.fallbackOrder().find(n => !this.recentlyFailed(n));
        if (!next) { this.markDown(err); return false; }
        console.warn(`[翻译机] 「${failedName}」不可用（${(err && err.message) || err}），本页自动切换为「${next}」`);
        this.switchTo(next);
        return true;
    },
    hasFallback(name) {
        return this.fallbackOrder().some(n => n !== name && !this.recentlyFailed(n));
    },
    isDown() { return Date.now() < this.downUntil; },
    // 全部引擎失败(或关闭自动切换时当前引擎失败): 进入冷却期, 期间新请求直接失败, 不再占用并发;
    // 冷却后从用户选择的引擎重新开始
    markDown(err, single) {
        const msg = (err && err.message) || String(err);
        this.downUntil = Date.now() + this.FAILURE_COOLDOWN;
        const what = single ? `「${single}」不可用` : '所有翻译引擎均不可用';
        this.downErr = new TranslateError(`${what}（${msg}），${this.FAILURE_COOLDOWN / 1000} 秒内暂停请求`);
        // 冷却类错误: 页面上不逐条提示, 冷却结束后自动重试; Key 无效/额度用完等致命错误重试无用, 直接提示
        this.downErr.cooldown = !(err && err.fatal);
        this.failedSnapshot = new Map(this.failedAt);
        this.failedAt.clear();
        if (this.preferred && ENGINES[this.preferred]) this.switchTo(this.preferred);
        console.warn('[翻译机] ' + this.downErr.message);
        clearTimeout(this.downTimer);
        this.downTimer = setTimeout(() => this.emit(), this.FAILURE_COOLDOWN + 50); // 冷却结束: 通知重扫与刷新状态
        this.emit();
    },
    resetFailures() {
        this.downUntil = 0;
        this.downErr = null;
        this.failedSnapshot = null;
        this.failedAt.clear();
        if (this.preferred && ENGINES[this.preferred]) this.switchTo(this.preferred); // 手动重试从用户选择的引擎重新开始
        clearTimeout(this.downTimer);
        this.emit();
    },
};

// 只有需要 API Key 的引擎才把 400/401/403/456 视为致命错误(不再重试); 免 Key 引擎的这些状态多为临时拦截/限流, 照常重试
function markFatalForKeyed(engine, err) {
    if (err && engine && engine.keyId && [400, 401, 403, 456].includes(err.status)) {
        err.fatal = true;
        // 400 也可能是请求本身有问题, 不一口咬定是 Key 的错
        if (!/API Key/.test(err.message)) err.message += err.status === 400 ? '，请求无效或 API Key 无效' : '，请检查 API Key 与额度';
    }
    return err;
}

// 用指定引擎翻译一组文本: 按该引擎的长度/批量上限重新切分与合批
async function translateWith(engine, texts) {
    const pieces = texts.map(t => splitText(t, engine.maxChars || 1000));
    const flat = pieces.flat();
    let out = [];
    if (engine.translateBatch) {
        for (let i = 0; i < flat.length;) {
            let j = i, chars = 0;
            while (j < flat.length && j - i < (engine.batchSize || 1) && (j === i || chars + flat[j].length <= (engine.batchChars || Infinity))) {
                chars += flat[j].length;
                j++;
            }
            out.push(...await engine.translateBatch(flat.slice(i, j)));
            i = j;
        }
    } else {
        out = await Promise.all(flat.map(t => engine.translate(t)));
    }
    let k = 0;
    return pieces.map(ch => {
        const res = out.slice(k, k + ch.length);
        k += ch.length;
        return ch.length === 1 ? res[0] : joinChunks(ch, res);
    });
}

/* ============================ DOM 工具 ============================ */

const MARK = 'translate';            // data-translate 标记
const NODE_CLASS = 'translate-processed-node';
const claimed = new WeakSet();       // 正在处理/已处理的元素(弱引用, 不阻止 GC)
const silentRetries = new WeakMap(); // 元素因冷却被静默重试的次数

// 撤销标记, 让元素在下次扫描时重新处理(冷却、关闭翻译、规则变化、元素被移出页面时用)
function release(el) {
    if (el && el.dataset) delete el.dataset[MARK];
    claimed.delete(el);
}

function isOwnNode(el) {
    return !!(el.closest && el.closest('.' + NODE_CLASS));
}

function baseSelector(selector, customFilter) {
    return () => {
        let items = Array.from(document.querySelectorAll(selector)).filter(item =>
            !item.dataset[MARK] &&
            !claimed.has(item) &&
            !isOwnNode(item) &&
            !Array.from(item.children).some(child => child.dataset && child.dataset[MARK]));
        if (customFilter) items = customFilter(items);
        return items;
    };
}

function baseTextGetter(e) {
    return e.innerText || e.textContent || '';
}

function unclamp(el) {
    if (!el || el.nodeType !== 1) return;
    // 部分站点(如 YouTube 新版评论)的自定义元素会覆盖 style 属性, 不能假定其为 CSSStyleDeclaration
    try {
        const s = el.style;
        if (s && typeof s.setProperty === 'function') {
            s.setProperty('-webkit-line-clamp', 'unset');
            s.setProperty('max-height', 'unset');
            return;
        }
    } catch (e) { /* 回退到 style 属性 */ }
    try {
        const cur = el.getAttribute('style') || '';
        if (!/line-clamp:\s*unset/.test(cur)) {
            const sep = cur && !cur.trim().endsWith(';') ? ';' : '';
            el.setAttribute('style', cur + sep + '-webkit-line-clamp:unset;max-height:unset');
        }
    } catch (e) { /* 忽略 */ }
}

// 同一网站的多条规则共用一份「本站设置」(如 YouTube 视频页/短视频/社区/直播聊天)
const SITE_OF = {
    '推特通用': 'X / Twitter', 'x通用': 'X / Twitter',
    'youtube 直播聊天': 'YouTube', 'youtube 短视频': 'YouTube', 'youtube pc通用': 'YouTube', 'youtube mobile通用': 'YouTube', 'youtube 社区': 'YouTube',
    'reddit旧版': 'Reddit', 'reddit通用': 'Reddit',
    'telegram聊天新': 'Telegram', 'telegram聊天': 'Telegram',
    'steam商店评测': 'Steam', 'steam社区': 'Steam',
    'nexusmods论坛': 'Nexus Mods', 'nexusmods': 'Nexus Mods',
};
function siteOf(rule) { return rule ? SITE_OF[rule.name] || rule.name : ''; }
function siteKey(key, rule) { return `site_setting:${key}:${siteOf(rule)}`; }

// 设置的三级覆盖: 翻译位置 > 网站 > 全局; 未单独设置时取上一级
function siteSetting(key, rule) {
    if (rule) {
        const v = GM_getValue(siteKey(key, rule), null);
        if (v !== null && v !== undefined) return normBool(v);
    }
    return CFG[key];
}

function optionSetting(key, rule, option) {
    const v = GM_getValue(`option_setting:${key}:${rule.name}-${option.name}`, null);
    return v === null || v === undefined ? siteSetting(key, rule) : normBool(v);
}

// 译文前的引擎小标签用英文短名: 必应翻译 → Bing, 有道翻译mobile → Youdao; 多引擎分段时逐个转换
const ENGINE_LABEL = {
    '必应翻译': 'Bing', '谷歌翻译': 'Google', '有道翻译mobile': 'Youdao', '彩云小译': 'Caiyun',
    'DeepL API(需Key)': 'DeepL', '微软Azure(需Key)': 'Azure', 'Google Cloud(需Key)': 'Google Cloud',
};
const shortOne = name => ENGINE_LABEL[name]
    || String(name || '').replace(/（.*?）|\(.*?\)/g, '').replace(/mobile$|\s*API$/i, '').replace(/翻译$/, '').trim() || name;
const shortEngine = name => String(name || '').split(' + ').map(shortOne).join(' + ');

function engineBadge(name) {
    const b = document.createElement('span');
    b.className = NODE_CLASS;
    b.dataset[MARK] = 'processed';
    b.textContent = shortEngine(name);
    b.title = name;
    b.style.cssText = 'display:inline-block;font-size:0.72em;line-height:1.35;padding:0 0.35em;margin-right:0.45em;border:1px solid currentColor;border-radius:0.3em;opacity:0.7;vertical-align:0.08em;user-select:none;white-space:nowrap;letter-spacing:0.02em';
    return b;
}

let bulkRetry = false; // 「重试失败项」批量重试时只重置一次失败记录
function retryElement(element, spanNode) {
    spanNode.remove();
    release(element);
    silentRetries.delete(element);
    if (!bulkRetry) Translator.resetFailures(); // 手动重试不受冷却限制
    Scanner.schedule();
}

function baseTextSetter({ element, translatorName, text, rawText, rule, option, error }) {
    const replace = !error && !option.noReplace && optionSetting('replace_translate', rule, option); // 链接类标题不做替换, 否则链接失效
    const showInfo = optionSetting('show_info', rule, option);
    const compact = !!option.compact; // 聊天/标题/字幕: 译文紧跟原文
    const spanNode = document.createElement('span');
    spanNode.className = NODE_CLASS;
    spanNode.dataset[MARK] = 'processed';
    // 非替换: 译文另起一行并稍微淡化, 与原文区分; 普通内容左侧再加细线、字号略小, compact 只换行; 替换模式保持行内原样
    spanNode.style.cssText = replace ? 'white-space:pre-wrap'
        : compact ? 'display:block;white-space:pre-wrap;margin-top:0.15em;opacity:0.78' + (option.small ? ';font-size:0.7em;font-weight:normal;line-height:1.4' : '')
        : 'display:block;white-space:pre-wrap;margin-top:0.4em;padding-left:0.6em;border-left:2px solid rgba(128,128,128,0.35);opacity:0.8;font-size:0.95em';
    const fill = body => {
        spanNode.replaceChildren();
        if (showInfo) spanNode.append(engineBadge(translatorName));
        spanNode.append(body);
    };
    const stop = ev => { ev.preventDefault(); ev.stopPropagation(); };

    if (error) {
        const brief = error.length > 40 ? error.slice(0, 40) + '…' : error; // 完整原因放在悬停提示里
        fill(`翻译出错：${brief}（点击重试）`);
        spanNode.title = error;
        spanNode.dataset.translateError = '1'; // 面板「重试失败项」据此批量重试
        spanNode.style.cursor = 'pointer';
        spanNode.style.opacity = '0.7';
        spanNode.addEventListener('click', ev => { stop(ev); retryElement(element, spanNode); });
        element.appendChild(spanNode);
    } else if (replace) {
        // 替换模式: 保留原节点(链接/@/表情不丢失), 点击译文切换原文
        const originals = Array.from(element.childNodes);
        fill(text || '翻译异常');
        spanNode.title = rawText + '\n\n（点击切换原文）';
        spanNode.style.cursor = 'pointer';
        const back = document.createElement('span');
        back.className = NODE_CLASS;
        back.dataset[MARK] = 'processed';
        back.textContent = ' [译]';
        back.style.cssText = 'cursor:pointer;opacity:0.6;font-size:0.85em';
        back.title = '点击切换译文';
        spanNode.addEventListener('click', ev => { stop(ev); element.replaceChildren(...originals, back); });
        back.addEventListener('click', ev => { stop(ev); element.replaceChildren(spanNode); });
        element.replaceChildren(spanNode);
    } else {
        fill(text || '翻译异常');
        element.appendChild(spanNode);
    }
    unclamp(element);
    return spanNode;
}

// 推特/X 类: 移除行数限制(译文本身已是块状显示)
function clampFreeSetter(options) {
    unclamp(options.element);
    baseTextSetter(options);
}

// YouTube 类: 展开被折叠的评论/简介
function expandSetter(options) {
    baseTextSetter(options);
    const el = options.element;
    const hosts = [el.parentNode && el.parentNode.parentNode, el.closest && el.closest('ytd-expander,#expander')];
    for (const host of new Set(hosts)) {
        try { if (host && host.removeAttribute) host.removeAttribute('collapsed'); } catch (e) { /* 忽略 */ }
    }
}

/* ============================ 站点规则 ============================ */
// 按顺序匹配, 取第一条命中且启用的规则; 更具体的规则必须放在通用规则之前

const twitterOptions = () => [
    { name: '推文', selector: baseSelector('div[dir="auto"][lang]'), textGetter: baseTextGetter, textSetter: clampFreeSetter },
    { name: '背景信息', selector: baseSelector('div[data-testid=birdwatch-pivot]>div[dir=ltr]'), textGetter: baseTextGetter, textSetter: clampFreeSetter },
];

const githubParagraphFilter = items => items.filter(i => {
    const names = [...new Set([...i.childNodes].map(n => n.nodeName))];
    return names.length > 1 || (names.length === 1 && names[0] === '#text');
});

// 延迟到下一轮事件循环插入(等站点自身渲染完成); 异步回调中的异常需要单独捕获
const deferredSetter = options => setTimeout(() => {
    if (!options.element.isConnected) return;
    try { baseTextSetter(options); } catch (err) { console.warn('[翻译机] 插入译文失败', err); }
}, 0);

// GitHub: 按段落/列表项/小标题翻译; 跳过编辑框预览等用户自己正在写的内容
const GH_BLOCKS = ':is(p, li:not(:has(p, ul, ol)), h1, h2, h3, h4, h5, h6)';
const githubFilter = items => githubParagraphFilter(items).filter(i => !i.closest('form, .preview-content, .js-preview-body'));

// 只保留最外层: 容器与其内部元素都命中时只翻译容器, 且祖先已处理过的不再重复翻译
const outermost = items => items.filter(i =>
    !(i.parentElement && i.parentElement.closest('[data-' + MARK + ']')) && !items.some(o => o !== i && o.contains(i)));

// 类名被混淆的页面(Steam 新版商店页): 在容器内找直接含有较长文字的元素;
// 默认跳过链接/按钮(用户名、游戏时长等)和筛选器(label、下拉列表项里的说明文字)
// inside: 只取位于该选择器容器内的文字(如整张评测卡片是 [role=button] 时, 卡片本身不算要跳过的按钮)
// visibleOnly: 跳过 display:none 的元素(Steam 活动卡片的悬停层里有一份重复的摘要)
function ownTextOf(el) {
    return Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
}
// exclude: 额外的排除条件(如 Steam 评测里的 PC 配置)
function textBlockSelector(rootSelector, { minLen = 40, tags = 'div,p,span', allowLinks = false, inside = '', visibleOnly = false, exclude = null } = {}, extraSelector = '') {
    const extra = extraSelector ? baseSelector(extraSelector) : null;
    const skip = (allowLinks ? '' : 'a,') + '[role=button],button,label,[role=listitem],[role=dialog],[role=tooltip]';
    return () => {
        const out = [];
        for (const root of document.querySelectorAll(rootSelector)) {
            for (const el of root.querySelectorAll(tags)) {
                if (el.dataset[MARK] || claimed.has(el) || isOwnNode(el)) continue;
                if (el.parentElement && el.parentElement.closest('[data-' + MARK + ']')) continue; // 所在评测已翻译过: 不再单独翻译其中的剧透/小标题
                if (el.querySelector('[data-' + MARK + ']')) continue; // 内部已有翻译过的块: 外层再翻会把译文也读进去
                // inside 取 root 内最外层的匹配(卡片本身), 卡片里嵌套的 role=button(Read More、投票等)仍按按钮跳过
                let box = inside ? el.closest(inside) : null;
                while (box && box.parentElement) {
                    const up = box.parentElement.closest(inside);
                    if (!up || !root.contains(up)) break;
                    box = up;
                }
                if (inside && (!box || !root.contains(box))) continue; // 卡片必须在 root 内, root 外层的匹配不算
                const blocker = el.closest(skip);
                // 只看 root 内部的链接/按钮; root 本身或其外层(如整张活动卡片外的 role=button)不算
                if (blocker && blocker !== root && root.contains(blocker) && !(box && (blocker === box || blocker.contains(box)))) continue;
                if (ownTextOf(el).length < minLen) continue;
                if (exclude && exclude(el)) continue;
                if (visibleOnly && !el.getClientRects().length) continue;
                if (out.some(o => o.contains(el))) continue;
                out.push(el);
            }
        }
        return extra ? out.concat(extra()) : out;
    };
}

// Steam 社区评测卡片: 去掉卡片里的发布日期/抢先体验/免费获得等标记
const steamCardText = e => Array.from(e.childNodes)
    .filter(n => !(n.nodeType === 1 && n.matches('.date_posted,.early_access_review,.received_compensation')))
    .map(n => (n.nodeName === 'BR' ? '\n' : n.textContent)).join('').trim();

// 标题类元素: 只取第一个链接的文字(不含站点名等附加信息)
const firstLinkText = sel => e => { const a = e.querySelector(sel); return a ? a.textContent : ''; };

// Steam「关于此游戏」整块翻译: 去掉开头的「About This Game」小标题; 译文放在小标题下方(描述常被折叠, 放末尾看不到)
const steamAboutText = e => {
    const t = (e.innerText || e.textContent || '').trim();
    const head = e.firstElementChild && e.firstElementChild.tagName === 'H2' ? (e.firstElementChild.innerText || '').trim() : '';
    return head && t.startsWith(head) ? t.slice(head.length).trim() : t;
};
function steamAboutSetter(options) {
    const span = baseTextSetter(options);
    const el = options.element;
    if (!span || span.parentNode !== el) return;
    const head = el.firstElementChild && el.firstElementChild.tagName === 'H2' ? el.firstElementChild : null;
    if (head) head.after(span); else el.prepend(span);
    span.style.margin = '0 0 1em';
}

// Steam 评测里的「评测者的 PC 配置」(系统/CPU/显卡/内存)不翻译:
// 配置块以「Reviewer's PC Specs:」「评测者的 PC 配置：」小标题开头, 各行带 RAM/VRAM 容量
// 配置行必须短且以「RAM: 16 GB」这类容量结尾, 正文里顺带提到配置的评测仍要翻译
const RE_SPECS_HEAD = /\bPC\b[^:：]{0,20}[:：]\s*$|配置\s*[:：]\s*$/i;
const RE_SPECS_LINE = /(\bV?RAM|内存|显存)\s*[:：]\s*\d+(\.\d+)?\s*[KMGT]i?B\s*$/i;
function isSteamSpecs(el) {
    const t = ownTextOf(el);
    if (t.length < 120 && RE_SPECS_LINE.test(t)) return true;
    const head = el.parentElement && el.parentElement.firstElementChild;
    if (!head || head === el) return false;
    const h = (head.textContent || '').trim();
    return h.length < 40 && RE_SPECS_HEAD.test(h);
}

// 创意工坊标题: 标题栏是固定高度, 译文另起一行时撑开标题栏, 避免和下面的内容重叠
function workshopTitleSetter(options) {
    baseTextSetter(options);
    const header = options.element.closest('.workshopItemDetailsHeader');
    if (header) { header.style.setProperty('height', 'auto'); header.style.setProperty('min-height', '44px'); }
}

// YouTube 视频标题: 切换视频时标题元素被复用, 文字变了就撤掉旧译文重新翻译
const ytTitleText = e => { const s = e.querySelector('yt-formatted-string'); return s ? s.textContent.trim() : ''; };
function ytTitleSelector() {
    const out = [];
    for (const h of document.querySelectorAll('ytd-watch-metadata #title h1')) {
        const text = ytTitleText(h);
        if (h.dataset[MARK] && h.dataset.translateSrc !== text) {
            for (const n of h.querySelectorAll(':scope > .' + NODE_CLASS)) n.remove();
            release(h);
        }
        if (text && !h.dataset[MARK] && !claimed.has(h)) { h.dataset.translateSrc = text; out.push(h); }
    }
    return out;
}
function ytTitleSetter(options) {
    // 请求期间已切到别的视频: 丢弃旧译文, 由下次扫描按新标题重新翻译
    if (ytTitleText(options.element) !== String(options.rawText || '').trim()) return;
    for (const n of options.element.querySelectorAll(':scope > .' + NODE_CLASS)) n.remove(); // 少数重试路径下同一标题可能收到两次结果
    baseTextSetter(options);
}

// 列表里的标题(YouTube 首页/搜索/观看页侧栏、创意工坊浏览页、Nexus 模组列表):
// 译文放在标题下方, 自动换行、最多 3 行(超出省略, 完整译文在悬停提示里), 不撑乱卡片布局; 不改原标题的行数限制
// 列表卡片常被站点复用(虚拟列表、换页), 记下原文, 文字变了就撤掉旧译文重新翻译
const listTitleText = e => (e.textContent || '').replace(/\s+/g, ' ').trim();
const listTrans = new WeakMap(); // 标题元素 → 它的译文节点(译文不在标题元素内部)
const listReinserts = new WeakMap(); // 译文被站点删掉后重新插入的次数(最多 3 次, 防止和站点来回拉扯)
function dropListTitle(el) {
    const n = listTrans.get(el);
    if (n) n.remove();
    listTrans.delete(el);
}
// 标题文字的实际颜色: 译文放在标题元素外面, 继承到的是外层容器的颜色,
// YouTube 深色模式只给标题文字本身设了浅色, 外层仍是深色, 译文会几乎看不见
function textColorOf(el) {
    try {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) if (n.textContent.trim() && n.parentElement) return getComputedStyle(n.parentElement).color;
        return getComputedStyle(el).color;
    } catch (e) { return ''; }
}
function listTitleSelector(sel, filter = null) {
    // cleanOnly: 选项关闭时只做复用检测与清理, 不跑过滤函数、不写属性、不返回元素
    const fn = (cleanOnly = false) => {
        const out = [];
        for (const el of document.querySelectorAll(sel)) {
            if (isOwnNode(el)) continue;
            const text = listTitleText(el);
            if ((el.dataset[MARK] || claimed.has(el)) && el.dataset.translateSrc !== text) { dropListTitle(el); release(el); }
            // 站点只重新渲染了外层, 译文节点被移除而标题没变: 撤销标记重新插入(命中缓存, 不会再发请求)
            const n = listTrans.get(el);
            if (n && !n.isConnected && el.dataset[MARK] && !cleanOnly) {
                const k = (listReinserts.get(el) || 0) + 1;
                if (k <= 3) { listReinserts.set(el, k); dropListTitle(el); release(el); }
            }
            if (cleanOnly) continue;
            if (!text || el.dataset[MARK] || claimed.has(el)) continue;
            if (filter && !filter(el)) continue;
            el.dataset.translateSrc = text;
            out.push(el);
        }
        return out;
    };
    fn.cleanup = true; // 选项关闭时扫描仍调用它来清理复用卡片上的旧译文
    return fn;
}
function listTitleSetter(place) {
    return ({ element, translatorName, text, rawText, rule, option, error }) => {
        if (listTitleText(element) !== String(rawText || '')) return; // 请求期间卡片已被复用成别的内容
        dropListTitle(element);
        const span = document.createElement('span');
        span.className = NODE_CLASS;
        span.dataset[MARK] = 'processed';
        // 之前是单行省略, 侧栏较窄时译文只剩半句; 改为换行, 最多 3 行
        span.style.cssText = 'display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;font-size:0.82em;font-weight:normal;font-style:normal;line-height:1.4;margin-top:0.1em;opacity:0.72;white-space:normal;overflow-wrap:anywhere;max-width:100%';
        const color = textColorOf(element);
        if (color) span.style.color = color;
        if (optionSetting('show_info', rule, option)) span.append(engineBadge(translatorName));
        if (error) {
            span.append('翻译出错（点击重试）');
            span.title = error;
            span.dataset.translateError = '1';
            span.style.cursor = 'pointer';
            span.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); listTrans.delete(element); retryElement(element, span); });
        } else {
            span.append(text || '翻译异常');
            span.title = text || '';
        }
        place(element, span);
        listTrans.set(element, span);
    };
}
// YouTube: 新版卡片(yt-lockup-view-model)取 h3; 搜索结果/旧版卡片取 #video-title, 译文放在所在 h3 之后;
// h3 外层是横向 flex(搜索结果的 #title-wrapper 里标题和菜单按钮并排)时放到外层之后, 否则译文会挤到标题右边
const YT_LIST_TITLES = 'yt-lockup-view-model h3,ytd-video-renderer #video-title,ytd-compact-video-renderer #video-title,ytd-rich-grid-media #video-title,ytd-grid-video-renderer #video-title';
function ytListPlace(el, span) {
    let host = el.tagName === 'H3' ? el : el.closest('h3') || el;
    const p = host.parentElement;
    if (p) {
        const cs = getComputedStyle(p);
        if (/flex/.test(cs.display) && !cs.flexDirection.startsWith('column')) host = p;
    }
    host.after(span);
}

// YouTube 双语字幕: 不改动 YouTube 的字幕框(它按行滚动显示, 一句话被拆成几段, 译文总是对不上)。
// 读取播放器刚请求过的整条字幕轨(带校验参数的原 URL), 按句子重新切分, 自己画一层双语字幕跟随播放进度并隐藏原字幕;
// 当前句优先翻译, 往后的句子在后台逐批预翻译。拿不到字幕轨时什么都不改, 原字幕照常显示
const SUB_SETTINGS = [
    { key: 'yt_sub_style', label: '字幕样式', def: 'custom', choices: [['custom', '醒目（译文黄字描边）'], ['native', '仿 YouTube（黑底白字）']] },
    { key: 'yt_sub_pos', label: '译文位置', def: 'above', choices: [['above', '原文上方'], ['below', '原文下方']] },
    { key: 'yt_sub_size', label: '译文字号', def: 'm', choices: [['s', '小'], ['m', '中'], ['l', '大']] },
];
const SUB_SCALE = { s: 0.85, m: 1, l: 1.2 }; // 相对原文字号
// 下拉选项的取值, 存储里是无效值时用默认值
const choiceOf = spec => { const v = GM_getValue(spec.key, spec.def); return spec.choices.some(([c]) => c === v) ? v : spec.def; };
const subSetting = key => choiceOf(SUB_SETTINGS.find(s => s.key === key));
const SUB_OUTLINE = '0 0 2px #000,0 0 3px #000,1px 1px 2px #000,-1px -1px 2px #000,1px -1px 2px #000,-1px 1px 2px #000';
const SUB_END = /[.!?。！？…♪"”')\]]$/;
const subClean = s => String(s || '').replace(/\s+/g, ' ').trim();

// 人工字幕: 每个事件是一条字幕; 没以句末标点结束、且紧接着下一条的合成一句(最多 3 条、160 字)
function cueUnits(events) {
    const cues = [];
    for (const e of events) {
        const text = subClean(e.segs.map(s => s.utf8 || '').join(''));
        const start = e.tStartMs || 0;
        if (text) cues.push({ start, end: start + (e.dDurationMs || 0), text });
    }
    cues.sort((a, b) => a.start - b.start);
    // 缺少时长的字幕: 显示到下一条开始, 最长 2 秒
    cues.forEach((c, i) => { if (c.end <= c.start) c.end = Math.min(cues[i + 1] ? cues[i + 1].start : Infinity, c.start + 2000); if (c.end <= c.start) c.end = c.start + 2000; });
    const units = [];
    let cur = null, n = 0;
    for (const c of cues) {
        if (cur && c.text === cur.text && c.start <= cur.end + 200) { cur.end = Math.max(cur.end, c.end); continue; } // 重复的同一条
        if (cur && !SUB_END.test(cur.text) && c.start - cur.end < 600 && n < 3 && cur.text.length + c.text.length < 160) {
            cur.text += ' ' + c.text;
            cur.end = Math.max(cur.end, c.end);
            n++;
        } else {
            cur = { start: c.start, end: c.end, text: c.text };
            n = 1;
            units.push(cur);
        }
    }
    return units;
}
// 自动生成字幕: 每个词带时间, 按停顿(>0.9s)、句末标点或长度(14 词 / 90 字)切句;
// 词与词之间: 字幕里自带空格就用它(英文除每个事件的第一个词外都带前导空格); 没有时, 中日韩文字之间不加, 其他补一个空格
function asrUnits(events) {
    const words = [];
    for (const e of events) {
        const base = e.tStartMs || 0;
        for (const s of e.segs) {
            const raw = String(s.utf8 || '').replace(/\s+/g, ' ');
            const text = raw.trim();
            const t = base + (s.tOffsetMs || 0);
            const prev = words[words.length - 1];
            if (text && !(prev && prev.t === t && prev.text === text)) words.push({ t, text, raw });
        }
    }
    words.sort((a, b) => a.t - b.t);
    const units = [];
    let cur = null;
    for (const w of words) {
        if (cur && (w.t - cur.last > 900 || cur.count >= 14 || cur.text.length >= 90 || (cur.count >= 3 && SUB_END.test(cur.text)))) cur = null;
        if (!cur) { cur = { start: w.t, text: w.text, count: 1, last: w.t }; units.push(cur); }
        else {
            const glue = /^\s/.test(w.raw) || (SUB_CJK.test(cur.text.slice(-1)) && SUB_CJK.test(w.text[0])) ? '' : ' ';
            cur.text = subClean(cur.text + glue + w.raw);
            cur.count++;
            cur.last = w.t;
        }
    }
    // 显示到下一句开始, 最后一个词之后最多再停 2 秒
    return units.map((u, i) => {
        const next = units[i + 1];
        const end = Math.min(next ? next.start : Infinity, u.last + 2000);
        return { start: u.start, end: Math.max(end, u.start + 800), text: u.text };
    });
}
// json3 字幕轨 → 句子 [{ start, end, text }](毫秒, 按开始时间排序)
function buildSubUnits(json) {
    const events = ((json && json.events) || []).filter(e => e && e.segs && e.segs.length);
    const wordTimed = events.some(e => e.segs.some(s => s.tOffsetMs != null));
    return wordTimed ? asrUnits(events) : cueUnits(events);
}
// 最后一个开始时间 <= t 的句子下标, 没有时返回 -1
function subIndexAt(units, t) {
    let lo = 0, hi = units.length - 1, ans = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (units[mid].start <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
}
async function subFetch(url) {
    try {
        const res = await fetch(url, { credentials: 'include' });
        if (res.ok) { const text = await res.text(); if (text.trim()) return text; }
    } catch (e) { /* 退回 GM_xmlhttpRequest */ }
    const res = await request({ method: 'GET', url });
    return res.responseText || '';
}
// 用于比对字幕轨是否就是当前选中的那条: 只保留字母和数字
const subNorm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// 含长音符「ー」、全角标点(Script_Extensions 包含它们)
const SUB_CJK = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\u3000-\u303f\uff00-\uffef]/u;
// 原字幕与候选句的重合率: 中日韩按相邻两字比对(词之间没有空格), 其他语言按词比对; 原字幕太短时返回 null
function subOverlap(native, candidates) {
    const a = subNorm(native), b = subNorm(candidates);
    if (SUB_CJK.test(a)) {
        const x = a.replace(/ /g, ''), y = b.replace(/ /g, '');
        const grams = [];
        for (let i = 0; i + 1 < x.length; i++) grams.push(x.slice(i, i + 2));
        if (grams.length < 2) return null;
        return grams.filter(g => y.includes(g)).length / grams.length;
    }
    const words = a.split(' ').filter(w => w.length > 1);
    if (words.length < 2) return null;
    const near = ' ' + b + ' ';
    return words.filter(w => near.includes(' ' + w + ' ')).length / words.length;
}
const SUB_AHEAD = 300000; // 只预翻译当前位置往后 5 分钟
// 控制栏显示时(暂停、鼠标移入)字幕上移, 不被进度条挡住
const SUB_CSS = `
.tm-trans-sub{position:absolute;left:4%;right:4%;bottom:5%;z-index:40;text-align:center;pointer-events:none;line-height:1.3;transition:bottom .2s ease}
.html5-video-player:not(.ytp-autohide) .tm-trans-sub{bottom:64px}
.html5-video-player.ytp-fullscreen:not(.ytp-autohide) .tm-trans-sub{bottom:92px}
.tm-trans-sub .tm-l{display:block;margin:0.12em 0;white-space:normal;overflow-wrap:anywhere}
.html5-video-player.tm-trans-subs-on .ytp-caption-window-container{display:none!important}
`;

const YtSubs = {
    urls: new Map(), // 视频 id → 播放器最近请求的字幕轨 URL(切换字幕语言时会更新)
    vid: '', url: '', units: null, gen: 0, loading: false, badSince: 0,
    layer: null, key: '', ns: null, timer: null, scanAt: 0, inited: false, style: null,
    init() {
        if (this.inited) return;
        this.inited = true;
        try {
            // 观察者不受资源计时缓冲区上限影响; buffered 拿到脚本启动前已发生的请求
            const po = new PerformanceObserver(list => { for (const e of list.getEntries()) this.capture(e.name); });
            po.observe({ type: 'resource', buffered: true });
        } catch (e) { /* 不支持时靠 scanEntries 查找 */ }
        this.tick();
    },
    capture(name) {
        if (!/\/api\/timedtext\?/.test(name || '')) return;
        try {
            const u = new URL(name, location.href);
            const v = u.searchParams.get('v');
            if (!v) return;
            this.urls.delete(v);
            this.urls.set(v, u.href);
            while (this.urls.size > 30) this.urls.delete(this.urls.keys().next().value);
        } catch (e) { /* 忽略 */ }
    },
    scanEntries() {
        if (Date.now() - this.scanAt < 1000) return;
        this.scanAt = Date.now();
        try { for (const e of performance.getEntriesByType('resource')) this.capture(e.name); } catch (e) { /* 忽略 */ }
    },
    enabled() {
        const rule = Scanner.rule;
        return !!(rule && rule.ytSubs && location.pathname === '/watch' && Translator.engine
            && GM_getValue(`enable_option:${rule.name}-CC字幕`, true));
    },
    tick() {
        clearTimeout(this.timer);
        let delay = 500;
        try { delay = this.update(); } catch (e) { console.warn('[翻译机] 双语字幕出错', e); }
        this.timer = setTimeout(() => this.tick(), delay);
    },
    // 需要显示双语字幕的条件: 观看页、已开 CC、不在广告中、功能和翻译都开着
    active(player) {
        return !!(player && player.querySelector('video') && player.querySelector('.ytp-subtitles-button[aria-pressed="true"]')
            && !player.classList.contains('ad-showing') && this.enabled());
    },
    update() {
        const player = document.getElementById('movie_player');
        const video = player && player.querySelector('video');
        if (!this.active(player)) {
            if (this.units && !this.units.length && !this.loading) { this.units = null; this.url = ''; } // 读取失败过: 重新打开字幕时再试一次
            this.hide(player);
            return 500;
        }
        const vid = new URLSearchParams(location.search).get('v') || '';
        if (vid !== this.vid) this.reset(vid);
        if (!this.urls.has(vid)) this.scanEntries();
        const url = this.urls.get(vid);
        if (url && url !== this.url && !this.loading) this.load(url);
        if (!this.units || !this.units.length) { this.hide(player); return 300; }
        this.render(player, video);
        return video.paused ? 250 : 100;
    },
    reset(vid) {
        this.vid = vid;
        this.url = '';
        this.units = null;
        this.loading = false;
        this.key = '';
        this.badSince = 0;
        this.gen++;
    },
    async load(url) {
        const gen = ++this.gen;
        this.url = url;
        this.units = null; // 加载期间显示原字幕, 不继续显示上一种语言
        this.loading = true;
        this.badSince = 0;
        try {
            const u = new URL(url);
            u.searchParams.set('fmt', 'json3');
            const text = await subFetch(u.href);
            if (gen !== this.gen) return;
            const units = buildSubUnits(JSON.parse(text));
            for (const x of units) x.skip = shouldSkip(x.text, Scanner.rule);
            const foreign = units.filter(x => !x.skip).length;
            if (!foreign || foreign < units.length * 0.4) {
                this.units = [];
                console.log('[翻译机] 双语字幕: 字幕已是中文或为空，保留原字幕');
                return;
            }
            this.units = units;
            this.key = '';
            console.log(`[翻译机] 双语字幕: 已读取整条字幕 ${units.length} 句，开始预翻译`);
            this.prefetch(gen);
        } catch (err) {
            if (gen !== this.gen) return;
            this.units = [];
            console.warn('[翻译机] 双语字幕: 读取字幕轨失败，保留原字幕', err);
        } finally {
            if (gen === this.gen) this.loading = false;
        }
    },
    wants(u) { return !u.skip && !u.state && !(u.failAt && Date.now() - u.failAt < 15000); },
    translateUnit(u, urgent = false) {
        if (u.state === 'pending') {
            // 已被预翻译按普通优先级排进队列: 再以 urgent 请求一次, 借请求去重把它提到队首
            if (urgent && Translator.engine) Translator.translateUnit(u.text, { urgent: true, noStore: true }).catch(() => {});
            return u.promise;
        }
        if (!this.wants(u)) return Promise.resolve();
        u.state = 'pending';
        // 译文保存在句子对象上, 不写持久缓存; 当前句插到翻译队列最前面
        u.promise = Translator.translate(u.text, { urgent, noStore: true }).then(r => { u.zh = r.text; u.state = 'done'; }, () => { u.state = null; u.failAt = Date.now(); });
        return u.promise;
    },
    // 从当前播放位置往后逐批预翻译(每批 5 句, 翻完一批再下一批, 不占满并发), 只翻往后 5 分钟;
    // 离当前越远间隔越长, 免费接口不容易被限流; 暂停或切到后台时停下; 拖动进度条后从新位置继续
    async prefetch(gen) {
        const units = this.units;
        while (gen === this.gen && units === this.units) {
            const player = document.getElementById('movie_player');
            const video = player && player.querySelector('video');
            if (!this.active(player) || video.paused || document.hidden || Translator.isDown()) { await sleep(2000); continue; }
            const now = video.currentTime * 1000;
            const batch = [];
            for (let i = Math.max(0, subIndexAt(units, now)); i < units.length && batch.length < 5 && units[i].start - now < SUB_AHEAD; i++) {
                if (this.wants(units[i])) batch.push(units[i]);
            }
            if (!batch.length) { await sleep(1000); continue; }
            const ahead = batch[0].start - now;
            await Promise.all(batch.map(u => this.translateUnit(u)));
            await sleep(ahead > 120000 ? 2000 : ahead > 30000 ? 600 : 100);
        }
    },
    // 自绘字幕与 YouTube 当前(已隐藏)字幕对不上超过 3 秒: 说明拿到的不是当前选中的字幕轨, 放弃接管, 恢复原字幕
    checkTrack(player, i) {
        const native = Array.from(player.querySelectorAll('.ytp-caption-segment')).map(s => s.textContent).join(' ');
        const hit = subOverlap(native, this.units.slice(Math.max(0, i - 3), i + 4).map(u => u.text).join(' '));
        if (hit === null || hit >= 0.5) { this.badSince = 0; return false; } // 原字幕太短(无字幕间隙)不判断, 也不累计
        if (!this.badSince) { this.badSince = Date.now(); return false; }
        if (Date.now() - this.badSince < 3000) return false;
        console.warn('[翻译机] 双语字幕: 读取到的字幕和当前显示的对不上，已恢复原字幕；切换字幕语言或重新打开 CC 后会重试');
        this.units = [];
        this.loading = false;
        this.gen++; // 停掉这条字幕轨的预翻译
        this.hide(player);
        return true;
    },
    render(player, video) {
        const units = this.units;
        const t = video.currentTime * 1000;
        const i = subIndexAt(units, t);
        if (this.checkTrack(player, i)) return;
        // 同时显示的字幕(两人同时说话、画面文字说明)最多 3 条, 按开始时间从上到下
        const active = [];
        for (let k = Math.max(0, i - 2); k <= i; k++) if (units[k].start <= t && t < units[k].end) active.push(units[k]);
        for (const u of active) this.translateUnit(u, true); // 当前句优先: 拖动进度条后不用等预翻译排到它
        const layer = this.ensureLayer(player);
        player.classList.add('tm-trans-subs-on');
        const h = player.clientHeight;
        // 原字幕虽被隐藏, YouTube 仍按用户的字幕设置给它写内联样式: 字号、字体、颜色从这里取
        const seg = player.querySelector('.ytp-caption-segment');
        if (seg && seg.style.fontSize) this.ns = { h, size: parseFloat(seg.style.fontSize), font: seg.style.fontFamily, color: seg.style.color, bg: seg.style.background };
        const ns = this.ns && this.ns.h === h ? this.ns : null;
        const base = (ns && ns.size) || Math.max(14, Math.min(42, h * 0.045));
        const key = active.length ? [active.map(u => u.start + (u.zh ? '+' : '')).join(','), Math.round(base), ...SUB_SETTINGS.map(choiceOf)].join('|') : '';
        if (key === this.key) return;
        this.key = key;
        layer.replaceChildren();
        if (!active.length) return;
        const font = (ns && ns.font) || '"YouTube Noto",Roboto,Arial,Helvetica,sans-serif';
        const native = subSetting('yt_sub_style') === 'native';
        const line = (text, size, tr) => {
            const div = document.createElement('div');
            div.className = 'tm-l';
            const span = document.createElement('span');
            span.textContent = text;
            span.style.fontSize = size.toFixed(1) + 'px';
            span.style.fontFamily = font;
            if (native) {
                span.style.color = (ns && ns.color) || '#fff';
                span.style.background = (ns && ns.bg) || 'rgba(8,8,8,0.75)';
                span.style.padding = '0 0.3em';
                span.style.boxDecorationBreak = 'clone';
                span.style.webkitBoxDecorationBreak = 'clone';
            } else {
                span.style.color = tr ? '#ffd400' : '#fff';
                if (tr) span.style.fontWeight = '600';
                span.style.textShadow = SUB_OUTLINE;
            }
            div.append(span);
            return div;
        };
        for (const u of active) {
            const lines = [line(u.text, base, false)];
            if (u.zh) {
                const tr = line(u.zh, base * SUB_SCALE[subSetting('yt_sub_size')], true);
                if (subSetting('yt_sub_pos') === 'below') lines.push(tr); else lines.unshift(tr);
            }
            layer.append(...lines);
        }
    },
    ensureLayer(player) {
        // 用 style 元素而不是 adoptedStyleSheets: 页面整体重设样式表数组时不会被一起移除; 被移除了就重新加
        if (!this.style) { this.style = document.createElement('style'); this.style.textContent = SUB_CSS; }
        if (!this.style.isConnected) (document.head || document.documentElement).append(this.style);
        if (!this.layer) {
            this.layer = document.createElement('div');
            this.layer.className = NODE_CLASS + ' tm-trans-sub';
            this.layer.dataset[MARK] = 'processed';
        }
        if (this.layer.parentElement !== player) player.append(this.layer);
        return this.layer;
    },
    hide(player) {
        if (player) player.classList.remove('tm-trans-subs-on');
        if (this.layer && this.layer.firstChild) this.layer.replaceChildren();
        this.key = '';
    },
    restyle() { this.key = ''; }, // 设置变更: 下一帧按新样式重画
};
// 创意工坊浏览页(新版, 类名混淆): 标题是放在单行省略容器里的物品链接, 译文放在该容器之后(容器固定一行高并裁剪);
// 旧版 .workshopItemTitle 由「创意工坊标题」处理
const workshopListFilter = el => /\/workshop/.test(location.pathname) && !el.querySelector('img,.workshopItemTitle')
    && !!el.parentElement && getComputedStyle(el.parentElement).textOverflow === 'ellipsis';

const rules = [
    {
        name: '推特通用',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*twitter\.com(\/|$)/,
        options: twitterOptions(),
    },
    {
        name: 'x通用',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*x\.com(\/|$)/,
        options: twitterOptions(),
    },
    {
        // 直播聊天: 独立页面或观看页里的聊天 iframe(/live_chat、/live_chat_replay)
        name: 'youtube 直播聊天',
        matcher: /^https:\/\/www\.youtube\.com\/live_chat/,
        options: [
            { name: '聊天内容', selector: baseSelector('yt-live-chat-text-message-renderer #message,yt-live-chat-paid-message-renderer #message'), textGetter: baseTextGetter, textSetter: baseTextSetter, compact: true },
        ],
    },
    {
        // 修复: 原版 PC 通用规则也匹配 /shorts, 导致本规则在 PC 端永不生效
        name: 'youtube 短视频',
        matcher: /^https:\/\/(www|m)\.youtube\.com\/shorts/,
        options: [
            { name: '评论区', selector: baseSelector('#comment-content #content-text,.comment-content .comment-text,#content>#content-text'), textGetter: baseTextGetter, textSetter: expandSetter },
        ],
    },
    {
        name: 'youtube 社区',
        matcher: /^https:\/\/(www|m)\.youtube\.com\/(.*?\/community|post)/,
        options: [
            { name: '评论区', selector: baseSelector('#post #content #content-text,#comment #content #content-text,#replies #content #content-text'), textGetter: baseTextGetter, textSetter: expandSetter },
        ],
    },
    {
        // 首页、频道、订阅、搜索与观看页都用这条规则(列表标题到处都有); 社区帖子见上一条
        name: 'youtube pc通用',
        ytSubs: true, // 双语字幕(YtSubs)只在这条规则下工作
        matcher: /^https:\/\/www\.youtube\.com\/(?!embed\/)/, // 其他网站嵌入的播放器不处理
        options: [
            { name: '视频标题', selector: ytTitleSelector, textGetter: ytTitleText, textSetter: ytTitleSetter, compact: true, small: true, noReplace: true, title: true },
            { name: '列表与侧栏标题', selector: listTitleSelector(YT_LIST_TITLES), textGetter: listTitleText, textSetter: listTitleSetter(ytListPlace), noReplace: true, noPending: true, title: true },
            { name: '评论区', selector: baseSelector('#content>#content-text'), textGetter: baseTextGetter, textSetter: expandSetter },
            { name: '视频简介', selector: baseSelector('#content>#description>.content,.ytd-text-inline-expander>.yt-core-attributed-string'), textGetter: baseTextGetter, textSetter: expandSetter },
            { name: 'CC字幕', desc: '双语字幕：整句翻译，后台预翻译', selector: () => [], textGetter: () => '', textSetter: () => {}, settings: SUB_SETTINGS }, // 由 YtSubs 单独处理
        ],
    },
    {
        name: 'youtube mobile通用',
        matcher: /^https:\/\/m\.youtube\.com\/watch/,
        options: [
            { name: '评论区', selector: baseSelector('.comment-text.user-text'), textGetter: baseTextGetter, textSetter: baseTextSetter },
            { name: '视频简介', selector: baseSelector('.slim-video-metadata-description'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'facebook通用',
        matcher: /^https:\/\/www\.facebook\.com\/.+/,
        options: [
            { name: '帖子内容', selector: baseSelector('div[data-ad-comet-preview=message],div[role=article] div[id]'), textGetter: baseTextGetter, textSetter: deferredSetter },
            { name: '评论区', selector: baseSelector('div[role=article] div>span[dir=auto][lang]'), textGetter: baseTextGetter, textSetter: deferredSetter },
        ],
    },
    {
        name: 'reddit旧版',
        matcher: /^https:\/\/old\.reddit\.com(\/|$)/,
        options: [
            { name: '帖子标题', selector: baseSelector('.thing.link p.title'), textGetter: firstLinkText('a.title'), textSetter: baseTextSetter, compact: true, noReplace: true, title: true },
            { name: '帖子内容', selector: baseSelector('.thing.link .usertext-body > div.md'), textGetter: baseTextGetter, textSetter: baseTextSetter },
            { name: '评论区', selector: baseSelector('.thing.comment .usertext-body > div.md'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'reddit通用',
        matcher: /^https:\/\/((www|sh)\.)?reddit\.com(\/|$)/, // old.reddit.com 见上一条规则
        options: [
            // 信息流里标题是链接: 不做替换, 否则点击只会切换原文而无法跳转(与旧版一致)
            { name: '帖子标题', selector: baseSelector('*[slot=title][id|=post-title]'), textGetter: baseTextGetter, textSetter: baseTextSetter, compact: true, noReplace: true, title: true },
            { name: '帖子内容', selector: baseSelector('div[slot=text-body]>div>div[id*=-post-rtjson-content]'), textGetter: baseTextGetter, textSetter: baseTextSetter },
            // 评论外层 #t1_xxx-comment-rtjson-content 包着内层 #t1_xxx-post-rtjson-content, 只取外层避免重复翻译
            { name: '评论区', selector: baseSelector('div[slot=comment][id$=-comment-rtjson-content]'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: '5ch评论',
        matcher: /^https?:\/\/([a-zA-Z0-9-]+\.)*5ch\.net\/.*/,
        options: [
            { name: '标题', selector: baseSelector('.post>.post-content,#threadtitle,.thread_title'), textGetter: baseTextGetter, textSetter: baseTextSetter },
            { name: '内容', selector: baseSelector('.threadview_response_body'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'discord聊天',
        matcher: /^https:\/\/discord\.com\/.+/,
        options: [
            { name: '聊天内容', selector: baseSelector('div[class*=messageContent]'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'telegram聊天新',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*telegram\.org\/(a|z)\//,
        options: [
            {
                name: '聊天内容',
                selector: baseSelector('p.text-content[dir=auto],div.text-content'),
                textGetter: e => Array.from(e.childNodes).filter(item => !item.className).map(item => (item.nodeName === 'BR' ? '\n' : item.textContent)).join(''),
                textSetter: baseTextSetter,
            },
        ],
    },
    {
        name: 'telegram聊天',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*telegram\.org\/.+/,
        options: [
            {
                name: '聊天内容',
                selector: baseSelector('div.message[dir=auto],div.im_message_text'),
                textGetter: e => Array.from(e.childNodes).filter(item => !item.className || item.className === 'translatable-message').map(item => item.nodeValue || item.innerText || '').join(' '),
                textSetter: baseTextSetter,
            },
        ],
    },
    {
        name: 'quora通用',
        matcher: /^https:\/\/www\.quora\.com/,
        options: [
            {
                name: '标题',
                title: true,
                selector: baseSelector('.puppeteer_test_question_title>span>span'),
                textGetter: baseTextGetter,
                textSetter: options => {
                    const host = options.element.parentNode && options.element.parentNode.parentNode;
                    unclamp(host);
                    baseTextSetter(options);
                },
            },
            { name: '帖子内容', selector: baseSelector('div.q-text>span>span.q-box:has(p.q-text),div.q-box>div.q-box>div.q-text>span.q-box:has(p.q-text)'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'tiktok评论',
        matcher: /^https:\/\/www\.tiktok\.com/,
        options: [
            { name: '评论区', selector: baseSelector('p[data-e2e|=comment-level]'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'instagram评论',
        matcher: /^https:\/\/www\.instagram\.com/,
        options: [
            { name: '评论区', selector: baseSelector('li>div>div>div>div>span[dir=auto]'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'threads',
        matcher: /^https:\/\/www\.threads\.(net|com)/,
        options: [
            { name: '帖子', selector: baseSelector('div[data-pressable-container=true][data-interactive-id]>div>div:last-child>div>div:has(span[dir=auto]):not(:has(div[role=button]))'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'github',
        // 新版 Issue(React)、PR、Discussion、README 与 .md 文档; 旧版 task-lists 表格结构已不再使用
        matcher: /^https:\/\/github\.com\//,
        options: [
            // Issue: bdi.markdown-title; Discussion: h1 .js-issue-title; PR(新版): h1 内类名带 markdownTitle__ 哈希后缀
            { name: '标题', selector: baseSelector('bdi.markdown-title[data-testid=issue-title],h1 .markdown-title,h1 [class*=markdownTitle]', outermost), textGetter: baseTextGetter, textSetter: baseTextSetter, compact: true, noReplace: true, title: true },
            { name: '正文与评论', selector: baseSelector(`.markdown-body:not(article) ${GH_BLOCKS}`, githubFilter), textGetter: baseTextGetter, textSetter: baseTextSetter },
            { name: 'README与文档', selector: baseSelector(`article.markdown-body ${GH_BLOCKS}`, githubFilter), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'bsky',
        matcher: /^https:\/\/bsky\.app/,
        options: [
            { name: '主页帖子', selector: baseSelector('div[dir=auto][data-testid=postText]'), textGetter: baseTextGetter, textSetter: baseTextSetter },
            { name: '内容帖子与回复', selector: baseSelector('div[data-testid^="postThreadItem-by"] div[dir=auto][data-word-wrap]'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'hacker news',
        matcher: /^https:\/\/news\.ycombinator\.com\//,
        options: [
            { name: '标题', selector: baseSelector('span.titleline'), textGetter: firstLinkText(':scope > a'), textSetter: baseTextSetter, compact: true, noReplace: true, title: true },
            { name: '正文', selector: baseSelector('.toptext'), textGetter: baseTextGetter, textSetter: baseTextSetter },
            { name: '评论', selector: baseSelector('.commtext'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'twitch聊天',
        matcher: /^https:\/\/(www\.|m\.)?twitch\.tv\//,
        options: [
            { name: '聊天内容', selector: baseSelector('[data-a-target="chat-line-message-body"]'), textGetter: baseTextGetter, textSetter: baseTextSetter, compact: true },
        ],
    },
    {
        name: 'steam商店评测',
        matcher: /^https:\/\/store\.steampowered\.com\/app\//,
        options: [
            { name: '简介', selector: baseSelector('.game_description_snippet'), textGetter: baseTextGetter, textSetter: baseTextSetter },
            // 新式 BBCode 描述按段落/列表项/小标题翻译; 老游戏的纯文本描述整块翻译; 另含抢先体验说明
            // 整块翻译(长文本自动分段请求), 不逐段插入
            // noPending: 描述被折叠到 850px, 末尾的「翻译中」动画看不到
            { name: '关于此游戏', selector: baseSelector('#game_area_description,#devnotes_expander', outermost), textGetter: steamAboutText, textSetter: steamAboutSetter, noReplace: true, noPending: true },
            // 活动卡片整体是链接: 只取标题与摘要(div), 日期(span)和 NEWS 标签不翻译
            { name: '近期活动与公告', selector: textBlockSelector('[data-featuretarget="events-row"] a.OtherEvents_EventCtn', { minLen: 6, tags: 'div', allowLinks: true, visibleOnly: true }), textGetter: baseTextGetter, textSetter: baseTextSetter, compact: true, noReplace: true },
            // 新版评测卡片整体是 [role=button]: 只取卡片内文字, 卡片外的「显示 N 篇符合筛选条件的评测」和筛选说明不取
            // 评测者的 PC 配置不翻译
            { name: '用户评测', selector: textBlockSelector('[data-featuretarget="appreviews"]', { minLen: 40, inside: '[role=button]', exclude: isSteamSpecs }, '.review_box .content'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'steam社区',
        matcher: /^https:\/\/steamcommunity\.com\//,
        options: [
            { name: '用户评测', selector: baseSelector('.apphub_CardTextContent,#ReviewText'), textGetter: steamCardText, textSetter: baseTextSetter },
            { name: '创意工坊标题', selector: baseSelector('.workshopItemTitle'), textGetter: baseTextGetter, textSetter: workshopTitleSetter, compact: true, small: true, noReplace: true, title: true },
            { name: '创意工坊列表标题', selector: listTitleSelector('a[href*="/sharedfiles/filedetails/?id="]', workshopListFilter), textGetter: listTitleText, textSetter: listTitleSetter((el, span) => el.parentElement.after(span)), noReplace: true, noPending: true, title: true },
            // 模组描述与指南简介都是 #highlightContent; 指南各小节是 .subSectionDesc
            { name: '创意工坊描述', selector: baseSelector('.workshopItemDescription,#highlightContent,.subSectionDesc', outermost), textGetter: baseTextGetter, textSetter: baseTextSetter },
            { name: '讨论标题', selector: baseSelector('.forum_op .topic'), textGetter: baseTextGetter, textSetter: baseTextSetter, compact: true, title: true },
            { name: '留言与讨论', selector: baseSelector('.commentthread_comment_text,.forum_op .content'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'nexusmods论坛',
        matcher: /^https:\/\/forums\.nexusmods\.com\//,
        options: [
            { name: '帖子标题', selector: baseSelector('h1.ipsType_pageTitle,h1.ipsTitle'), textGetter: baseTextGetter, textSetter: baseTextSetter, compact: true, title: true },
            { name: '帖子内容', selector: baseSelector('[data-role="commentContent"]', outermost), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
    {
        name: 'nexusmods',
        matcher: /^https:\/\/(www\.)?nexusmods\.com\//,
        options: [
            { name: '模组标题', selector: baseSelector('#pagetitle > h1'), textGetter: baseTextGetter, textSetter: baseTextSetter, compact: true, small: true, noReplace: true, title: true },
            // 模组列表(新版 data-e2eid, 旧版 .tile-name)
            { name: '模组列表标题', selector: listTitleSelector('[data-e2eid="mod-tile-title"],.mod-tile .tile-name a'), textGetter: listTitleText, textSetter: listTitleSetter((el, span) => el.after(span)), noReplace: true, noPending: true, title: true },
            { name: '模组简介', selector: baseSelector('.container.tab-description > p'), textGetter: baseTextGetter, textSetter: baseTextSetter },
            { name: '模组描述', selector: baseSelector('.mod_description_container'), textGetter: baseTextGetter, textSetter: baseTextSetter },
            { name: '评论', selector: baseSelector('.comment-content-text'), textGetter: baseTextGetter, textSetter: baseTextSetter },
        ],
    },
];

const GetActiveRule = () => rules.find(item => item.matcher.test(document.location.href) && GM_getValue('enable_rule:' + item.name, true)) || null;

/* ============================ 扫描器(MutationObserver 替代 20ms 轮询) ============================ */

// 与翻译无关的高频变更区域(YouTube 播放器控制栏的进度/时间、悬浮提示), 其中的变更不触发扫描
// 字幕容器每跳一个词都会变, 双语字幕由 YtSubs 定时处理, 不需要触发整页扫描
const NOISY_SELECTOR = '.ytp-chrome-bottom,.ytp-tooltip,.ytp-caption-window-container';

function isIgnorableMutation(m) {
    const target = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    if (target && (isOwnNode(target) || (target.closest && target.closest(NOISY_SELECTOR)))) return true;
    if (m.type === 'childList' && m.addedNodes.length && !m.removedNodes.length) {
        return Array.from(m.addedNodes).every(n => n.nodeType === 1 && n.classList.contains(NODE_CLASS));
    }
    return false;
}

// 延迟翻译: 元素滚动到可视区附近(上下 800px)才发请求, 省付费额度, 也少触发免费接口限流
const Lazy = {
    MARGIN: '800px 0px',
    io: null,
    jobs: new Map(),
    sweepTimer: null,
    observe(el, job) {
        if (typeof IntersectionObserver !== 'function') { job(); return; }
        if (!this.io) {
            this.io = new IntersectionObserver(entries => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    const run = this.jobs.get(entry.target);
                    this.forget(entry.target);
                    if (run) run();
                }
            }, { rootMargin: this.MARGIN });
        }
        this.jobs.set(el, job);
        this.io.observe(el);
        if (!this.sweepTimer) this.sweepTimer = setInterval(() => this.sweep(), 30000);
    },
    forget(el) {
        this.jobs.delete(el);
        if (this.io) this.io.unobserve(el);
    },
    // 被站点移出页面(虚拟列表回收等)的元素: 停止观察并撤销标记, 避免长时间挂着占内存
    sweep() {
        for (const el of [...this.jobs.keys()]) if (!el.isConnected) { this.forget(el); release(el); }
    },
    // 关闭延迟翻译时: 立即执行所有等待中的任务
    flush() {
        for (const [el, run] of [...this.jobs]) { this.forget(el); run(); }
    },
};

// 翻译中的小动画: 请求超过 300ms 才显示(命中缓存时不闪), 三个圆点依次起伏; 用 Web Animations, 不往页面注入样式
const Pending = {
    DELAY: 300,
    show(el) {
        const p = { node: null, timer: null, anims: [] };
        p.timer = setTimeout(() => {
            p.timer = null;
            if (!el.isConnected) return;
            const node = document.createElement('span');
            node.className = NODE_CLASS;
            node.dataset[MARK] = 'processed';
            node.title = '翻译中…';
            node.style.cssText = 'display:inline-flex;align-items:center;gap:0.22em;margin-left:0.45em;vertical-align:middle;opacity:0.55;user-select:none;pointer-events:none';
            const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
            for (let i = 0; i < 3; i++) {
                const dot = document.createElement('span');
                dot.style.cssText = 'display:inline-block;width:0.32em;height:0.32em;border-radius:50%;background:currentColor';
                node.append(dot);
                if (!still && typeof dot.animate === 'function') {
                    p.anims.push(dot.animate([
                        { opacity: 0.25, transform: 'translateY(0)' },
                        { opacity: 1, transform: 'translateY(-0.2em)' },
                        { opacity: 0.25, transform: 'translateY(0)' },
                    ], { duration: 900, delay: i * 150 - 450, iterations: Infinity, easing: 'ease-in-out' }));
                }
            }
            el.appendChild(node);
            p.node = node;
        }, this.DELAY);
        return p;
    },
    hide(p) {
        if (!p) return;
        clearTimeout(p.timer);
        for (const a of p.anims) { try { a.cancel(); } catch (e) { /* 忽略 */ } } // 无限循环的动画要显式取消
        if (p.node) p.node.remove();
    },
};

const Scanner = {
    THROTTLE: 150,
    rule: null,
    url: '',
    timer: null,
    observer: null,
    start() {
        if (this.observer) { this.refreshRule(); return; } // 已启动: 设置变更后再次调用只刷新规则
        this.url = location.href;
        this.rule = GetActiveRule();
        console.log(this.rule ? `[翻译机] 使用【${this.rule.name}】规则，引擎：${Translator.engineName}` : '[翻译机] 当前无匹配规则');
        this.observer = new MutationObserver(mutations => {
            if (!this.rule || !Translator.engine) return; // 无匹配规则或本站关闭翻译: 不做逐条过滤(重新开启时会补扫)
            if (mutations.some(m => !isIgnorableMutation(m))) this.schedule();
        });
        // 不监听 characterData: 文本节点原地改写(字幕、计时器)频率高, 而待翻译内容总是以新增节点出现
        this.observer.observe(document.documentElement, { childList: true, subtree: true });
        window.addEventListener('popstate', () => this.checkUrl());
        setInterval(() => this.checkUrl(), 500); // SPA 路由兜底检测, 开销很小
        this.schedule();
    },
    checkUrl() {
        if (location.href === this.url) return;
        this.url = location.href;
        this.refreshRule('检测到URL变更，');
    },
    refreshRule(reason = '') {
        const next = GetActiveRule();
        if (next !== this.rule) {
            console.log(next ? `[翻译机] ${reason}改为使用【${next.name}】规则` : `[翻译机] ${reason}当前无匹配规则`);
            this.rule = next;
            syncEngine(); // 不同网站可能单独指定了引擎
        }
        this.schedule();
    },
    schedule() {
        if (this.timer || !this.rule) return;
        this.timer = setTimeout(() => { this.timer = null; this.scan(); }, this.THROTTLE);
    },
    scan() {
        const rule = this.rule;
        if (!rule || !Translator.engine) return;
        for (const option of rule.options) {
            // 选项关闭或「翻译标题」关闭时跳过; 列表标题仍做一次复用检测, 撤掉被复用卡片上已不对应的旧译文
            const on = GM_getValue(`enable_option:${rule.name}-${option.name}`, true) && !(option.title && !siteSetting('translate_title', rule));
            if (!on) {
                if (option.selector.cleanup) { try { option.selector(true); } catch (e) { /* 忽略 */ } }
                continue;
            }
            let elements;
            try { elements = [...new Set(option.selector())]; } catch (err) { console.warn('[翻译机] 选择器出错', option.name, err); continue; }
            for (const el of elements) this.process(el, rule, option);
        }
    },
    process(el, rule, option) {
        if (Translator.isDown()) return; // 冷却中: 先不认领, 冷却结束后重扫时再处理, 不在页面上刷一片报错
        let rawText = '';
        try { rawText = String(option.textGetter(el) || ''); } catch (err) { return; }
        if (!rawText.trim()) return; // 内容尚未加载: 不标记, 等下次 DOM 变更再处理
        const text = (siteSetting('remove_url', rule) ? urlFilter(rawText) : rawText).trim();
        claimed.add(el);
        el.dataset[MARK] = 'processed';
        if (!text || shouldSkip(text, rule)) return; // 去掉链接后为空(纯链接帖)也标记, 避免反复读取
        const job = () => this.translateElement(el, rule, option, text, rawText);
        // 默认等元素滚动到可视区附近再请求翻译; 字幕等即时内容不等待
        if (option.eager || !siteSetting('lazy_translate', rule)) job();
        else Lazy.observe(el, job);
    },
    translateElement(el, rule, option, text, rawText) {
        if (!el.isConnected) { release(el); return; }
        // 等待期间翻译被关闭、规则或选项被关掉、进入冷却, 或元素被站点复用成别的内容: 撤销标记, 交给之后的扫描重新处理
        let current = rawText;
        try { current = String(option.textGetter(el) || ''); } catch (e) { /* 读取失败时沿用认领时的文本 */ }
        const enabled = GM_getValue(`enable_option:${rule.name}-${option.name}`, true) && !(option.title && !siteSetting('translate_title', rule));
        if (!Translator.engine || this.rule !== rule || !enabled || Translator.isDown() || current !== rawText) { release(el); return; }
        const params = { element: el, translatorName: Translator.engineName, rawText, rule, option };
        // 请求较慢时在原文后显示「翻译中」小动画; 字幕等即时内容不显示, 避免闪烁
        const pending = option.eager || option.noPending ? null : Pending.show(el);
        const settle = () => Pending.hide(pending);
        // 成功/失败分开处理: 插入译文时的异常不能被当成翻译失败(否则会重复插入一段报错)
        Translator.translate(text).then(result => {
            settle(); // 先移除动画, 替换模式下才不会把它当成原文保存
            if (!el.isConnected) return;
            if (!Translator.engine) { release(el); return; } // 请求途中翻译被关闭: 不再插入译文
            params.text = result.text;
            params.translatorName = result.engine; // 显示实际完成翻译的引擎
            try { option.textSetter(params); } catch (err) { console.warn('[翻译机] 插入译文失败', err); }
        }, err => {
            settle();
            if (!el.isConnected) return;
            // 冷却或关闭翻译导致的失败: 静默撤销标记, 冷却结束后自动重试; 每个元素最多静默 2 次, 之后才显示报错
            const tries = silentRetries.get(el) || 0;
            if (!Translator.engine || (err && err.cooldown && tries < 2)) {
                if (err && err.cooldown) silentRetries.set(el, tries + 1);
                release(el);
                return;
            }
            console.warn('[翻译机] 翻译失败', err);
            params.error = (err && err.message) || '未知错误';
            params.translatorName = (err && err.engine) || '翻译机'; // 冷却等非单一引擎的错误显示通用名称
            try { option.textSetter(params); } catch (e) { console.warn('[翻译机] 插入错误提示失败', e); }
        });
    },
};

/* ============================ 油猴菜单 ============================ */

function maskKey(v) {
    v = String(v || '');
    if (!v) return '（未设置）';
    return v.length <= 8 ? '****' : v.slice(0, 4) + '****' + v.slice(-4);
}

function promptApiKeys() {
    for (const [name, label] of API_KEY_FIELDS) {
        const current = GM_getValue('apikey:' + name, '');
        const input = prompt(`${label}\n当前：${maskKey(current)}\n留空保持不变，输入 - 清除`, '');
        if (input === null) return; // 取消: 中止后续项
        const v = input.trim();
        if (v === '-') GM_deleteValue('apikey:' + name);
        else if (v) GM_setValue('apikey:' + name, v);
    }
    Translator.resetFailures(); // 新 Key 立即可用: 清掉之前因 Key 无效记下的失败
    Scanner.schedule();
    alert('API Key 已保存，立即生效');
}

function registerMenus() {
    GM_registerMenuCommand('重置悬浮球位置', () => {
        GM_setValue('position_top', '9px');
        GM_setValue('position_right', '9px');
        GM_setValue('position_dock', '');
        Settings.scheduleApply();
    });
    GM_registerMenuCommand('隐藏/显示悬浮球', () => {
        GM_setValue('show_translate_ball', !GM_getValue('show_translate_ball', true));
        Settings.scheduleApply();
    });
    GM_registerMenuCommand('设置 API Key（DeepL / Azure / Google Cloud）', promptApiKeys);
    GM_registerMenuCommand('清空翻译缓存', () => { Cache.clear(); alert('翻译缓存已清空'); });
}

/* ============================ 控制面板(仅顶层页面, closed Shadow DOM, 不使用 innerHTML) ============================ */

function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (k === 'style') el.style.cssText = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k in el) el[k] = v;
        else el.setAttribute(k, v);
    }
    for (const c of children.flat()) if (c != null) el.append(c);
    return el;
}

// 面板样式: 放在 closed Shadow DOM 里, 不受页面样式影响; 跟随系统深色模式
const PANEL_CSS = `
.mask{display:none;position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.35);justify-content:center;align-items:center;visibility:visible;
 font:14px/1.5 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;text-align:left;letter-spacing:normal;text-transform:none;
 white-space:normal;word-spacing:normal;text-shadow:none;direction:ltr;font-style:normal;text-indent:0}
.card{--bg:#fff;--fg:#1f2328;--muted:#656d76;--line:#e5e7eb;--soft:#f4f5f7;--accent:#2563eb;--warn:#c2410c;--bad:#dc2626;--ok:#16a34a;color-scheme:light;
 width:min(400px,94vw);max-height:86vh;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.28);overflow:hidden}
@media (prefers-color-scheme:dark){.card{--bg:#1f2329;--fg:#e6e6e6;--muted:#9aa4af;--line:#353b43;--soft:#2a2f36;--accent:#5b9bff;--warn:#fb923c;color-scheme:dark}}
.head{display:flex;align-items:center;gap:8px;padding:14px 16px 10px}
.title{font-size:16px;font-weight:600}
.ver{font-size:12px;color:var(--muted)}
.toast{margin-left:auto;font-size:12px;color:var(--ok);opacity:0;transition:opacity .2s}
.toast.on{opacity:1}
.x{border:0;background:transparent;color:var(--muted);font-size:20px;line-height:1;cursor:pointer;padding:0 2px}
.x:hover{color:var(--fg)}
.status{display:flex;align-items:center;gap:8px;margin:0 16px 10px;padding:7px 10px;border-radius:8px;background:var(--soft);font-size:12px;color:var(--muted)}
.dot{width:8px;height:8px;border-radius:50%;background:var(--ok);flex:none}
.status[data-state=down]{color:var(--bad)}.status[data-state=down] .dot{background:var(--bad)}
.status[data-state=auto] .dot{background:var(--warn)}
.status[data-state=off] .dot{background:var(--muted)}
.tabs{display:flex;margin:0 16px;border-bottom:1px solid var(--line)}
.tab{flex:1;border:0;border-bottom:2px solid transparent;margin-bottom:-1px;background:transparent;color:var(--muted);padding:8px 0;cursor:pointer;font:inherit}
.tab:hover{color:var(--fg)}
.tab.on{color:var(--accent);border-bottom-color:var(--accent);font-weight:600}
.body{overflow:auto;padding:12px 16px 4px;flex:1}
.page{display:none}.page.on{display:block}
.sec{margin:0 0 14px}
.sec-t{font-size:12px;font-weight:600;color:var(--muted);margin:0 0 4px}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid var(--line)}
.row:last-child{border-bottom:0}
.lbl{flex:1;min-width:0}
.sub{font-size:12px;color:var(--muted)}
select{font:inherit;font-size:13px;color:var(--fg);background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:4px 8px;max-width:200px;cursor:pointer}
.sw{appearance:none;-webkit-appearance:none;width:34px;height:20px;border-radius:10px;background:var(--line);position:relative;cursor:pointer;flex:none;margin:0;transition:background .15s}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3);transition:left .15s}
.sw:checked{background:var(--accent)}.sw:checked::after{left:16px}
.seg{display:inline-flex;flex:none;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.seg button{border:0;background:transparent;color:var(--muted);font:inherit;font-size:12px;padding:3px 9px;cursor:pointer;white-space:nowrap}
.seg button+button{border-left:1px solid var(--line)}
.seg button.on{background:var(--accent);color:#fff}
.opt{border:1px solid var(--line);border-radius:10px;padding:0 10px;margin:0 0 8px}
.opt summary{cursor:pointer;font-size:12px;color:var(--muted);padding:0 0 6px}
.opt details .row{padding:5px 0}
.hint{font-size:12px;color:var(--warn);padding:2px 0 6px}
.empty{color:var(--muted);font-size:13px;padding:18px 0;text-align:center}
.foot{display:flex;gap:8px;padding:10px 16px 14px;border-top:1px solid var(--line)}
.btn{flex:1;font:inherit;font-size:13px;padding:6px 0;border-radius:8px;border:1px solid var(--line);background:var(--soft);color:var(--fg);cursor:pointer}
.btn:hover{border-color:var(--accent);color:var(--accent)}
.ball{z-index:9999;position:fixed;width:32px;height:32px;box-sizing:border-box;border-radius:50%;display:flex;align-items:center;justify-content:center;
 background:linear-gradient(135deg,#5b9bff,#2563eb);color:#fff;box-shadow:0 2px 8px rgba(37,99,235,.35),inset 0 0 0 1px rgba(255,255,255,.35);
 opacity:.6;transition:opacity .2s,transform .2s;cursor:pointer;user-select:none;touch-action:none;visibility:visible;
 font:600 14px/1 system-ui,sans-serif;white-space:nowrap;letter-spacing:normal;text-shadow:none;text-transform:none;direction:ltr;font-style:normal;text-indent:0}
.ball svg{width:18px;height:18px;display:block;pointer-events:none}
.ball::after{content:"";position:absolute;inset:-4px;border-radius:50%;border:2px solid transparent;pointer-events:none}
.ball:hover{opacity:1;transform:scale(1.08)}
.ball[data-state=auto],.ball[data-state=down]{opacity:1}
.ball[data-state=off]{background:linear-gradient(135deg,#a1a1aa,#71717a);box-shadow:0 2px 6px rgba(0,0,0,.2)}
.ball[data-state=auto]::after{border-color:#f59e0b}
.ball[data-state=down]::after{border-color:#ef4444}
.ball[data-dock]{opacity:.28;filter:saturate(.35);box-shadow:none}
.ball[data-dock][data-state=auto],.ball[data-dock][data-state=down]{opacity:.75;filter:none}
.ball[data-dock=right]{transform:translateX(68%) scale(.85)}
.ball[data-dock=left]{transform:translateX(-68%) scale(.85)}
@media (pointer:coarse){.ball[data-dock=right]{transform:translateX(45%) scale(.85)}.ball[data-dock=left]{transform:translateX(-45%) scale(.85)}}
.ball[data-dock]:hover,.ball.dragging{transform:none;opacity:1;filter:none}
@media (prefers-color-scheme:dark){.ball{box-shadow:0 2px 10px rgba(0,0,0,.5),inset 0 0 0 1px rgba(255,255,255,.15)}}
@media (prefers-reduced-motion:reduce){.ball{transition:none}.ball:hover{transform:none}}
`;

// 优先用可构造样式表(不受页面 CSP 的 style-src 限制), 不支持时退回 style 元素
function adoptCss(root, css) {
    try {
        if ('adoptedStyleSheets' in root && typeof CSSStyleSheet === 'function' && CSSStyleSheet.prototype.replaceSync) {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(css);
            // Firefox 沙箱里直接赋数组可能抛错, 先尝试 push
            try { root.adoptedStyleSheets.push(sheet); } catch (e) { root.adoptedStyleSheets = [sheet]; }
            return;
        }
    } catch (e) { /* 退回 style 元素 */ }
    const style = document.createElement('style');
    style.textContent = css;
    root.append(style);
}

function initPanel() {
    const host = h('div', { style: 'position:absolute;visibility:hidden;' });
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'closed' });
    adoptCss(shadow, PANEL_CSS);

    const version = (typeof GM_info !== 'undefined' && GM_info && GM_info.script && GM_info.script.version) || '';
    const toast = h('span', { className: 'toast' });
    let flash = null;
    const say = text => {
        toast.textContent = text;
        toast.classList.add('on');
        clearTimeout(flash);
        flash = setTimeout(() => toast.classList.remove('on'), 1500);
    };
    // 设置立即生效(已翻译的内容保持不变, 新内容按新设置处理)
    let painters = []; // 三态按钮的「默认·开/关」依赖上一级设置: 设置应用完成后(Settings.apply 末尾)统一重绘
    const applied = () => { Settings.scheduleApply(); say('已应用'); };

    const has = v => v !== null && v !== undefined;
    const sw = (checked, onchange) => h('input', { type: 'checkbox', className: 'sw', checked: !!checked, onchange: e => onchange(e.target.checked) });
    const row = (label, control, sub) => h('div', { className: 'row' },
        h('div', { className: 'lbl' }, label, sub ? h('div', { className: 'sub', textContent: sub }) : null), control);
    const sec = (title, ...children) => h('div', { className: 'sec' }, title ? h('div', { className: 'sec-t', textContent: title }) : null, ...children);
    // 三态: 默认(沿用上一级, 显示其当前值) / 开 / 关
    const tri = (gmKey, inherited, inheritName) => {
        const states = ['', 'true', 'false'];
        const buttons = states.map(s => h('button', {
            type: 'button',
            textContent: s === 'true' ? '开' : s === 'false' ? '关' : '',
            onclick: () => {
                if (s === '') GM_deleteValue(gmKey); else GM_setValue(gmKey, s === 'true');
                paint();
                applied();
            },
        }));
        const paint = () => {
            const v = GM_getValue(gmKey, null);
            const cur = has(v) ? String(normBool(v) === true) : '';
            buttons[0].textContent = `${inheritName}·${inherited() ? '开' : '关'}`;
            buttons[0].title = `沿用${inheritName}设置`;
            buttons.forEach((b, i) => b.classList.toggle('on', states[i] === cur));
        };
        painters.push(paint);
        paint();
        return h('div', { className: 'seg' }, buttons);
    };
    const engineSelect = (value, onchange, inheritText) => {
        const opts = inheritText ? [h('option', { value: '', textContent: inheritText })] : [];
        for (const n of [...Object.keys(ENGINES), OFF_ENGINE]) opts.push(h('option', { value: n, textContent: n }));
        const s = h('select', { onchange: () => onchange(s.value) }, opts);
        s.value = value;
        if (s.value !== value) s.value = inheritText ? '' : DEFAULT_ENGINE;
        return s;
    };
    const keyHint = name => (/需Key/.test(name) ? '该引擎需要 API Key，请点击下方「API Key」填写' : '');
    // 多选一的设置(如双语字幕样式)
    const choiceSelect = spec => {
        const s = h('select', { onchange: () => { GM_setValue(spec.key, s.value); applied(); } },
            spec.choices.map(([v, label]) => h('option', { value: v, textContent: label })));
        s.value = choiceOf(spec);
        return s;
    };

    const pages = { site: h('div', { className: 'page' }), global: h('div', { className: 'page' }), rules: h('div', { className: 'page' }) };

    // 当前网站: 本站引擎、本站设置(默认沿用全局), 以及每个翻译位置的开关和显示方式
    const renderSite = () => {
        const page = pages.site;
        page.replaceChildren();
        const rule = Scanner.rule || GetActiveRule();
        if (!rule) { page.append(h('div', { className: 'empty', textContent: '当前页面没有匹配的网站规则' })); return; }
        const engineKey = siteKey('translate_choice', rule);
        const hint = h('div', { className: 'hint' });
        const updateHint = () => { hint.textContent = keyHint(resolveEngineName(rule)); hint.style.display = hint.textContent ? '' : 'none'; };
        const globalEngine = GM_getValue('translate_choice', DEFAULT_ENGINE);
        const sel = engineSelect(GM_getValue(engineKey, ''), v => {
            if (v) GM_setValue(engineKey, v); else GM_deleteValue(engineKey);
            updateHint();
            applied();
        }, `跟随全局（${globalEngine}）`);
        updateHint();
        page.append(sec(`本站设置 · ${siteOf(rule)}`,
            row('翻译引擎', sel), hint,
            ...Object.entries(BASE_OPTIONS).filter(([, d]) => d.site)
                .map(([key, def]) => row(def.declare, tri(siteKey(key, rule), () => CFG[key], '全局')))));
        // 列出本站所有规则的翻译位置(当前页面的规则排在最前), 例如 YouTube 视频页里也能设置直播聊天
        const adv = Object.entries(BASE_OPTIONS).filter(([, d]) => d.option_enable);
        const group = rules.filter(r => siteOf(r) === siteOf(rule)).sort((a, b) => (b === rule) - (a === rule));
        for (const r of group) {
            const title = group.length > 1 ? `翻译位置 · ${r.name}${r === rule ? '（当前页面）' : ''}` : '翻译位置';
            page.append(sec(title, ...r.options.map(option => {
                const enableKey = `enable_option:${r.name}-${option.name}`;
                // 自带专用设置的位置(双语字幕)显示这些设置; 「显示翻译源/替换式翻译」对它不适用
                const extra = option.settings
                    ? option.settings.map(spec => row(spec.label, choiceSelect(spec)))
                    : adv.map(([key, def]) => row(def.declare, tri(`option_setting:${key}:${r.name}-${option.name}`, () => siteSetting(key, r), '本站')));
                return h('div', { className: 'opt' },
                    row(option.name, sw(GM_getValue(enableKey, true), v => { GM_setValue(enableKey, v); applied(); }), option.desc),
                    h('details', {}, h('summary', { textContent: option.settings ? '字幕设置' : '显示方式' }), extra));
            })));
        }
    };

    // 全局设置: 默认引擎和所有通用开关
    const renderGlobal = () => {
        const page = pages.global;
        page.replaceChildren();
        const hint = h('div', { className: 'hint' });
        const updateHint = () => { hint.textContent = keyHint(GM_getValue('translate_choice', DEFAULT_ENGINE)); hint.style.display = hint.textContent ? '' : 'none'; };
        const sel = engineSelect(GM_getValue('translate_choice', DEFAULT_ENGINE), v => { GM_setValue('translate_choice', v); updateHint(); applied(); });
        updateHint();
        page.append(
            sec('翻译引擎', row('默认引擎', sel, '各网站可在「当前网站」里单独指定'), hint),
            sec('通用', ...Object.entries(BASE_OPTIONS).map(([key, def]) => row(def.declare, sw(CFG[key], v => { GM_setValue(key, v); applied(); })))));
    };

    // 网站规则: 整站开关
    const renderRules = () => {
        const page = pages.rules;
        page.replaceChildren();
        const active = Scanner.rule || GetActiveRule();
        page.append(sec('启用的网站规则', ...rules.map(r => row(r.name,
            sw(GM_getValue('enable_rule:' + r.name, true), v => { GM_setValue('enable_rule:' + r.name, v); applied(); }),
            r === active ? '当前页面' : ''))));
    };

    const renderers = { site: renderSite, global: renderGlobal, rules: renderRules };
    const tabDefs = [['site', '当前网站'], ['global', '全局设置'], ['rules', '网站规则']];
    let currentTab = null;
    const show = id => {
        currentTab = id;
        painters = [];
        renderers[id](); // 每次切换都按最新设置重绘(其他标签页可能改过)
        tabDefs.forEach(([k], i) => { tabs[i].classList.toggle('on', k === id); pages[k].classList.toggle('on', k === id); });
    };
    const tabs = tabDefs.map(([id, text]) => h('button', { type: 'button', className: 'tab', textContent: text, onclick: () => show(id) }));

    const statusText = h('span');
    const status = h('div', { className: 'status' }, h('span', { className: 'dot' }), statusText);

    const foot = h('div', { className: 'foot' },
        h('button', { type: 'button', className: 'btn', textContent: 'API Key', title: '设置 DeepL / Azure / Google Cloud 的 API Key', onclick: promptApiKeys }),
        h('button', {
            type: 'button', className: 'btn', textContent: '重试失败项', title: '解除暂停，从选择的引擎重新开始，并重新翻译页面上报错的内容',
            onclick: () => {
                Translator.resetFailures();
                bulkRetry = true;
                try { document.querySelectorAll('[data-translate-error]').forEach(s => s.click()); } finally { bulkRetry = false; }
                Scanner.schedule();
                say('已重试');
            },
        }),
        h('button', { type: 'button', className: 'btn', textContent: '清空缓存', onclick: () => { Cache.clear(); say('缓存已清空'); } }));

    const close = () => { mask.style.display = 'none'; };
    const card = h('div', { className: 'card' },
        h('div', { className: 'head' },
            h('span', { className: 'title', textContent: '翻译机' }),
            version ? h('span', { className: 'ver', textContent: 'v' + version }) : null,
            toast,
            h('button', { type: 'button', className: 'x', textContent: '×', title: '关闭', onclick: close })),
        status,
        h('div', { className: 'tabs' }, tabs),
        h('div', { className: 'body' }, pages.site, pages.global, pages.rules),
        foot);
    const mask = h('div', { className: 'mask', onclick: e => { if (e.target === mask) close(); } }, card);
    const open = () => {
        show(currentTab || ((Scanner.rule || GetActiveRule()) ? 'site' : 'global'));
        Panel.sync();
        mask.style.display = 'flex';
    };
    // 面板打开时 Esc 只关闭面板, 不传给页面(避免 YouTube 退出全屏等)
    window.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || mask.style.display !== 'flex') return;
        e.stopImmediatePropagation();
        e.preventDefault();
        close();
    }, true);

    // 悬浮球图标(Material「translate」图标), 用 createElementNS 构建, 不使用 innerHTML
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(SVG_NS, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const iconPath = document.createElementNS(SVG_NS, 'path');
    iconPath.setAttribute('fill', 'currentColor');
    iconPath.setAttribute('d', 'M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0 0 14.07 6H17V4h-7V2H8v2H1v1.99h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z');
    icon.append(iconPath);
    const ball = h('div', {
        className: 'ball',
        title: '翻译机控制面板（可拖动，拖到左右边缘会自动吸附）',
    }, icon);
    placeBall(ball);
    // Pointer Events 统一处理鼠标与触摸拖动; 松手时离左右边缘不到 DOCK_GAP 就吸附并半隐藏
    const DOCK_GAP = 40;
    let drag = null;
    ball.addEventListener('pointerdown', e => {
        e.stopPropagation();
        // 按未位移的位置计算起点: 吸附时的 translateX(±50%) 和悬停放大都不计入(触屏没有悬停, 位移仍在)
        const vw = viewport().w, size = ball.offsetWidth || 32;
        const right = ball.dataset.dock === 'left' ? size : ball.dataset.dock === 'right' ? vw : vw - (parseFloat(ball.style.right) || 0);
        drag = { x: e.clientX, y: e.clientY, dx: right - e.clientX, dy: e.clientY - (parseFloat(ball.style.top) || 0), moved: false };
        ball.setPointerCapture(e.pointerId);
    });
    ball.addEventListener('pointermove', e => {
        if (!drag) return;
        if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
        if (!drag.moved) {
            drag.moved = true;
            delete ball.dataset.dock; // 拖动时先从边缘滑出
            ball.classList.add('dragging');
            ball.style.left = 'auto';
        }
        const size = ball.offsetWidth || 32, { w: vw, h: vh } = viewport();
        ball.style.right = Math.min(Math.max(vw - e.clientX - drag.dx, 0), Math.max(vw - size, 0)) + 'px';
        ball.style.top = Math.min(Math.max(e.clientY - drag.dy, 0), Math.max(vh - size, 0)) + 'px';
    });
    ball.addEventListener('pointerup', e => {
        if (!drag) return;
        e.stopPropagation();
        const moved = drag.moved;
        drag = null;
        ball.classList.remove('dragging');
        if (moved) {
            const r = ball.getBoundingClientRect();
            const dock = r.left < DOCK_GAP ? 'left' : viewport().w - r.right < DOCK_GAP ? 'right' : '';
            GM_setValue('position_dock', dock);
            GM_setValue('position_right', ball.style.right);
            GM_setValue('position_top', ball.style.top);
            placeBall(ball);
        } else {
            open();
        }
    });
    ball.addEventListener('pointercancel', () => { drag = null; ball.classList.remove('dragging'); placeBall(ball); });

    shadow.append(mask, ball);
    Object.assign(Panel, { ball, mask, status, statusText, repaint: () => painters.forEach(p => p()) });
    document.addEventListener('fullscreenchange', () => Panel.sync());
    let resizeTimer = null; // 窗口缩小后把悬浮球拉回可视范围
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => placeBall(ball), 200); });
    Panel.sync();
}

// 视口尺寸(不含滚动条, fixed 定位从滚动条内侧算起); 没有 DOCTYPE 的怪异模式页面(如 Hacker News)要从 body 取
function viewport() {
    const el = document.compatMode === 'CSS1Compat' || !document.body ? document.documentElement : document.body;
    return { w: el.clientWidth || window.innerWidth, h: el.clientHeight || window.innerHeight };
}

// 悬浮球位置: 吸附在左/右边缘时半隐藏(鼠标移上去滑出), 否则按保存的 right/top 放置
function placeBall(ball) {
    const dock = GM_getValue('position_dock', '');
    const size = ball.offsetWidth || 32;
    const { w: vw, h: vh } = viewport();
    const top = parseFloat(GM_getValue('position_top', '9px')) || 0;
    ball.style.top = Math.min(Math.max(top, 0), Math.max(vh - size, 0)) + 'px';
    // 窗口变窄或换到小屏设备时, 保存的位置也限制在可视范围内
    const right = Math.min(Math.max(parseFloat(GM_getValue('position_right', '9px')) || 0, 0), Math.max(vw - size, 0));
    if (dock === 'left' || dock === 'right') ball.dataset.dock = dock; else delete ball.dataset.dock;
    ball.style.left = dock === 'left' ? '0px' : 'auto';
    ball.style.right = dock === 'left' ? 'auto' : dock === 'right' ? '0px' : right + 'px';
}

// 悬浮球与面板状态: 位置/显示、当前引擎、冷却提示(红框=暂停中, 橙框=已自动切换到备用引擎)
const Panel = {
    ball: null,
    mask: null,
    status: null,
    statusText: null,
    // withPosition: 只在设置变更时同步位置, 避免拖动途中被状态刷新拉回原位
    sync(withPosition = false) {
        if (!IS_TOP || !this.ball) return;
        const show = GM_getValue('show_translate_ball', true);
        this.ball.style.display = !show || (CFG.fullscrenn_hidden && document.fullscreenElement) ? 'none' : 'flex';
        if (!show) this.mask.style.display = 'none';
        if (withPosition) {
            placeBall(this.ball);
        }
        const T = Translator;
        const down = T.isDown();
        const auto = !!(T.preferred && T.engineName && T.engineName !== T.preferred);
        const rule = Scanner.rule || GetActiveRule();
        const savedSite = rule ? GM_getValue(siteKey('translate_choice', rule), '') : '';
        // 网站引擎存的是已移除的引擎名时实际会回退到全局引擎, 状态里不能再显示「本站单独设置」
        const siteEngine = savedSite && (savedSite === OFF_ENGINE || ENGINES[savedSite]) ? savedSite : '';
        const msg = !T.preferred ? (siteEngine === OFF_ENGINE ? '本站已关闭翻译' : '翻译已关闭')
            : down ? (T.downErr && T.downErr.message) || '翻译暂停中'
            : auto ? `当前引擎：${T.engineName}（「${T.preferred}」不可用，已自动切换）`
            : `当前引擎：${T.engineName}${siteEngine ? '（本站单独设置）' : ''}`;
        this.ball.dataset.state = !T.preferred ? 'off' : down ? 'down' : auto ? 'auto' : 'ok'; // 外圈颜色: 橙=已自动切换, 红=暂停
        this.ball.title = '翻译机控制面板（可拖动，拖到左右边缘会自动吸附）\n' + msg;
        if (this.status) {
            this.status.dataset.state = !T.preferred ? 'off' : down ? 'down' : auto ? 'auto' : 'ok';
            this.statusText.textContent = msg;
        }
    },
};

// 设置即时生效: 面板/菜单/其他标签页修改设置后, 不用刷新页面
const Settings = {
    timer: null,
    init() {
        if (typeof GM_addValueChangeListener !== 'function') return; // 不支持监听时, 面板和菜单仍会直接调用 scheduleApply
        // 网站级键全部监听: 其他标签页改了网站设置时, 本页面板的三态按钮也能同步刷新
        const siteKeys = ['translate_choice', ...Object.keys(BASE_OPTIONS).filter(k => BASE_OPTIONS[k].site)];
        const keys = [...Object.keys(BASE_OPTIONS), 'translate_choice', 'show_translate_ball', 'position_top', 'position_right', 'position_dock', ...rules.map(r => 'enable_rule:' + r.name),
            ...SUB_SETTINGS.map(s => s.key),
            ...[...new Set(rules.map(siteOf))].flatMap(s => siteKeys.map(k => `site_setting:${k}:${s}`))];
        for (const key of keys) GM_addValueChangeListener(key, () => this.scheduleApply());
    },
    scheduleApply() {
        if (this.timer) return;
        this.timer = setTimeout(() => { this.timer = null; this.apply(); }, 50);
    },
    apply() {
        for (const [key, def] of Object.entries(BASE_OPTIONS)) CFG[key] = normBool(GM_getValue(key, def.default_value));
        syncEngine();
        YtSubs.restyle(); // 字幕样式可能变了: 下一帧按新设置重画
        if (!siteSetting('lazy_translate', GetActiveRule())) Lazy.flush();
        Scanner.start(); // 未启动则启动, 已启动则按新的规则开关重新匹配并重扫
        if (IS_TOP) {
            if (!Panel.ball && GM_getValue('show_translate_ball', true)) initPanel();
            else Panel.sync(true);
        }
        if (Panel.repaint) Panel.repaint(); // 面板里「默认·开/关」按新设置重绘
    },
};

// 按当前网站解析引擎(网站单独设置 > 全局), 有变化时切换
function syncEngine() {
    const name = resolveEngineName(GetActiveRule());
    const next = name === OFF_ENGINE ? null : name;
    if (next === Translator.preferred) return;
    console.log(next ? `[翻译机] 引擎改为「${next}」` : '[翻译机] 翻译已关闭');
    Translator.use(next);
    Translator.resetFailures();
}

/* ============================ 启动 ============================ */

async function bootstrap() {
    if (typeof __TEST__ !== 'undefined') return; // 测试环境只加载定义
    if (IS_TOP) registerMenus();
    await Cache.init();
    const name = resolveEngineName(GetActiveRule());
    Translator.use(name === OFF_ENGINE ? null : name);
    // 始终启动: 全局或本站关闭时也要监听站内跳转, 跳到单独开启了翻译的网站/页面后才能开始翻译
    Scanner.start();
    if (IS_TOP && location.hostname === 'www.youtube.com') YtSubs.init(); // 双语字幕(自带定时检查, 不依赖 DOM 变更)
    if (!Translator.engine) console.log('[翻译机] 翻译已关闭');
    if (IS_TOP && !Panel.ball && GM_getValue('show_translate_ball', true)) initPanel(); // 启动期间菜单可能已创建过面板
    // 冷却结束、切换引擎: 重扫页面并刷新悬浮球状态
    Translator.onChange(() => { Scanner.schedule(); Panel.sync(); });
    Settings.init();
}

bootstrap().catch(err => console.error('[翻译机] 启动失败', err));
