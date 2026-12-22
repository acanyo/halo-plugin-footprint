<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import {
  Dialog,
  IconRefreshLine,
  Toast,
  VButton,
  VEmpty,
  VListToolbar,
  VSkeleton,
  VTag,
} from "@halo-dev/components";
import RiArrowDownLine from "~icons/ri/arrow-down-line";
import RiArrowUpLine from "~icons/ri/arrow-up-line";
import RiDeleteBinLine from "~icons/ri/delete-bin-line";
import RiDragMoveLine from "~icons/ri/drag-move-line";
import RiExternalLinkLine from "~icons/ri/external-link-line";
import RiPencilLine from "~icons/ri/pencil-line";
import type {
  Footprint,
  FootprintGroup,
  FootprintWish,
  FootprintWishStatus,
} from "@/api/models";
import { footprintApiClient } from "@/api";
import FootprintWishEditingModal from "./FootprintWishEditingModal.vue";

type StatusFilter = "all" | FootprintWishStatus;

const STATUS_LABELS: Record<FootprintWishStatus, string> = {
  wish: "心愿",
  planning: "计划中",
  booked: "已订票",
  visited: "已实现",
};
const STATUS_TAG_COLORS: Record<
  FootprintWishStatus,
  "neutral" | "info" | "primary" | "success"
> = {
  wish: "neutral",
  planning: "info",
  booked: "primary",
  visited: "success",
};
const STATUS_PRIORITY: Record<FootprintWishStatus, number> = {
  booked: 0,
  planning: 1,
  wish: 2,
  visited: 3,
};
const UPDATED_AT_ANNOTATION = "footprint.lik.cc/updated-at";

const wishes = ref<FootprintWish[]>([]);
const footprints = ref<Footprint[]>([]);
const groups = ref<FootprintGroup[]>([]);
const loading = ref(false);
const refreshing = ref(false);
const errorMessage = ref("");
const query = ref("");
const statusFilter = ref<StatusFilter>("all");
const editorVisible = ref(false);
const editingWish = ref<FootprintWish>();
const highlightedKey = ref("");
const reordering = ref(false);
const draggedName = ref("");
const dragOverName = ref("");
let highlightTimer: ReturnType<typeof setTimeout> | undefined;
let editorStartScroll = 0;

function pluralUpdateTime(wish: FootprintWish) {
  return wish.metadata.annotations?.[UPDATED_AT_ANNOTATION] ||
    wish.metadata.updateTimestamp ||
    wish.metadata.creationTimestamp ||
    "";
}

function sortedWishes(items: FootprintWish[]) {
  return items.slice().sort((a, b) => {
    const statusA = STATUS_PRIORITY[a.spec.status] ?? STATUS_PRIORITY.wish;
    const statusB = STATUS_PRIORITY[b.spec.status] ?? STATUS_PRIORITY.wish;
    if (statusA !== statusB) return statusA - statusB;
    if (!!a.spec.pinned !== !!b.spec.pinned) return a.spec.pinned ? -1 : 1;
    const orderA = a.spec.sortOrder == null ? Number.MAX_SAFE_INTEGER : a.spec.sortOrder;
    const orderB = b.spec.sortOrder == null ? Number.MAX_SAFE_INTEGER : b.spec.sortOrder;
    if (orderA !== orderB) return orderA - orderB;
    const byUpdate = pluralUpdateTime(b).localeCompare(pluralUpdateTime(a));
    return byUpdate || a.spec.title.localeCompare(b.spec.title, "zh-Hans-CN");
  });
}

const filteredWishes = computed(() => {
  const keyword = query.value.trim().toLowerCase();
  return sortedWishes(wishes.value.filter((wish) => {
    if (statusFilter.value !== "all" && wish.spec.status !== statusFilter.value) return false;
    if (!keyword) return true;
    return [
      wish.spec.title,
      wish.spec.description,
      wish.spec.address,
      wish.spec.province,
      wish.spec.city,
      ...(wish.spec.tags || []),
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(keyword));
  }));
});

const counts = computed(() => ({
  all: wishes.value.length,
  wish: wishes.value.filter((wish) => wish.spec.status === "wish").length,
  planning: wishes.value.filter((wish) => wish.spec.status === "planning").length,
  booked: wishes.value.filter((wish) => wish.spec.status === "booked").length,
  visited: wishes.value.filter((wish) => wish.spec.status === "visited").length,
}));
const statusFilters = computed<Array<{ value: StatusFilter; label: string; count: number }>>(
  () => [
    { value: "all", label: "全部", count: counts.value.all },
    { value: "wish", label: "心愿", count: counts.value.wish },
    { value: "planning", label: "计划中", count: counts.value.planning },
    { value: "booked", label: "已订票", count: counts.value.booked },
    { value: "visited", label: "已实现", count: counts.value.visited },
  ],
);

