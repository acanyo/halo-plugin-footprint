<script setup lang="ts">
/**
 * 足迹管理页。
 *
 * 这个文件只负责「把几块拼起来」和页头动作。具体职责已经分出去：
 * - 列表请求与筛选条件：composables/useFootprintList
 * - 统计数据：composables/useFootprintStats
 * - 统计概览与覆盖率：components/FootprintOverview
 * - 单行视图：components/FootprintListItem
 * - 省/市分布：components/ProvinceCityDistribution
 * - 手动修正经纬度：components/ManualLocationModal
 *
 * 外观与 plugin-auth-ui / plugin-lingui 的工作台一致，样式在 styles/。
 */

import {
  Dialog,
  IconRefreshLine,
  Toast,
  VButton,
  VEmpty,
  VEntityContainer,
  VListToolbar,
  VPageHeader,
  VPageShell,
  VPagination,
  VSkeleton,
  VTabItem,
  VTabs,
} from "@halo-dev/components";
import RiAddLine from "~icons/ri/add-line";
import RiExternalLinkLine from "~icons/ri/external-link-line";
import RiMapPinLine from "~icons/ri/map-pin-line";
import RiUpload2Line from "~icons/ri/upload-2-line";
import { computed, defineAsyncComponent, nextTick, onMounted, ref, watch } from "vue";
import { useFootprintList } from "@/composables/useFootprintList";
import { useFootprintStats } from "@/composables/useFootprintStats";
import FootprintEditingModal from "../components/FootprintEditingModal.vue";
import FootprintListItem from "../components/FootprintListItem.vue";
import FootprintOverview from "../components/FootprintOverview.vue";
import ManualLocationModal from "../components/ManualLocationModal.vue";
import ProvinceCityDistribution from "../components/ProvinceCityDistribution.vue";
import FootprintGroupsPanel from "../components/FootprintGroupsPanel.vue";
import FootprintWishesPanel from "../components/FootprintWishesPanel.vue";
import { footprintApiClient } from "@/api";
import type { Footprint, Option } from "@/api/models";
import "@/styles/index.css";

const FootprintBatchImportModal = defineAsyncComponent(
  () => import("../components/FootprintBatchImportModal.vue"),
);

defineOptions({
  name: "FootprintManagement",
});

type ManagementTab = "footprints" | "groups" | "wishes";
const initialTabParam = new URLSearchParams(window.location.search).get("tab");
const initialTab: ManagementTab =
  initialTabParam === "groups" || initialTabParam === "wishes" ? initialTabParam : "footprints";
const activeTab = ref<ManagementTab>(initialTab);
const activeSubtitle = computed(() =>
  activeTab.value === "footprints"
    ? "去过的地方 · 照片 · 票根"
    : activeTab.value === "groups"
      ? "把足迹组合成旅程与收藏"
      : "记录尚未到访的未来足迹与计划",
);
const groupsPanel = ref<InstanceType<typeof FootprintGroupsPanel>>();
const wishesPanel = ref<InstanceType<typeof FootprintWishesPanel>>();

watch(activeTab, (tab) => {
  const url = new URL(window.location.href);
  if (tab === "footprints") url.searchParams.delete("tab");
  else url.searchParams.set("tab", tab);
  history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
  if (tab !== "footprints") clearSelection();
  if (tab === "groups") {
    nextTick(() => groupsPanel.value?.refresh());
  } else if (tab === "wishes") {
    nextTick(() => wishesPanel.value?.refresh());
  }
});

function handleTabUpdate(value: string | number) {
  if (value === "footprints" || value === "groups" || value === "wishes") {
    activeTab.value = value;
  }
}

const {
  page,
  size,
  sort,
  footprintType,
  organizeStatus,
  keyword,
  total,
  footprints,
  isLoading,
  isFetching,
  refetch,
  hasFilters,
  clearFilters,
} = useFootprintList();

const { stats, refetch: refetchStats } = useFootprintStats();

const footprintTypes = ref<Option[]>([]);
onMounted(async () => {
  footprintTypes.value = await footprintApiClient.footprint.listFootprintTypes();
});

// 省/市分布里点中的地区：同时作为列表关键字与高亮依据
const activeRegion = ref<string | null>(null);
const showDistribution = ref(false);
const hasRegionFilter = computed(() => activeRegion.value !== null);

function handleRegionSelect(name: string) {
  const isActive = activeRegion.value === name;
  activeRegion.value = isActive ? null : name;
  keyword.value = isActive ? "" : name;
}

function handleClearFilters() {
  activeRegion.value = null;
  clearFilters();
}

// 列表与统计是一对：任何改动足迹的操作之后都要一起刷新
const refreshAll = async () => {
  await Promise.all([refetch(), refetchStats()]);
};

// 编辑弹窗
const selectedFootprint = ref<Footprint | undefined>();
const editingModal = ref(false);
const batchImportVisible = ref(false);

