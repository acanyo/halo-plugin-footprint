/**
 * 书本跨页对应的面包屑。
 *
 * 尾页没有城市与足迹点信息，但省份那一段仍必须保留“回到目录”的页码；
 * 否则它会被当成当前项，用户翻到书末后就失去了返回目录的入口。
 */

export function buildSpreadBreadcrumb(options) {
    var left = options && options.left;
    var right = options && options.right;
    var province = options && options.province;
    var spreadIndex = (options && options.spreadIndex) || 0;
    if (!province) return null;

    // 右页是这次翻页刚到达、接下来要读的内容；左页带着上一页的书眉信息。
    var main = right || left;
    var city = main && main.city;
    var spotName = (main && main.spotName) || '';
    var cityPage = main && main.cityPage;
    var tocPage = (left && left.tocPage !== undefined)
        ? left.tocPage
        : (right && right.tocPage);
    var isColophon = !!(main && main.kind === 'colophon');

    var crumb = [{ label: '世界这本书', to: 'shelf' }];
    crumb.push(tocPage !== undefined
        ? { label: province.name, to: 'page', page: tocPage, tag: '目录' }
        : { label: province.name, to: 'chapters' });

    if (city && city.name) {
        crumb.push(cityPage !== undefined && cityPage !== spreadIndex * 2
            ? { label: city.name, to: 'page', page: cityPage, tag: '旅行相册' }
            : { label: city.name });
    }
    if (spotName) {
        crumb.push({ label: spotName, tag: '足迹点' });
    } else if (isColophon) {
        // 给尾页一个当前项，让前面的省名继续是“目录”链接。
        crumb.push({ label: '尾页', tag: '尾声' });
    } else if (crumb.length && crumb[crumb.length - 1].to) {
        var last = crumb[crumb.length - 1];
        crumb[crumb.length - 1] = { label: last.label, tag: last.tag };
    }

    return {
        crumb: crumb,
        city: city || null,
        spotName: spotName,
        isColophon: isColophon,
        titleText: spotName || (city && city.name) || province.name
    };
}
