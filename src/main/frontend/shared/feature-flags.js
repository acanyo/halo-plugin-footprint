/**
 * 前台顶层功能入口开关。
 *
 * 旧配置没有这些字段时默认开启；只有后台明确保存 false 才关闭。
 * 这样升级现有站点时不会因为缺失字段突然隐藏入口。
 */
export function featureEntryEnabled(name, config) {
    const source = config || (
        typeof window !== 'undefined' ? window.FOOTPRINT_CONFIG : null
    );
    return !source || source[name] !== false;
}
