/**
 * 旅行明信片：把某座城市的照片 + 文案画到 canvas，预览、下载、分享。
 *
 * 从 creative-overlays.js 拆出。跨域图统一走同源代理（canvasSafeImageUrl），
 * 否则画布被污染、toBlob 会抛 SecurityError；票根册的写信也复用这里的取图与导出。
 */

import { wrapTicketLetterText } from './ticket-gallery.js';
import { focusCityWallTop } from './city-wall.js';
import { accentHex, accentRgba } from '../../shared/accent.js';
import {
    fitCanvasTextSize,
    postcardCopy,
    postcardFileStamp
} from './postcard-layout.js';

let deps = null;

/**
 * @param {object} d 宿主注入的依赖集合
 * @param d.cityList                      () => [{city, ...}]
 * @param d.cityViewItems                 (ci) => Footprint[]
 * @param d.featureEnabled                (key) => boolean
 * @param d.formatCityDate                (value) => string
 * @param d.cityWallCardData              (ci) => object
 * @param d.setOverlayHidden              (el, hidden) => void
 */
export function setupPostcard(d) {
    deps = d;
}

// ---------------- 旅行明信片 ----------------
export const postcardPreview = document.getElementById('postcardPreview');
const postcardBack = document.getElementById('postcardBack');
const postcardTitle = document.getElementById('postcardTitle');
const postcardPreviewImg = document.getElementById('postcardPreviewImg');
const postcardDownload = document.getElementById('postcardDownload');
const postcardDownloadPrint = document.getElementById('postcardDownloadPrint');
const postcardShare = document.getElementById('postcardShare');
const postcardStage = document.getElementById('postcardStage');
const postcardStatus = document.getElementById('postcardStatus');
const postcardRetry = document.getElementById('postcardRetry');
let postcardCi = -1;
let postcardBlobUrl = '';
let postcardPrintBlobUrl = '';
let postcardFileName = '旅行明信片.png';
let postcardPrintFileName = '旅行明信片-白底.png';

if (typeof CanvasRenderingContext2D !== 'undefined' &&
    !CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
        r = Math.min(r || 0, w / 2, h / 2);
        this.moveTo(x + r, y);
        this.arcTo(x + w, y, x + w, y + h, r);
        this.arcTo(x + w, y + h, x, y + h, r);
        this.arcTo(x, y + h, x, y, r);
        this.arcTo(x, y, x + w, y, r);
        this.closePath();
    };
}

function cityPostcardData(ci) {
    const city = deps.cityList()[ci];
    return {
        city: city ? city.city : '未知城市',
        province: '',
        ...deps.cityWallCardData(ci)
    };
}

export function loadPostcardImage(url) {
    return new Promise(resolve => {
        const img = new Image();
        // 强制走 CORS 模式：万一图片又跳到别的域名，加载会失败而不是悄悄把 canvas 污染掉
        // （canvas 一旦被污染，后面 toBlob 会直接抛 SecurityError，写信就整张出不来）
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = canvasSafeImageUrl(url);
    });
}

/**
 * 票根图可能放在别的域名（图床 / CDN，本地开发时页面域名和图片域名也常常不同）。
 * 跨域图既会被 CORS 拦掉，画进 canvas 之后也没法导出（toBlob 抛 SecurityError），
 * 所以跨域图统一走插件的同源代理 /footprints/image-proxy。
 */
export function canvasSafeImageUrl(url) {
    if (!url) return '';
    try {
        const parsed = new URL(url, window.location.href);
        if (parsed.origin === window.location.origin) return url;
        return '/footprints/image-proxy?url=' + encodeURIComponent(parsed.href);
    } catch (e) {
        return url;
    }
}

