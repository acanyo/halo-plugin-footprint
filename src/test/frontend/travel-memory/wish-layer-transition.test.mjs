import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {
    FOOTPRINT_CONFIG: { accentColor: '#7c7bc0' }
};
globalThis.Cesium = {
    SceneMode: { SCENE3D: 3 },
    Cartesian3: {
        fromDegrees: (longitude, latitude, height) => ({ longitude, latitude, height })
    },
    Cartesian2: class {
        constructor(x, y) {
            this.x = x;
            this.y = y;
        }
    },
    Color: {
        fromCssColorString: () => ({
            withAlpha: alpha => ({ alpha })
        }),
        WHITE: { withAlpha: alpha => ({ color: 'white', alpha }) },
        BLACK: { withAlpha: alpha => ({ color: 'black', alpha }) }
    },
    VerticalOrigin: { CENTER: 0, BOTTOM: 1 },
    LabelStyle: { FILL_AND_OUTLINE: 0 }
};

const {
    setupWishLayer,
    showWishLayer,
    clearWishLayer
} = await import('../../../main/frontend/travel-memory/modules/wish-layer.js');

test('2D 到 3D 的过渡阶段仍可预先挂载未来足迹实体', () => {
    const entities = [];
    const viewer = {
        scene: { mode: 2 },
        entities: {
            add(entity) {
                entities.push(entity);
                return entity;
            },
            remove(entity) {
                const index = entities.indexOf(entity);
                if (index >= 0) entities.splice(index, 1);
            }
        }
    };
    setupWishLayer({
        viewer: () => viewer,
        reduceMotion: () => true
    });

    const count = showWishLayer([{
        metadata: { name: 'wish-test' },
        spec: {
            title: '下一站',
            status: 'planning',
            longitude: 121.47,
            latitude: 31.23
        }
    }]);

    assert.equal(count, 1);
    assert.equal(entities.length, 1);
    assert.equal(entities[0].id, 'wish:wish-test');

    clearWishLayer();
    assert.equal(entities.length, 0);
});
