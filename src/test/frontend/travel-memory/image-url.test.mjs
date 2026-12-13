import test from 'node:test';
import assert from 'node:assert/strict';

import {
    cityCardImageUrlFromConfig,
    groupCoverImageUrl
} from '../../../main/frontend/travel-memory/modules/image-url.js';

test('旅途集封面沿用城市卡片缩略图规则', () => {
    const config = {
        cityWallImageFrom: '/photo.jpg',
        cityWallImageTo: '/photo-thumb.jpg',
        cityWallImageSuffix: '!A100'
    };

    assert.equal(
        groupCoverImageUrl('https://img.example/photo.jpg', config),
        'https://img.example/photo-thumb.jpg!A100'
    );
});

test('已经带缩略后缀的图片不会重复追加', () => {
    const config = { cityWallImageSuffix: '!A100' };
    assert.equal(
        cityCardImageUrlFromConfig('https://img.example/photo.jpg!A100', config),
        'https://img.example/photo.jpg!A100'
    );
});

test('旧缩略后缀会替换为当前配置，不叠加成双重后缀', () => {
    const config = { cityWallImageSuffix: '!A100' };
    assert.equal(
        cityCardImageUrlFromConfig('https://img.example/photo.jpg!w100', config),
        'https://img.example/photo.jpg!A100'
    );
});

test('未配置独立缩略规则时保留旧版标记图规则', () => {
    const config = {
        markerImageFrom: '-original',
        markerImageTo: '-card'
    };
    assert.equal(
        cityCardImageUrlFromConfig('https://img.example/a-original.jpg', config),
        'https://img.example/a-card.jpg'
    );
});