function planText(wish: FootprintWish) {
  const date = wish.spec.plannedYear
    ? `${wish.spec.plannedYear} 年${wish.spec.plannedMonth ? ` ${wish.spec.plannedMonth} 月` : ""}`
    : "";
  return [date, wish.spec.plannedTimeNote].filter(Boolean).join(" · ") || "未计划时间";
}

function regionText(wish: FootprintWish) {
  return [wish.spec.province, wish.spec.city].filter(Boolean).join(" · ") ||
    wish.spec.address ||
    "位置已记录";
}

function openCreate() {
  editingWish.value = undefined;
  editorStartScroll = window.scrollY;
  editorVisible.value = true;
}

function openEdit(wish: FootprintWish) {
  editingWish.value = wish;
  editorStartScroll = window.scrollY;
  editorVisible.value = true;
}

function openFrontend(wish: FootprintWish) {
  window.open(
    `/footprints?view=groups&wish=${encodeURIComponent(wish.metadata.name)}`,
    "_blank",
    "noopener,noreferrer",
  );
}

async function load(manual = false) {
  if (loading.value || refreshing.value) return;
  if (manual) refreshing.value = true;
  else loading.value = true;
  errorMessage.value = "";
  try {
    const [nextWishes, nextFootprints, nextGroups] = await Promise.all([
      footprintApiClient.footprint.listAllFootprintWishes(),
      footprintApiClient.footprint.listAllFootprints(),
      footprintApiClient.footprint.listAllFootprintGroups(),
    ]);
    wishes.value = nextWishes;
    footprints.value = nextFootprints;
    groups.value = nextGroups;
  } catch (error) {
    console.error("读取未来足迹失败", error);
    errorMessage.value =
      (error as { response?: { status?: number } })?.response?.status === 404
        ? "运行中的 Halo 尚未加载“未来足迹”数据模型，请先热重载插件后再试。"
        : "读取未来足迹失败，请稍后重试。";
  } finally {
    loading.value = false;
    refreshing.value = false;
  }
}

async function updateWish(
  wish: FootprintWish,
  patch: Partial<FootprintWish["spec"]>,
) {
  return footprintApiClient.footprint.updateFootprintWish(wish.metadata.name, {
    ...wish,
    spec: { ...wish.spec, ...patch },
  });
}

async function togglePinned(wish: FootprintWish) {
  try {
    await updateWish(wish, { pinned: !wish.spec.pinned });
    Toast.success(wish.spec.pinned ? "已取消置顶" : "已置顶");
    await load(true);
  } catch (error) {
    console.error("更新未来足迹置顶失败", error);
    Toast.error("更新置顶失败");
  }
}

async function moveWish(wish: FootprintWish, delta: number) {
  if (reordering.value) return;
  const ordered = sortedWishes(wishes.value);
  const index = ordered.findIndex((item) => item.metadata.name === wish.metadata.name);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= ordered.length) return;
  if (ordered[index].spec.status !== ordered[target].spec.status) return;
  if (!!ordered[index].spec.pinned !== !!ordered[target].spec.pinned) return;
  reordering.value = true;
  try {
    const next = ordered.slice();
    [next[index], next[target]] = [next[target], next[index]];
    await Promise.all(
      next.map((item, order) => updateWish(item, { sortOrder: order + 1 })),
    );
    Toast.success("顺序已更新");
    await load(true);
  } catch (error) {
    console.error("更新未来足迹顺序失败", error);
    Toast.error("更新顺序失败");
  } finally {
    reordering.value = false;
  }
}

function sameWishOrderGroup(a: FootprintWish, b: FootprintWish) {
  return a.spec.status === b.spec.status && !!a.spec.pinned === !!b.spec.pinned;
}

function startWishDrag(event: DragEvent, wish: FootprintWish) {
  if (reordering.value) {
    event.preventDefault();
    return;
  }
  draggedName.value = wish.metadata.name;
  dragOverName.value = "";
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", wish.metadata.name);
  }
}

function dragOverWish(event: DragEvent, wish: FootprintWish) {
  if (!draggedName.value || draggedName.value === wish.metadata.name) return;
  const source = wishes.value.find((item) => item.metadata.name === draggedName.value);
  if (!source || !sameWishOrderGroup(source, wish)) {
    if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    return;
  }
  event.preventDefault();
  dragOverName.value = wish.metadata.name;
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
}

