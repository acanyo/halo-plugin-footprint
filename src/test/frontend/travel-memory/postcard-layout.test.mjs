import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    fitCanvasTextSize,
    postcardCopy,
    postcardFileStamp,
    postcardMemoryLine,
    postcardSummary,
    normalizePostcardProvince
} from '../../../main/frontend/travel-memory/modules/postcard-layout.js';

test('postcardCopy：缺失数据有稳定兜底', () => {
    assert.deepEqual(postcardCopy(null, ''), {
        city: '未知城市',
        province: '中国',
        memory: '添加地点回忆',
        summary: '',
        day: ''
    });
});

test('postcardCopy：省份不重复中国前缀，地点最多两项', () => {
    const copy = postcardCopy({
        city: '  景德镇市 ',
        province: '中国-江西省',
        places: [' 陶溪川 ', '', '御窑厂', '第三个地点'],
        count: 3,
        photos: 12,
        tickets: 2
    }, '2026.05.30');
    assert.equal(copy.city, '景德镇市');
    assert.equal(copy.province, '中国 - 江西省');
    assert.equal(copy.memory, '走过 陶溪川、御窑厂');
    assert.equal(copy.summary, '3 条足迹，12 张照片，2 张票根');
    assert.equal(copy.day, '2026.05.30');
});

test('postcard 文案兜底：空省份、无地点、零计数', () => {
    assert.equal(normalizePostcardProvince(''), '中国');
    assert.equal(postcardMemoryLine([]), '添加地点回忆');
    assert.equal(postcardSummary({ count: 0, photos: 0, tickets: 0 }), '');
});

test('fitCanvasTextSize：长文本缩到下限，短文本保持最大字号', () => {
    assert.equal(fitCanvasTextSize(size => size * 4, 82, 58, 42, 2), 42);
    assert.equal(fitCanvasTextSize(size => size, 650, 58, 42, 2), 58);
});

test('postcardFileStamp：ISO 日期不会把时间带进文件名', () => {
    assert.equal(postcardFileStamp('2026-11-28T23:14:00Z'), '20261128');
    assert.equal(postcardFileStamp('2026/5/9'), '20260509');
    assert.equal(postcardFileStamp(''), '');
});
