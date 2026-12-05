/**
 * 选中城市后仍保留该城市的足迹标签；悬停其他城市时，再把悬停城市
 * 的标签临时加入显示范围，便于在保持选中高亮的同时查看其他分组。
 */
export function shouldRevealFootprintLabels({
    exporting,
    selectedId,
    hoveredId,
    groupId,
    zoomLabels
}) {
    if (exporting) return true;
    if (selectedId) {
        return groupId === selectedId || groupId === hoveredId;
    }
    if (hoveredId) return groupId === hoveredId;
    return zoomLabels;
}