async function dropWish(event: DragEvent, target: FootprintWish) {
  event.preventDefault();
  const sourceName = draggedName.value || event.dataTransfer?.getData("text/plain") || "";
  dragOverName.value = "";
  draggedName.value = "";
  if (!sourceName || sourceName === target.metadata.name || reordering.value) return;
  const ordered = sortedWishes(wishes.value);
  const sourceIndex = ordered.findIndex((item) => item.metadata.name === sourceName);
  const targetIndex = ordered.findIndex((item) => item.metadata.name === target.metadata.name);
  if (sourceIndex < 0 || targetIndex < 0) return;
  if (!sameWishOrderGroup(ordered[sourceIndex], ordered[targetIndex])) return;
  const next = ordered.slice();
  const [moved] = next.splice(sourceIndex, 1);
  next.splice(targetIndex, 0, moved);
  reordering.value = true;
  try {
    await Promise.all(
      next.map((item, order) => updateWish(item, { sortOrder: order + 1 })),
    );
    Toast.success("顺序已更新");
    await load(true);
  } catch (error) {
    console.error("拖拽更新未来足迹顺序失败", error);
    Toast.error("更新顺序失败");
  } finally {
    reordering.value = false;
  }
}

function endWishDrag() {
  draggedName.value = "";
  dragOverName.value = "";
}

function confirmDelete(wish: FootprintWish) {
  Dialog.warning({
    title: "删除未来足迹",
    description: `确认删除“${wish.spec.title}”吗？此操作无法撤销。`,
    confirmText: "删除",
    cancelText: "取消",
    async onConfirm() {
      try {
        await footprintApiClient.footprint.deleteFootprintWish(wish.metadata.name);
        Toast.success("已删除");
        await load(true);
      } catch (error) {
        console.error("删除未来足迹失败", error);
        Toast.error("删除失败");
      }
    },
  });
}

async function handleSaved(saved: FootprintWish) {
  await load(true);
  await nextTick();
  window.scrollTo({ top: editorStartScroll, behavior: "auto" });
  highlightedKey.value = saved.metadata.name;
  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => {
    highlightedKey.value = "";
  }, 2400);
}

onMounted(() => load());
onBeforeUnmount(() => {
  clearTimeout(highlightTimer);
});

defineExpose({
  openCreate,
  refresh: () => load(true),
});
</script>

