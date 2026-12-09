import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    colophonLines
} from '../../../main/frontend/memory-shelf/modules/page-specs.js';

test('尾页记录时间使用最新一条足迹的访问日期', () => {
    assert.deepEqual(
        colophonLines('《浙江省》', '2026-11-23T18:40:00Z'),
        [
            '《浙江省》',
            '记录至 2026 年 11 月',
            '旅途未完，下一页仍在远方。'
        ]
    );
});

test('足迹没有日期时省略记录时间，但保留结尾文案', () => {
    assert.deepEqual(
        colophonLines('《旅行相册》', ''),
        [
            '《旅行相册》',
            '旅途未完，下一页仍在远方。'
        ]
    );
});