// 城市小结：以真实照片为主角，讲"我和这座城市的关系"（第一次去 / 最近一次 / 走过的地方），
// 不再是城市卡片墙那张卡的信息截图。
// 配色取 tokens.css 柔光玻璃的值：canvas 读不到 CSS 变量，只能在这里抄一份，改色板时两处一起改。
// 强调色例外：取后台「主题色」。
const POSTCARD_INK = {
    raised: '#ffffff',      // --fp-paper-raised
    paperWarm: '#f2e9dd',
    ink: '#3a3a40',         // --fp-ink
    soft: '#66666e',        // --fp-ink-soft
    faint: '#9a9aa3',       // --fp-ink-faint
    accent: accentHex(),             // --fp-accent
    accentSoft: accentRgba(0.14),    // --fp-accent-soft
    edge: '#27272c',
    postmark: 'rgba(170, 136, 79, 0.82)',
    postmarkFaint: 'rgba(170, 136, 79, 0.34)'
};
const POSTCARD_TITLE_FONT = '"快看世界体", "MiSans", "PingFang SC", "Microsoft YaHei", sans-serif';
const POSTCARD_TEXT_FONT = '"MiSans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
const POSTCARD_CARD = { x: 46, y: 30, w: 988, h: 1380, r: 46 };
let postcardPaperCache = null;

// 圆角矩形路径（不依赖 ctx.roundRect，老一点的 Safari 也能画）
function roundedRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function seededRandom(seed) {
    let value = seed >>> 0;
    return () => {
        value = (value * 1664525 + 1013904223) >>> 0;
        return value / 4294967296;
    };
}

// 很轻的纸纤维与颗粒：只在卡片范围内叠加，缩成预览时也不会变成明显噪点。
function drawCardTexture(ctx, x, y, w, h, radius) {
    const random = seededRandom(20260530);
    ctx.save();
    roundedRectPath(ctx, x, y, w, h, radius);
    ctx.clip();

    ctx.fillStyle = 'rgba(78, 63, 45, 0.025)';
    for (let i = 0; i < 3600; i++) {
        const size = random() > 0.82 ? 1.6 : 0.8;
        ctx.fillRect(
            x + random() * w,
            y + random() * h,
            size,
            size
        );
    }

    ctx.strokeStyle = 'rgba(92, 72, 48, 0.052)';
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 140; i++) {
        const px = x + random() * w;
        const py = y + random() * h;
        const length = 4 + random() * 14;
        const angle = (random() - 0.5) * 0.35;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(angle) * length, py + Math.sin(angle) * length);
        ctx.stroke();
    }

    const edgeShade = ctx.createLinearGradient(x, 0, x + w, 0);
    edgeShade.addColorStop(0, 'rgba(76, 60, 42, 0.035)');
    edgeShade.addColorStop(0.045, 'rgba(76, 60, 42, 0)');
    edgeShade.addColorStop(0.955, 'rgba(76, 60, 42, 0)');
    edgeShade.addColorStop(1, 'rgba(76, 60, 42, 0.035)');
    ctx.fillStyle = edgeShade;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
}

// 纸张底纹是固定的，只生成一次；连续查看多座城市时直接复用这张离屏画布。
function postcardPaperSurface() {
    if (postcardPaperCache) return postcardPaperCache;
    const card = POSTCARD_CARD;
    const surface = document.createElement('canvas');
    surface.width = 1080;
    surface.height = 1440;
    const ctx = surface.getContext('2d');
    const c = POSTCARD_INK;
    const paperShade = ctx.createLinearGradient(0, card.y, 0, card.y + card.h);
    paperShade.addColorStop(0, '#fffefb');
    paperShade.addColorStop(0.72, c.raised);
    paperShade.addColorStop(1, c.paperWarm);
    ctx.fillStyle = paperShade;
    roundedRectPath(ctx, card.x, card.y, card.w, card.h, card.r);
    ctx.fill();
    drawCardTexture(ctx, card.x, card.y, card.w, card.h, card.r);

    ctx.strokeStyle = 'rgba(91, 78, 62, 0.22)';
    ctx.lineWidth = 1.5;
    roundedRectPath(ctx, card.x, card.y, card.w, card.h, card.r);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.lineWidth = 1.4;
    roundedRectPath(ctx, card.x + 4, card.y + 4, card.w - 8, card.h - 8, card.r - 4);
    ctx.stroke();

    // 底部一条很轻的内阴影，让纸张有厚度但不产生外围灰色。
    const bottomShade = ctx.createLinearGradient(0, card.y + card.h - 18, 0, card.y + card.h);
    bottomShade.addColorStop(0, 'rgba(124, 102, 74, 0)');
    bottomShade.addColorStop(1, 'rgba(124, 102, 74, 0.08)');
    ctx.fillStyle = bottomShade;
    ctx.fillRect(card.x + 8, card.y + card.h - 18, card.w - 16, 15);
    postcardPaperCache = surface;
    return surface;
}