<template>
  <div class="fp-main fp-wishes-main">
    <section aria-labelledby="fp-wishes-title">
      <header class="fp-section-header">
        <div>
          <h2 id="fp-wishes-title">
            未来足迹
            <span class="fp-count">{{ wishes.length }}</span>
          </h2>
          <p>记录尚未到访的地点、计划时间和实现状态。</p>
        </div>
        <div class="fp-section-actions">
          <VButton :aria-busy="refreshing" @click="load(true)">
            <template #icon>
              <IconRefreshLine
                width="15"
                height="15"
                :class="{ 'animate-spin': refreshing }"
              />
            </template>
            刷新
          </VButton>
        </div>
      </header>

      <div class="fp-panel">
        <div class="fp-toolbar">
          <VListToolbar
            class="fp-list-toolbar is-filters-first"
            :refreshable="false"
            filter-label="未来足迹状态筛选"
            @clear-filters="statusFilter = 'all'"
          >
            <template #search>
              <div class="fp-groups-search">
                <SearchInput v-model="query" sync placeholder="搜索地点、地区或标签" />
              </div>
            </template>
            <template #filters>
              <div class="fp-groups-filters" role="group" aria-label="未来足迹状态筛选">
                <VButton
                  v-for="item in statusFilters"
                  :key="item.value"
                  size="sm"
                  shape="round"
                  :color="statusFilter === item.value ? 'primary' : 'neutral'"
                  :variant="statusFilter === item.value ? 'soft' : 'ghost'"
                  :aria-pressed="statusFilter === item.value"
                  @click="statusFilter = item.value"
                >
                  {{ item.label }} <span class="fp-filter-count">{{ item.count }}</span>
                </VButton>
              </div>
            </template>
          </VListToolbar>
        </div>

        <div
          v-if="loading"
          class="fp-wish-skeleton-grid"
          role="status"
          aria-label="正在加载未来足迹"
        >
          <div v-for="row in 6" :key="row" class="fp-wish-skeleton-card">
            <VSkeleton width="32%" height="20" shape="rect" animation="shimmer" />
            <VSkeleton width="68%" height="18" shape="text" animation="shimmer" />
            <VSkeleton width="46%" height="12" shape="text" animation="shimmer" />
            <VSkeleton width="94%" height="12" shape="text" animation="shimmer" />
            <VSkeleton width="78%" height="12" shape="text" animation="shimmer" />
          </div>
        </div>
        <VEmpty
          v-else-if="errorMessage"
          title="暂时无法读取"
          :message="errorMessage"
          :show-image="false"
          role="alert"
        >
          <template #actions>
            <VButton @click="load()">重新加载</VButton>
          </template>
        </VEmpty>
        <VEmpty
          v-else-if="!filteredWishes.length"
          :title="wishes.length ? '没有符合筛选条件的未来足迹' : '还没有未来足迹'"
          :message="
            wishes.length
              ? '调整状态或搜索条件后再试。'
              : '记录第一个尚未到访的地点，并通过地图选择位置。'
          "
        >
          <template v-if="!wishes.length" #actions>
            <VButton color="primary" @click="openCreate">新建未来足迹</VButton>
          </template>
        </VEmpty>

        <div v-else class="fp-wish-grid">
          <article
            v-for="wish in filteredWishes"
            :key="wish.metadata.name"
            class="fp-wish-card"
            :class="{
              'is-highlighted': highlightedKey === wish.metadata.name,
              'is-dragging': draggedName === wish.metadata.name,
              'is-drag-over': dragOverName === wish.metadata.name,
            }"
            :data-wish-key="wish.metadata.name"
            @dragover="dragOverWish($event, wish)"
            @drop="dropWish($event, wish)"
          >
            <header class="fp-wish-card-head">
              <div>
                <VTag
                  size="md"
                  :color="STATUS_TAG_COLORS[wish.spec.status]"
                  variant="soft"
                >
                  {{ STATUS_LABELS[wish.spec.status] }}
                </VTag>
                <VTag v-if="wish.spec.pinned" size="md" color="primary" variant="soft">
                  置顶
                </VTag>
                <VTag
                  v-if="wish.spec.visibility === 'private'"
                  size="md"
                  color="warning"
                  variant="outline"
                >
                  私密
                </VTag>
              </div>
              <div class="fp-wish-order-actions">
                <VButton
                  class="fp-drag-trigger"
                  variant="ghost"
                  size="sm"
                  shape="circle"
                  draggable="true"
                  :label="`拖动排序 ${wish.spec.title}`"
                  :disabled="reordering"
                  @dragstart="startWishDrag($event, wish)"
                  @dragend="endWishDrag"
                  @keydown.up.prevent.stop="moveWish(wish, -1)"
                  @keydown.down.prevent.stop="moveWish(wish, 1)"
                >
                  <template #icon>
                    <RiDragMoveLine />
                  </template>
                </VButton>
                <VButton
                  variant="ghost"
                  size="sm"
                  shape="circle"
                  label="上移"
                  :disabled="reordering"
                  @click="moveWish(wish, -1)"
                >
                  <template #icon>
                    <RiArrowUpLine />
                  </template>
                </VButton>
                <VButton
                  variant="ghost"
                  size="sm"
                  shape="circle"
                  label="下移"
                  :disabled="reordering"
                  @click="moveWish(wish, 1)"
                >
                  <template #icon>
                    <RiArrowDownLine />
                  </template>
                </VButton>
              </div>
            </header>
            <h3>{{ wish.spec.title }}</h3>
            <p class="fp-wish-region">{{ regionText(wish) }}</p>
            <div class="fp-wish-card-detail">
              <p v-if="wish.spec.description" class="fp-wish-description">
                {{ wish.spec.description }}
              </p>
              <div v-if="wish.spec.tags?.length" class="fp-group-card-types">
                <VTag
                  v-for="tag in wish.spec.tags"
                  :key="tag"
                  size="md"
                  color="neutral"
                  variant="outline"
                >
                  {{ tag }}
                </VTag>
              </div>
              <div class="fp-wish-meta">
                <span>{{ planText(wish) }}</span>
                <span v-if="wish.spec.status === 'visited'">
                  {{ wish.spec.realizedFootprintName || wish.spec.realizedGroupName
                    ? "已关联实现记录"
                    : "等待关联足迹" }}
                </span>
              </div>
            </div>
            <footer class="fp-wish-card-actions">
              <VButton
                size="sm"
                variant="ghost"
                :aria-pressed="!!wish.spec.pinned"
                @click="togglePinned(wish)"
              >
                {{ wish.spec.pinned ? "取消置顶" : "置顶" }}
              </VButton>
              <div>
                <VButton size="sm" variant="ghost" @click="openEdit(wish)">
                  <template #icon>
                    <RiPencilLine />
                  </template>
                  编辑
                </VButton>
                <VButton
                  v-if="wish.spec.visibility !== 'private'"
                  size="sm"
                  variant="ghost"
                  @click="openFrontend(wish)"
                >
                  <template #icon>
                    <RiExternalLinkLine />
                  </template>
                  前台
                </VButton>
                <VButton
                  size="sm"
                  color="danger"
                  variant="ghost"
                  @click="confirmDelete(wish)"
                >
                  <template #icon>
                    <RiDeleteBinLine />
                  </template>
                  删除
                </VButton>
              </div>
            </footer>
          </article>
        </div>
      </div>
    </section>

    <FootprintWishEditingModal
      v-model:visible="editorVisible"
      :wish="editingWish"
      :footprints="footprints"
      :groups="groups"
      @saved="handleSaved"
    />
  </div>
</template>