function handleEdit(footprint?: Footprint) {
  selectedFootprint.value = footprint;
  editingModal.value = true;
}

async function handleCreateGroup(memberNames: string[] = []) {
  activeTab.value = "groups";
  await nextTick();
  groupsPanel.value?.openCreate(memberNames);
}

async function onEditingModalClose() {
  selectedFootprint.value = undefined;
  await refreshAll();
}

// 批量选择与删除
const selectedFootprints = ref<string[]>([]);

function handleSelectAllChange(checked: boolean) {
  selectedFootprints.value = checked
    ? footprints.value?.map((footprint) => footprint.metadata.name) || []
    : [];
}

function clearSelection() {
  selectedFootprints.value = [];
}

function setSelected(name: string, selected: boolean) {
  const next = new Set(selectedFootprints.value);
  if (selected) next.add(name);
  else next.delete(name);
  selectedFootprints.value = [...next];
}

async function handleDeleteInBatch() {
  if (selectedFootprints.value.length === 0) return;
  const names = [...selectedFootprints.value];
  Dialog.warning({
    title: "是否确认删除所选的足迹",
    description: "删除之后将无法恢复，此操作不可撤销。",
    async onConfirm() {
      try {
        await footprintApiClient.footprint.deleteFootprints(names);
        Toast.success("删除成功");
        clearSelection();
        // 服务端为最终一致，稍等再拉一次，避免读到删除前的快照
        setTimeout(refreshAll, 300);
      } catch (e) {
        console.error("删除失败", e);
        Toast.error("删除失败");
      }
    },
  });
}

async function handleBatchImported() {
  clearSelection();
  await refreshAll();
}

// 刷新
const refreshing = ref(false);
async function handleRefreshAll() {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    await refreshAll();
    Toast.success("已刷新足迹列表与统计");
  } catch (error) {
    console.error("刷新足迹列表失败:", error);
    Toast.error("刷新失败，请稍后重试");
  } finally {
    refreshing.value = false;
  }
}

// 逆地理编码
const awaitingGeocode = ref<string | null>(null);
async function handleGeocodeFootprint(footprint: Footprint) {
  try {
    awaitingGeocode.value = footprint.metadata.name;
    await footprintApiClient.footprint.geocodeFootprint(footprint.metadata.name);
    Toast.success("逆地理编码成功，省/市信息已更新");
    await refreshAll();
  } catch (error) {
    console.error("逆地理编码失败:", error);
    Toast.error("逆地理编码失败");
  } finally {
    awaitingGeocode.value = null;
  }
}

// 手动修正经纬度
const manualLocationTarget = ref<Footprint | null>(null);
const manualLocationVisible = ref(false);

function handleUpdateLocation(footprint: Footprint) {
  manualLocationTarget.value = footprint;
  manualLocationVisible.value = true;
}

async function onLocationUpdated() {
  await refetch();
}

function handleOpenFrontend() {
  window.open("/footprints", "_blank");
}
</script>