function drawArcText(ctx, value, radius, centerAngle, spread) {
    const chars = Array.from(value);
    chars.forEach((char, index) => {
        const angle = centerAngle + (index - (chars.length - 1) / 2) * spread;
        ctx.save();
        ctx.translate(Math.cos(angle) * radius, Math.sin(angle) * radius);
        ctx.rotate(angle + Math.PI / 2);
        ctx.fillText(char, 0, 0);
        ctx.restore();
    });
}

// 邮戳使用断续外圈、内圈、弧形文字和日期，再用少量墨点模拟盖印时的轻微缺墨。
function drawPostmark(ctx, cityName, day) {
    const random = seededRandom(19870520);
    ctx.save();
    ctx.translate(966, 990);
    ctx.rotate(-0.12);
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = POSTCARD_INK.postmark;
    ctx.fillStyle = POSTCARD_INK.postmark;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    ctx.strokeStyle = POSTCARD_INK.postmarkFaint;
    ctx.lineWidth = 2;
    for (let line = 0; line < 3; line++) {
        const offset = (line - 1) * 13;
        ctx.beginPath();
        ctx.moveTo(-210, offset);
        ctx.bezierCurveTo(-160, offset - 9, -92, offset + 9, -42, offset);
        ctx.stroke();
    }

    ctx.strokeStyle = POSTCARD_INK.postmark;
    ctx.lineWidth = 3;
    ctx.setLineDash([13, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, 128, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 80, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = '500 13px ' + POSTCARD_TEXT_FONT;
    drawArcText(ctx, '旅行记忆', 64, -Math.PI / 2, 0.28);

    ['✦', '✦'].forEach((mark, index) => {
        const angle = -2.35 + index * 1.56;
        ctx.fillText(mark, Math.cos(angle) * 56, Math.sin(angle) * 56);
    });

    const stampCitySize = fitCanvasTextSize(
        size => {
            ctx.font = '500 ' + size + 'px ' + POSTCARD_TITLE_FONT;
            return ctx.measureText(cityName).width;
        },
        150,
        30,
        20,
        1
    );
    ctx.font = '500 ' + stampCitySize + 'px ' + POSTCARD_TITLE_FONT;
    ctx.fillText(cityName, 0, -6);
    ctx.font = '500 14px ' + POSTCARD_TEXT_FONT;
    ctx.fillText(day || '旅行纪念', 0, 30);

    ctx.fillStyle = POSTCARD_INK.postmarkFaint;
    for (let i = 0; i < 28; i++) {
        const angle = random() * Math.PI * 2;
        const radius = 18 + random() * 54;
        const size = 0.8 + random() * 1.8;
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * radius, Math.sin(angle) * radius, size, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

function postcardCanvas(data, image) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1440;
    const ctx = canvas.getContext('2d');
    const c = POSTCARD_INK;
    const title = (size) => '400 ' + size + 'px ' + POSTCARD_TITLE_FONT;
    const text = (size, weight = 400) => weight + ' ' + size + 'px ' + POSTCARD_TEXT_FONT;

    // 画布外围保持透明，只画暖白相纸；纸张纹理从离屏缓存复用。
    const card = POSTCARD_CARD;
    const cardX = card.x;
    const cardY = card.y;
    const cardW = card.w;
    const cardH = card.h;
    const cardR = card.r;
    ctx.drawImage(postcardPaperSurface(), 0, 0);

    // 照片像贴在相纸上的实体相片：先落一层浅阴影，再压一圈细边。
    const photoX = 88;
    const photoW = 904;
    const photoTop = 72;
    const photoH = 880;
    const photoR = 10;
    ctx.save();
    ctx.shadowColor = 'rgba(35, 31, 27, 0.18)';
    ctx.shadowBlur = 15;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = c.raised;
    roundedRectPath(ctx, photoX, photoTop, photoW, photoH, photoR);
    ctx.fill();
    ctx.restore();
    if (image) {
        const scale = Math.max(photoW / image.width, photoH / image.height);
        const dw = image.width * scale;
        const dh = image.height * scale;
        ctx.save();
        roundedRectPath(ctx, photoX, photoTop, photoW, photoH, photoR);
        ctx.clip();
        ctx.drawImage(image, photoX + (photoW - dw) / 2, photoTop + (photoH - dh) / 2, dw, dh);
        ctx.restore();
    } else {
        ctx.fillStyle = c.accentSoft;
        roundedRectPath(ctx, photoX, photoTop, photoW, photoH, photoR);
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const fallbackY = photoTop + photoH * 0.5;
        ctx.strokeStyle = accentRgba(0.32);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(540, fallbackY, 220, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([12, 9]);
        ctx.beginPath();
        ctx.arc(540, fallbackY, 172, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = c.accent;
        ctx.font = title(180);
        ctx.fillText((data.city || '?').charAt(0), 540, fallbackY - 12);
        ctx.fillStyle = c.soft;
        ctx.font = text(24, 500);
        ctx.fillText('旅行记忆', 540, fallbackY + 142);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
    }
    ctx.strokeStyle = 'rgba(43, 39, 35, 0.20)';
    ctx.lineWidth = 1.5;
    roundedRectPath(ctx, photoX, photoTop, photoW, photoH, photoR);
    ctx.stroke();
    const photoSheen = ctx.createLinearGradient(photoX, photoTop, photoX, photoTop + photoH);
    photoSheen.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
    photoSheen.addColorStop(0.18, 'rgba(255, 255, 255, 0)');
    photoSheen.addColorStop(1, 'rgba(24, 20, 17, 0.06)');
    ctx.fillStyle = photoSheen;
    roundedRectPath(ctx, photoX, photoTop, photoW, photoH, photoR);
    ctx.fill();

    // 照片左上角的回忆胶囊。
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
    roundedRectPath(ctx, photoX + 24, photoTop + 24, 174, 52, 26);
    ctx.fill();
    ctx.fillStyle = c.ink;
    ctx.font = text(23, 500);
    ctx.textAlign = 'center';
    ctx.fillText('旅行回忆', photoX + 111, photoTop + 58);
    ctx.restore();

    // 照片下方是一整排清晰的打孔点，两端各收一枚贴合纸张边缘的半圆缺口。
    const perforationY = 990;
    ctx.fillStyle = c.edge;
    for (let x = cardX + 48; x <= cardX + cardW - 48; x += 34) {
        ctx.beginPath();
        ctx.arc(x, perforationY, 7, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cardX, perforationY, 13, -Math.PI / 2, Math.PI / 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cardX + cardW, perforationY, 13, Math.PI / 2, Math.PI * 1.5);
    ctx.fill();

    // 城市名、省份、地点回忆与首次点亮日期，信息顺序和参考明信片一致。
    const day = (value) => deps.formatCityDate(value).replace(/\s*\/\s*/, '.');
    const copy = postcardCopy(data, data.first ? day(data.first) : '');
    const cityName = copy.city;
    // 邮戳位置贴近右边缘，但超出纸张的部分必须被卡片轮廓裁掉。
    ctx.save();
    roundedRectPath(ctx, cardX, cardY, cardW, cardH, cardR);
    ctx.clip();
    drawPostmark(ctx, cityName, data.first ? day(data.first) : '');
    ctx.restore();

    const citySize = fitCanvasTextSize(
        size => {
            ctx.font = title(size);
            return ctx.measureText(cityName).width;
        },
        650,
        58,
        42,
        2
    );
    ctx.textAlign = 'left';
    ctx.font = title(citySize);
    ctx.fillStyle = c.ink;
    ctx.fillText(cityName, 96, 1118);

    ctx.fillStyle = c.soft;
    const provinceSize = fitCanvasTextSize(
        size => {
            ctx.font = text(size);
            return ctx.measureText(copy.province).width;
        },
        650,
        26,
        18,
        1
    );
    ctx.font = text(provinceSize);
    ctx.fillText(copy.province, 98, 1170);

    ctx.fillStyle = c.faint;
    ctx.font = text(23);
    const memoryLine = wrapTicketLetterText(ctx, copy.memory, 680)[0] || copy.memory;
    ctx.fillText(memoryLine, 98, 1224);

    if (copy.summary) {
        const summarySize = fitCanvasTextSize(
            size => {
                ctx.font = text(size);
                return ctx.measureText(copy.summary).width;
            },
            600,
            20,
            15,
            1
        );
        ctx.fillStyle = c.faint;
        ctx.font = text(summarySize);
        ctx.fillText(copy.summary, 98, 1324);
    }

    if (copy.day) {
        ctx.textAlign = 'right';
        ctx.fillStyle = c.soft;
        ctx.font = text(22);
        ctx.fillText(copy.day + '  首次点亮', 984, 1324);
    }
    return canvas;
}

function postcardPaperExport(canvas) {
    const paper = document.createElement('canvas');
    paper.width = canvas.width;
    paper.height = canvas.height;
    const ctx = paper.getContext('2d');
    ctx.fillStyle = POSTCARD_INK.raised;
    ctx.fillRect(0, 0, paper.width, paper.height);
    ctx.drawImage(canvas, 0, 0);
    return paper;
}

export function postcardToBlob(canvas) {
    return new Promise(resolve => {
        try {
            canvas.toBlob(blob => resolve(blob), 'image/png');
        } catch (e) {
            resolve(null);
        }
    });
}

// 明信片页三种状态：loading（骨架 + 文案）/ ready（出图 + 可下载）/ error（说明 + 重新生成）
function setPostcardState(state) {
    if (postcardStage) {
        postcardStage.classList.toggle('is-loading', state === 'loading');
        postcardStage.classList.toggle('is-ready', state === 'ready');
        postcardStage.classList.toggle('is-error', state === 'error');
        postcardStage.setAttribute('aria-busy', state === 'loading' ? 'true' : 'false');
    }
    if (postcardStatus) {
        postcardStatus.textContent = state === 'loading'
            ? '正在生成明信片…'
            : (state === 'error' ? '这张明信片没能生成，可能是城市照片取不到。' : '');
    }
    if (postcardRetry) postcardRetry.hidden = state !== 'error';
    if (postcardDownload) postcardDownload.disabled = state !== 'ready';
    if (postcardDownloadPrint) postcardDownloadPrint.disabled = state !== 'ready';
}

async function renderPostcardPreview() {
    if (postcardBlobUrl) URL.revokeObjectURL(postcardBlobUrl);
    if (postcardPrintBlobUrl) URL.revokeObjectURL(postcardPrintBlobUrl);
    postcardBlobUrl = '';
    postcardPrintBlobUrl = '';
    const data = cityPostcardData(postcardCi);
    postcardTitle.textContent = data.city + '明信片';
    const city = deps.cityList()[postcardCi];
    data.province = city ? deps.cityViewItems(postcardCi).map(fp => fp.province).find(Boolean) || '' : '';
    if (postcardShare) postcardShare.hidden = true;
    setPostcardState('loading');
    // 明信片是拿去下载/分享的成品图，用未经"缩略图替换规则"处理的原始地址；
    // 城市卡片墙继续用小图（cover），翻页才轻快
    const coverUrl = data.coverRaw || data.cover;
    const image = coverUrl ? await loadPostcardImage(coverUrl) : null;
    let canvas = postcardCanvas(data, image);
    let [blob, printBlob] = await Promise.all([
        postcardToBlob(canvas),
        postcardToBlob(postcardPaperExport(canvas))
    ]);
    if (!blob || !printBlob) {
        canvas = postcardCanvas(data, null);
        [blob, printBlob] = await Promise.all([
            postcardToBlob(canvas),
            postcardToBlob(postcardPaperExport(canvas))
        ]);
    }
    if (!blob || !printBlob) {
        setPostcardState('error');
        return;
    }
    postcardBlobUrl = URL.createObjectURL(blob);
    postcardPrintBlobUrl = URL.createObjectURL(printBlob);
    postcardPreviewImg.src = postcardBlobUrl;
    setPostcardState('ready');
    const ts = postcardFileStamp(data.latest);
    postcardFileName = data.city + '-' + (ts || 'postcard') + '-旅行明信片-透明.png';
    postcardPrintFileName = data.city + '-' + (ts || 'postcard') + '-旅行明信片-白底.png';
    postcardShare.hidden = !(
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [new File([printBlob], postcardPrintFileName, { type: 'image/png' })] })
    );
}

export async function openPostcard(ci, triggerBtn) {
    if (!deps.featureEnabled('enablePostcard') || !deps.cityList()[ci] || !postcardPreview) return;
    postcardCi = ci;
    setPostcardState('loading');
    postcardPreviewImg.removeAttribute('src');
    postcardPreview.classList.add('show');
    deps.setOverlayHidden(postcardPreview, false);
    if (!(window.matchMedia('(hover: none)').matches || 'ontouchstart' in window)) {
        postcardBack.focus();
    }
    await renderPostcardPreview();
}

export function closePostcard(returnFocus = true) {
    if (!postcardPreview || !postcardPreview.classList.contains('show')) return;
    postcardPreview.classList.remove('show');
    deps.setOverlayHidden(postcardPreview, true);
    postcardPreviewImg.removeAttribute('src');
    setPostcardState('loading');   // 下次打开从骨架态开始
    if (postcardBlobUrl) {
        URL.revokeObjectURL(postcardBlobUrl);
        postcardBlobUrl = '';
    }
    if (postcardPrintBlobUrl) {
        URL.revokeObjectURL(postcardPrintBlobUrl);
        postcardPrintBlobUrl = '';
    }
    postcardCi = -1;
    if (returnFocus) focusCityWallTop();
}

function downloadPostcard(usePrint = false) {
    const url = usePrint ? postcardPrintBlobUrl : postcardBlobUrl;
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = usePrint ? postcardPrintFileName : postcardFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
}

async function sharePostcard() {
    if (!postcardPrintBlobUrl) return;
    const blob = await fetch(postcardPrintBlobUrl).then(r => r.blob());
    const file = new File([blob], postcardPrintFileName, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
            await navigator.share({ files: [file], title: postcardPrintFileName });
        } catch (e) { /* 用户取消分享无需处理 */ }
    }
}

/**
 * 绑定明信片页的按钮（返回 / 下载 / 分享 / 重新生成）。由 initCreativeOverlays 按原顺序调用。
 */
export function initPostcard() {
    postcardBack.addEventListener('click', () => closePostcard());
    postcardDownload.addEventListener('click', () => downloadPostcard(false));
    if (postcardDownloadPrint) {
        postcardDownloadPrint.addEventListener('click', () => downloadPostcard(true));
    }
    postcardShare.addEventListener('click', sharePostcard);
    postcardRetry.addEventListener('click', () => { renderPostcardPreview(); });

}
