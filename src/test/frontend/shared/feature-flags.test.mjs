import test from 'node:test';
import assert from 'node:assert/strict';
import { featureEntryEnabled } from '../../../main/frontend/shared/feature-flags.js';

test('功能入口在配置缺失或为空时默认开启', () => {
    assert.equal(featureEntryEnabled('enableTicketGallery', null), true);
    assert.equal(featureEntryEnabled('enableTicketGallery', {}), true);
    assert.equal(featureEntryEnabled('enableTicketGallery', {
        enableTicketGallery: null
    }), true);
    assert.equal(featureEntryEnabled('enableTicketGallery', {
        enableTicketGallery: true
    }), true);
});

test('功能入口只有明确配置为 false 时才关闭', () => {
    assert.equal(featureEntryEnabled('enableGuestbook', {
        enableGuestbook: false
    }), false);
});
