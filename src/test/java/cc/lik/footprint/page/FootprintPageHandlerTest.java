package cc.lik.footprint.page;

import cc.lik.footprint.dto.BaseConfig;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class FootprintPageHandlerTest {

    @Test
    void newFeatureViewsDefaultToEnabledWhenSettingsAreMissing() {
        BaseConfig settings = BaseConfig.builder().build();

        assertThat(FootprintPageHandler.viewEnabled("city", settings)).isTrue();
        assertThat(FootprintPageHandler.viewEnabled("groups", settings)).isTrue();
        assertThat(FootprintPageHandler.viewEnabled("books", settings)).isTrue();
        assertThat(FootprintPageHandler.viewEnabled("tickets", settings)).isTrue();
    }

    @Test
    void disabledFeatureViewsAreRejected() {
        BaseConfig settings = BaseConfig.builder()
            .enableCityWall(false)
            .enableFootprintGroups(false)
            .enableMemoryShelf(false)
            .enableTicketGallery(false)
            .build();

        assertThat(FootprintPageHandler.viewEnabled("city", settings)).isFalse();
        assertThat(FootprintPageHandler.viewEnabled("groups", settings)).isFalse();
        assertThat(FootprintPageHandler.viewEnabled("books", settings)).isFalse();
        assertThat(FootprintPageHandler.viewEnabled("tickets", settings)).isFalse();
    }

    @Test
    void travelWallKeepsItsExistingOptInBehavior() {
        assertThat(FootprintPageHandler.viewEnabled(
            "memory-wall", BaseConfig.builder().build())).isFalse();
        assertThat(FootprintPageHandler.viewEnabled(
            "memory-wall", BaseConfig.builder().enableTravelWall(true).build())).isTrue();
    }

    @Test
    void unknownViewParametersRemainCompatible() {
        assertThat(FootprintPageHandler.viewEnabled(
            "third-party-extension", BaseConfig.builder().build())).isTrue();
    }

    @Test
    void groupsUseDirectRuntimeUntilMapIsRequested() {
        assertThat(FootprintPageHandler.isGroupsDirect("groups", "")).isTrue();
        assertThat(FootprintPageHandler.isGroupsDirect("groups", "0")).isTrue();
        assertThat(FootprintPageHandler.isGroupsDirect("groups", "1")).isFalse();
        assertThat(FootprintPageHandler.isGroupsDirect("city", "")).isFalse();
    }
}