<template>
  <VPageShell class="fp-workbench">
    <template #header>
      <VPageHeader
        title="足迹"
        :subtitle="activeSubtitle"
      >
        <template #icon>
          <RiMapPinLine width="20" height="20" />
        </template>
        <template #actions>
          <VButton variant="ghost" @click="handleOpenFrontend">
            <template #icon>
              <RiExternalLinkLine width="15" height="15" />
            </template>
            前台地图
          </VButton>
          <VButton v-if="activeTab === 'footprints'" variant="ghost" @click="batchImportVisible = true">
            <template #icon>
              <RiUpload2Line width="15" height="15" />
            </template>
            批量导入
          </VButton>
          <VButton v-if="activeTab === 'footprints'" color="primary" @click="handleEdit()">
            <template #icon>
              <RiAddLine width="15" height="15" />
            </template>
            新建足迹
          </VButton>
          <VButton
            v-else-if="activeTab === 'groups'"
            color="primary"
            @click="handleCreateGroup()"
          >
            <template #icon>
              <RiAddLine width="15" height="15" />
            </template>
            新建旅程或收藏
          </VButton>
          <VButton v-else color="primary" @click="wishesPanel?.openCreate()">
            <template #icon>
              <RiAddLine width="15" height="15" />
            </template>
            新建未来足迹
          </VButton>
        </template>
      </VPageHeader>
    </template>

    <VTabs
      class="fp-main-tabs"
      :active-id="activeTab"
      variant="default"
      @update:active-id="handleTabUpdate"
    >
      <VTabItem id="footprints" label="足迹维护" persistent>
        <div class="fp-main">
      <FootprintOverview
        v-if="stats"
        :stats="stats"
        :distribution-open="showDistribution"
        @toggle-distribution="showDistribution = !showDistribution"
      />

      <ProvinceCityDistribution
        v-if="stats && showDistribution"
        :stats="stats"
        :active-region="activeRegion"
        @select="handleRegionSelect"
      />

      <section aria-labelledby="fp-list-title">
        <header class="fp-section-header">
          <h2 id="fp-list-title">
            全部足迹<span class="fp-count">{{ total }}</span>
          </h2>
        </header>

        <div class="fp-panel">
          <div class="fp-toolbar">
            <VListToolbar
              class="fp-list-toolbar"
              selectable
              :selected-count="selectedFootprints.length"
              :item-count="footprints?.length || 0"
              :refreshable="true"
              :refreshing="refreshing || isFetching"
              batch-actions-placement="action-bar"
              select-all-label="全选本页"
              refresh-label="刷新足迹"
              @select-all-change="handleSelectAllChange"
              @clear-selection="clearSelection"
              @refresh="handleRefreshAll"
            >
              <template #search>
                <div class="fp-main-search">
                  <SearchInput v-model="keyword" placeholder="搜索名称、地址或省市" />
                </div>
              </template>
              <template #filters>
                <div class="fp-toolbar-filters">
                  <FilterCleanButton
                    v-if="hasFilters || hasRegionFilter"
                    @click="handleClearFilters"
                  />
                  <FilterDropdown
                    v-model="footprintType"
                    label="类型"
                    :items="[
                      { label: '全部' },
                      ...footprintTypes.map((t) => ({ label: t.label, value: t.value })),
                    ]"
                  />
                  <FilterDropdown
                    v-model="organizeStatus"
                    label="整理"
                    :items="[
                      { label: '全部' },
                      { label: '全部待整理', value: 'needsAttention' },
                      { label: '待补照片', value: 'missingPhoto' },
                      { label: '待补票根', value: 'missingTicket' },
                      { label: '待补车票', value: 'missingTransportTicket' },
                    ]"
                  />
                  <FilterDropdown
                    v-model="sort"
                    label="排序"
                    :items="[
                      { label: '默认' },
                      { label: '最近访问', value: 'spec.createTime,desc' },
                      { label: '较早访问', value: 'spec.createTime,asc' },
                    ]"
                  />
                </div>
              </template>
              <template #batchActions>
                <VButton variant="soft" @click="handleCreateGroup(selectedFootprints)">
                  新建旅程或收藏
                </VButton>
                <VButton color="danger" variant="soft" @click="handleDeleteInBatch">删除</VButton>
              </template>
            </VListToolbar>
          </div>

          <div
            v-if="isLoading"
            class="fp-list-skeleton"
            role="status"
            aria-label="正在加载足迹"
          >
            <VSkeleton
              v-for="row in 4"
              :key="row"
              width="100%"
              height="76"
              shape="rect"
              animation="shimmer"
            />
          </div>
          <VEmpty
            v-else-if="!footprints?.length"
            :title="hasFilters || hasRegionFilter ? '没有符合条件的足迹' : '还没有足迹'"
            :message="
              hasFilters || hasRegionFilter
                ? '换个关键字或清除筛选条件试试。'
                : '新建第一条足迹，它会出现在前台的地图和地球上。'
            "
          >
            <template #actions>
              <VButton v-if="hasFilters || hasRegionFilter" @click="handleClearFilters">
                清除筛选
              </VButton>
              <VButton v-else color="primary" @click="handleEdit()">
                <template #icon>
                  <RiAddLine width="15" height="15" />
                </template>
                新建足迹
              </VButton>
            </template>
          </VEmpty>
          <VEntityContainer v-else>
            <FootprintListItem
              v-for="footprint in footprints"
              :key="footprint.metadata.name"
              :footprint="footprint"
              :selected="selectedFootprints.includes(footprint.metadata.name)"
              :geocoding="awaitingGeocode === footprint.metadata.name"
              :show-organize-issues="organizeStatus === 'needsAttention'"
              @update:selected="setSelected(footprint.metadata.name, $event)"
              @edit="handleEdit"
              @update-location="handleUpdateLocation"
              @geocode="handleGeocodeFootprint"
            />
          </VEntityContainer>

          <div v-if="total > 0" class="fp-panel-footer">
            <VPagination
              v-model:page="page"
              v-model:size="size"
              :total="total"
              :size-options="[20, 30, 50, 100]"
            />
          </div>
        </div>
      </section>
        </div>
      </VTabItem>
      <VTabItem id="groups" label="我的旅途集">
        <FootprintGroupsPanel ref="groupsPanel" />
      </VTabItem>
      <VTabItem id="wishes" label="未来足迹">
        <FootprintWishesPanel ref="wishesPanel" />
      </VTabItem>
    </VTabs>
  </VPageShell>

  <ManualLocationModal
    v-model:visible="manualLocationVisible"
    :footprint="manualLocationTarget"
    @updated="onLocationUpdated"
  />

  <FootprintEditingModal
    v-model:visible="editingModal"
    :footprint="selectedFootprint"
    @close="onEditingModalClose"
  />

  <FootprintBatchImportModal
    v-if="batchImportVisible"
    v-model:visible="batchImportVisible"
    @imported="handleBatchImported"
  />
</template>
