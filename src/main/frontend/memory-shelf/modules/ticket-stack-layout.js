/**
 * 书页车票叠放的纯几何计算。
 *
 * 后层车票向订口、向上扇开：右页向左，左页向右。整组票按完整外轮廓
 * 参与尺寸与居中，横向最多只借用订口额外预留的 gutterExtra。
 */

export function layoutTicketStack(options) {
    var innerLeft = options.innerLeft;
    var innerWidth = options.innerWidth;
    var areaTop = options.areaTop;
    var areaHeight = options.areaHeight;
    var imageWidth = options.imageWidth;
    var imageHeight = options.imageHeight;
    var visibleBack = Math.max(0, Math.min(3, options.visibleBack || 0));
    var gutterExtra = Math.max(0, options.gutterExtra || 0);
    var stepX = Math.max(0, options.stepX === undefined ? 3 : options.stepX);
    var stepY = Math.max(0, options.stepY === undefined ? 7 : options.stepY);
    var verticalAlign = options.verticalAlign === 'bottom' ? 'bottom' : 'center';

    var direction = options.side === 'left' ? 1 : options.side === 'right' ? -1 : 0;
    var stackWidth = direction ? visibleBack * stepX : 0;
    var stackHeight = visibleBack * stepY;
    var safeExtra = stackWidth ? Math.min(gutterExtra, stackWidth) : 0;
    var safeWidth = innerWidth + safeExtra;

    var fit = Math.min(
        Math.max(1, safeWidth - stackWidth) / imageWidth,
        Math.max(1, areaHeight - stackHeight) / imageHeight
    );
    var cardWidth = imageWidth * fit;
    var cardHeight = imageHeight * fit;
    var artworkWidth = cardWidth + stackWidth;
    var artworkHeight = cardHeight + stackHeight;
    var artworkLeft = innerLeft - (direction < 0 ? safeExtra : 0) +
        (safeWidth - artworkWidth) / 2;
    var artworkTop = verticalAlign === 'bottom'
        ? areaTop + areaHeight - artworkHeight
        : areaTop + (areaHeight - artworkHeight) / 2;
    var cardX = artworkLeft + (direction < 0 ? stackWidth : 0);
    var cardY = artworkTop + stackHeight;

    return {
        fit: fit,
        cardWidth: cardWidth,
        cardHeight: cardHeight,
        cardX: cardX,
        cardY: cardY,
        artworkX: artworkLeft,
        artworkY: artworkTop,
        artworkWidth: artworkWidth,
        artworkHeight: artworkHeight,
        sideStep: direction * stepX,
        upStep: stepY
    };
}
