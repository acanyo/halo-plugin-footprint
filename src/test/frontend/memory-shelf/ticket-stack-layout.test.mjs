import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutTicketStack } from '../../../main/frontend/memory-shelf/modules/ticket-stack-layout.js';

const close = (actual, expected) => {
    assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≈ ${expected}`);
};

function layout(overrides = {}) {
    return layoutTicketStack({
        innerLeft: 35,
        innerWidth: 339,
        areaTop: 160,
        areaHeight: 348,
        imageWidth: 1680,
        imageHeight: 1000,
        visibleBack: 3,
        side: 'right',
        gutterExtra: 9,
        ...overrides
    });
}

test('右页四张车票向书脊上方扇开，右侧不越过版心', () => {
    const result = layout();
    close(result.cardWidth, 339);
    close(result.cardX, 35);
    close(result.artworkX, 26);
    close(result.artworkWidth, 348);
    close(result.artworkX + result.artworkWidth, 374);
    close(result.sideStep, -3);
    close(result.upStep, 7);
    assert.ok(result.cardX + result.cardWidth <= 374);
});

test('左页使用镜像叠放，仍只借用订口的额外空间', () => {
    const result = layout({ innerLeft: 26, side: 'left' });
    close(result.cardX, 26);
    close(result.artworkX, 26);
    close(result.artworkX + result.artworkWidth, 374);
    close(result.sideStep, 3);
});

test('只有一张车票时恢复普通居中，不占用订口预留', () => {
    const result = layout({ visibleBack: 0, imageWidth: 1200, imageHeight: 800 });
    close(result.artworkX, 35);
    close(result.artworkWidth, 339);
    close(result.artworkX + result.artworkWidth, 374);
    assert.equal(result.sideStep, -3);
});

test('竖版长票按完整叠放高度缩放，整组仍落在车票区域内', () => {
    const result = layout({ imageWidth: 800, imageHeight: 1600 });
    assert.ok(result.artworkY >= 160);
    assert.ok(result.artworkY + result.artworkHeight <= 508 + 1e-9);
    assert.ok(result.artworkX >= 26);
    assert.ok(result.artworkX + result.artworkWidth <= 374 + 1e-9);
});

test('票袋附页底部对齐，叠票下沿固定在票袋上方', () => {
    const result = layout({
        areaTop: 92,
        areaHeight: 348,
        verticalAlign: 'bottom'
    });
    close(result.artworkY + result.artworkHeight, 440);
    assert.ok(result.artworkY >= 92);
});
