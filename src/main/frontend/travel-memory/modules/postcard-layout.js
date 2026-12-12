/**
 * 明信片文案与字号适配。
 *
 * 这里只处理不依赖 DOM / Canvas 的规则，方便在 Node 单测里覆盖
 * 长城市名、空省份、无地点、无日期等边界情况。真正绘制仍留在 postcard.js。
 */

export function normalizePostcardProvince(value) {
    const raw = String(value || '').trim();
    if (!raw) return '中国';
    return '中国 - ' + raw.replace(/^中国\s*[-·]?\s*/, '');
}

export function postcardMemoryLine(places) {
    const names = (Array.isArray(places) ? places : [])
        .map(name => String(name || '').trim())
        .filter(Boolean)
        .slice(0, 2);
    return names.length ? '走过 ' + names.join('、') : '添加地点回忆';
}

export function postcardSummary(data) {
    return [
        data && data.count ? data.count + ' 条足迹' : '',
        data && data.photos ? data.photos + ' 张照片' : '',
        data && data.tickets ? data.tickets + ' 张票根' : ''
    ].filter(Boolean).join('，');
}

export function postcardCopy(data, formattedDate) {
    return {
        city: String((data && data.city) || '').trim() || '未知城市',
        province: normalizePostcardProvince(data && data.province),
        memory: postcardMemoryLine(data && data.places),
        summary: postcardSummary(data),
        day: String(formattedDate || '').trim()
    };
}

export function postcardFileStamp(value) {
    const match = String(value || '').match(/^(\d{4})\D?(\d{1,2})\D?(\d{1,2})/);
    return match
        ? match[1] + match[2].padStart(2, '0') + match[3].padStart(2, '0')
        : '';
}

export function fitCanvasTextSize(measure, maxWidth, maxSize, minSize = 42, step = 2) {
    const safeMax = Math.max(Number(minSize) || 1, Number(maxSize) || 1);
    const safeMin = Math.min(Number(minSize) || 1, safeMax);
    const safeStep = Math.max(1, Number(step) || 1);
    let size = safeMax;
    while (size > safeMin && measure(size) > maxWidth) size -= safeStep;
    return Math.max(safeMin, size);
}
