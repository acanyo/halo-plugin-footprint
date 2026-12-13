/**
 * 图片地址转换的纯函数。
 *
 * 图床沿用后台配置的 from -> to / suffix 规则生成缩略图。旅途集直达页
 * 不启动城市卡片模块，但也必须走同一套规则，否则首屏会直接下载原图。
 */

export function cityCardImageUrlFromConfig(url, config) {
    if (!url || !config) return url || '';
    const cityFrom = config.cityWallImageFrom;
    const cityTo = config.cityWallImageTo;
    const citySuffix = config.cityWallImageSuffix;
    if (!cityFrom && !cityTo && !citySuffix) {
        const from = config.markerImageFrom;
        const to = config.markerImageTo;
        if (from && to && String(url).includes(from)) {
            return String(url).split(from).join(to);
        }
        return url;
    }
    let output = String(url);
    if (cityFrom) output = output.split(cityFrom).join(cityTo || '');
    if (citySuffix) {
        output = output.replace(/![^/?#]+$/, '');
        if (!output.endsWith(citySuffix)) output += citySuffix;
    }
    return output;
}

export function groupCoverImageUrl(url, config) {
    return cityCardImageUrlFromConfig(url, config);
}
