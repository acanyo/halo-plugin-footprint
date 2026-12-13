import test from 'node:test';
import assert from 'node:assert/strict';
import {
    mapFootprintEntry,
    normalizeVisitTime
} from '../../../main/frontend/travel-memory/modules/footprint-data.js';

test('访问时间保留完整时分秒', () => {
    assert.equal(normalizeVisitTime('2026-10-01T09:35:20Z'), '2026-10-01T09:35:20Z');
    assert.equal(normalizeVisitTime('10/01/2026 09:35:20'), '2026-10-01T09:35:20');
    assert.equal(normalizeVisitTime('2026-10-01'), '2026-10-01T00:00:00');
    assert.equal(normalizeVisitTime(''), '');
});

test('车票图片按原始顺序归一化，并与票根字段分离', () => {
    const footprint = mapFootprintEntry({
        metadata: { name: 'fp-1' },
        spec: {
            name: '杭州',
            longitude: 120.15,
            latitude: 30.28,
            ticketImage: 'stub.png',
            transportTicketImages: [
                'train-a.png',
                { url: 'train-b.png' },
                '',
                null
            ]
        }
    });

    assert.equal(footprint.ticketImage, 'stub.png');
    assert.deepEqual(footprint.transportTicketImages, [
        'train-a.png',
        'train-b.png'
    ]);
});
