<script setup lang="ts">
/**
 * 旅程/收藏成员选择器。
 *
 * 左侧筛选和选择足迹，右侧持续展示已选路线。旅程按访问时间排序；
 * 收藏选择手动顺序时，可在右侧拖拽或使用方向键调整。
 */
import { VButton, VEmpty, VFilterDropdown, VPagination, VTag } from "@halo-dev/components";
import { computed, nextTick, ref, watch } from "vue";
import RiAddLine from "~icons/ri/add-line";
import RiCloseLine from "~icons/ri/close-line";
import RiDragMoveLine from "~icons/ri/drag-move-line";
import RiMapPinLine from "~icons/ri/map-pin-line";
import type { Footprint, Option } from "@/api/models";
import {
  MAX_GROUP_MEMBERS,
  groupRange,
  sortFootprintsForGroup,
  sortFootprintsByVisitTime,
  uniqueMemberNames,
  visitTimeOf,
} from "@/utils/footprint-groups";
import { formatDatetime } from "@/utils/date";

const props = defineProps<{
  modelValue: string[];
  footprints: Footprint[];
  footprintTypes?: Option[];
  groupType?: "trip" | "collection";
  max?: number;
  orderMode?: "time" | "manual";
}>();

const emit = defineEmits<{
  "update:modelValue": [value: string[]];
}>();

const MEMBER_PAGE_SIZE = 10;

const query = ref("");
const filterType = ref("");
const filterYear = ref("");
const activePane = ref<"browse" | "selected">("browse");
const browsePage = ref(1);
const selectedPage = ref(1);
const browseResultList = ref<HTMLElement>();
const selectedMemberList = ref<HTMLElement>();
const limitMessage = ref("");
const draggedName = ref("");
const dragOverName = ref("");

const footprintMap = computed(
  () => new Map(props.footprints.map((footprint) => [footprint.metadata.name, footprint])),
);
const selectedNames = computed(() => uniqueMemberNames(props.modelValue));
const selectedMembers = computed(() =>
  sortFootprintsForGroup(
    {
      apiVersion: "footprint.lik.cc/v1alpha1",
      kind: "FootprintGroup",
      metadata: { name: "picker" },
      spec: {
        groupType: props.groupType || (props.orderMode === "manual" ? "collection" : "trip"),
        memberOrderMode: props.orderMode === "manual" ? "manual" : "time",
        title: "picker",
        visibility: "private",
        memberNames: selectedNames.value,
      },
    },
    selectedNames.value
      .map((name) => footprintMap.value.get(name))
      .filter((item): item is Footprint => !!item),
  ),
);
const range = computed(() => groupRange(selectedMembers.value));
const firstMember = computed(() => selectedMembers.value[0]);
const lastMember = computed(() => selectedMembers.value[selectedMembers.value.length - 1]);
const selectedLabel = computed(() =>
  props.groupType === "collection" || props.orderMode === "manual" ? "已选收藏" : "已选路线",
);

const years = computed(() =>
  [
    ...new Set(
      props.footprints
        .map((footprint) => visitTimeOf(footprint).slice(0, 4))
        .filter((year) => /^\d{4}$/.test(year)),
    ),
  ].sort((a, b) => b.localeCompare(a)),
);
const typeFilterOptions = computed(() =>
  (props.footprintTypes || []).map((type) => ({
    label: type.label,
    value: type.value,
  })),
);
const yearFilterOptions = computed(() =>
  years.value.map((year) => ({
    label: year,
    value: year,
  })),
);

const searchResults = computed(() => {
  const keyword = query.value.trim().toLowerCase();
  // 候选项方便优先选择最近足迹；已选路线仍由 sortFootprintsForGroup 按时间正序排列。
  const latestFirst = sortFootprintsByVisitTime(props.footprints).reverse();
  return latestFirst.filter((footprint) => {
    if (filterType.value && footprint.spec.footprintType !== filterType.value) return false;
    if (filterYear.value && visitTimeOf(footprint).slice(0, 4) !== filterYear.value) return false;
    if (!keyword) return true;
    return [
      footprint.spec.name,
      footprint.spec.city,
      footprint.spec.province,
      footprint.spec.address,
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(keyword));
  });
});

const browsePageCount = computed(() =>
  Math.max(1, Math.ceil(searchResults.value.length / MEMBER_PAGE_SIZE)),
);
const pagedSearchResults = computed(() => {
  const start = (browsePage.value - 1) * MEMBER_PAGE_SIZE;
  return searchResults.value.slice(start, start + MEMBER_PAGE_SIZE);
});
const selectedPageCount = computed(() =>
  Math.max(1, Math.ceil(selectedMembers.value.length / MEMBER_PAGE_SIZE)),
);
const pagedSelectedMembers = computed(() => {
  const start = (selectedPage.value - 1) * MEMBER_PAGE_SIZE;
  return selectedMembers.value.slice(start, start + MEMBER_PAGE_SIZE);
});
const selectedPageOffset = computed(() => (selectedPage.value - 1) * MEMBER_PAGE_SIZE);

watch(
  () => props.modelValue,
  () => {
    limitMessage.value = "";
  },
);
watch([query, filterType, filterYear], () => {
  browsePage.value = 1;
});
watch(browsePageCount, (count) => {
  if (browsePage.value > count) browsePage.value = count;
});
watch(selectedPageCount, (count) => {
  if (selectedPage.value > count) selectedPage.value = count;
});
watch(browsePage, async () => {
  await nextTick();
  browseResultList.value?.scrollTo({ top: 0 });
});
watch(selectedPage, async () => {
  await nextTick();
  selectedMemberList.value?.scrollTo({ top: 0 });
});

function isSelected(name: string) {
  return selectedNames.value.includes(name);
}

function footprintImage(footprint: Footprint): string {
  const gallery = Array.isArray(footprint.spec.galleryImages) ? footprint.spec.galleryImages : [];
  for (const image of gallery) {
    const url = typeof image === "string" ? image : image?.url;
    if (url) return url;
  }
  return footprint.spec.image || "";
}

function footprintTypeLabel(value: string): string {
  return (props.footprintTypes || []).find((type) => type.value === value)?.label || value;
}

function toggle(name: string, selected: boolean) {
  const next = new Set(selectedNames.value);
  if (selected) {
    if (next.size >= (props.max || MAX_GROUP_MEMBERS)) {
      limitMessage.value = `最多选择 ${props.max || MAX_GROUP_MEMBERS} 条足迹`;
      return;
    }
    next.add(name);
  } else {
    next.delete(name);
  }
  limitMessage.value = "";
  emit("update:modelValue", [...next]);
}

function remove(name: string) {
  toggle(name, false);
}

function move(name: string, delta: number) {
  if (props.orderMode !== "manual") return;
  const ordered = selectedMembers.value.map((member) => member.metadata.name);
  const index = ordered.indexOf(name);
  const nextIndex = index + delta;
  if (index < 0 || nextIndex < 0 || nextIndex >= ordered.length) return;
  [ordered[index], ordered[nextIndex]] = [ordered[nextIndex], ordered[index]];
  emit("update:modelValue", ordered);
}

function startSelectedDrag(event: DragEvent, member: Footprint) {
  if (props.orderMode !== "manual") {
    event.preventDefault();
    return;
  }
  draggedName.value = member.metadata.name;
  dragOverName.value = "";
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", member.metadata.name);
  }
}

function dragOverSelected(event: DragEvent, member: Footprint) {
  if (props.orderMode !== "manual" || !draggedName.value) return;
  if (draggedName.value === member.metadata.name) return;
  event.preventDefault();
  dragOverName.value = member.metadata.name;
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
}

function dropSelected(event: DragEvent, target: Footprint) {
  if (props.orderMode !== "manual") return;
  event.preventDefault();
  const sourceName = draggedName.value || event.dataTransfer?.getData("text/plain") || "";
  draggedName.value = "";
  dragOverName.value = "";
  if (!sourceName || sourceName === target.metadata.name) return;
  const ordered = selectedMembers.value.map((member) => member.metadata.name);
  const from = ordered.indexOf(sourceName);
  const to = ordered.indexOf(target.metadata.name);
  if (from < 0 || to < 0) return;
  const [moved] = ordered.splice(from, 1);
  ordered.splice(to, 0, moved);
  emit("update:modelValue", ordered);
}

function endSelectedDrag() {
  draggedName.value = "";
  dragOverName.value = "";
}

function addVisible() {
  const next = new Set(selectedNames.value);
  const max = props.max || MAX_GROUP_MEMBERS;
  for (const footprint of searchResults.value) {
    if (next.size >= max) break;
    next.add(footprint.metadata.name);
  }
  limitMessage.value =
    searchResults.value.some((footprint) => !next.has(footprint.metadata.name)) && next.size >= max
      ? `最多选择 ${max} 条足迹`
      : "";
  emit("update:modelValue", [...next]);
}

function clearSelection() {
  emit("update:modelValue", []);
}
</script>

<template>
  <div class="fp-member-workbench" :data-pane="activePane">
    <div class="fp-member-mobile-tabs" role="group" aria-label="成员选择视图">
      <VButton
        block
        size="sm"
        shape="round"
        :color="activePane === 'browse' ? 'primary' : 'neutral'"
        :variant="activePane === 'browse' ? 'soft' : 'ghost'"
        :aria-pressed="activePane === 'browse'"
        @click="activePane = 'browse'"
      >
        选择足迹
      </VButton>
      <VButton
        block
        size="sm"
        shape="round"
        :color="activePane === 'selected' ? 'primary' : 'neutral'"
        :variant="activePane === 'selected' ? 'soft' : 'ghost'"
        :aria-pressed="activePane === 'selected'"
        @click="activePane = 'selected'"
      >
        {{ selectedLabel }} {{ selectedMembers.length }}
      </VButton>
    </div>
    <span v-if="limitMessage" class="fp-group-limit fp-member-limit" role="status">
      {{ limitMessage }}
    </span>

    <section class="fp-member-browse" aria-label="选择足迹">
      <header class="fp-member-pane-head">
        <div>
          <h4>选择足迹</h4>
          <span>{{ searchResults.length }} 条可选</span>
        </div>
        <VButton size="sm" variant="outline" @click="addVisible">
          <template #icon>
            <RiAddLine />
          </template>
          加入筛选结果
        </VButton>
      </header>

      <div class="fp-member-browse-tools">
        <div class="fp-member-search">
          <SearchInput v-model="query" sync placeholder="搜索名称、城市、省份或地址" />
        </div>

        <div class="fp-member-filters">
          <VFilterDropdown
            label="类型"
            aria-label="按足迹类型筛选"
            :model-value="filterType || undefined"
            :options="typeFilterOptions"
            show-clear-option
            clear-label="全部类型"
            variant="outline"
            @update:model-value="filterType = String($event || '')"
          />
          <VFilterDropdown
            label="年份"
            aria-label="按年份筛选"
            :model-value="filterYear || undefined"
            :options="yearFilterOptions"
            show-clear-option
            clear-label="全部年份"
            variant="outline"
            @update:model-value="filterYear = String($event || '')"
          />
        </div>
      </div>

      <div ref="browseResultList" class="fp-member-result-list" role="group" aria-label="可选足迹">
        <label
          v-for="footprint in pagedSearchResults"
          :key="footprint.metadata.name"
          class="fp-member-result"
          :class="{ 'is-selected': isSelected(footprint.metadata.name) }"
        >
          <input
            type="checkbox"
            :checked="isSelected(footprint.metadata.name)"
            @change="toggle(footprint.metadata.name, ($event.target as HTMLInputElement).checked)"
          />
          <span class="fp-member-thumb">
            <img
              v-if="footprintImage(footprint)"
              :src="footprintImage(footprint)"
              alt=""
              loading="lazy"
            />
            <RiMapPinLine v-else width="16" height="16" aria-hidden="true" />
          </span>
          <span class="fp-member-result-copy">
            <span class="fp-member-result-title">
              <strong>{{ footprint.spec.name }}</strong>
              <VTag
                v-if="footprint.spec.footprintType"
                class="fp-member-type-tag"
                size="md"
                color="neutral"
                variant="outline"
              >
                {{ footprintTypeLabel(footprint.spec.footprintType) }}
              </VTag>
            </span>
            <small>
              {{
                [footprint.spec.city, footprint.spec.province].filter(Boolean).join(" / ") ||
                "未解析地区"
              }}
            </small>
            <time v-if="visitTimeOf(footprint)" :datetime="visitTimeOf(footprint)">
              {{ formatDatetime(visitTimeOf(footprint)) }}
            </time>
          </span>
        </label>
        <VEmpty
          v-if="!searchResults.length"
          title="没有匹配的足迹"
          size="sm"
          :show-image="false"
        />
      </div>
      <div v-if="searchResults.length > MEMBER_PAGE_SIZE" class="fp-member-pagination">
        <VPagination
          v-model:page="browsePage"
          :size="MEMBER_PAGE_SIZE"
          :size-options="[MEMBER_PAGE_SIZE]"
          :total="searchResults.length"
          :show-total="false"
        />
      </div>
    </section>

    <section class="fp-member-selected" aria-label="已选择的足迹">
      <header class="fp-member-pane-head">
        <div>
          <h4>{{ selectedLabel }}</h4>
          <span>{{ selectedMembers.length }} 条</span>
        </div>
        <VButton
          v-if="selectedMembers.length"
          size="sm"
          variant="ghost"
          @click="clearSelection"
        >
          清空
        </VButton>
      </header>

      <div v-if="selectedMembers.length" class="fp-member-route-summary">
        <div>
          <span>{{ groupType === "collection" ? "首项" : "起点" }}</span>
          <strong>{{ firstMember?.spec.name }}</strong>
        </div>
        <span class="fp-member-route-arrow" aria-hidden="true">→</span>
        <div>
          <span>{{ groupType === "collection" ? "末项" : "终点" }}</span>
          <strong>{{ lastMember?.spec.name }}</strong>
        </div>
        <small v-if="range.start && range.end">
          {{ formatDatetime(range.start).slice(0, 10) }} 至
          {{ formatDatetime(range.end).slice(0, 10) }}，{{ range.days }} 天
        </small>
      </div>

      <ol v-if="selectedMembers.length" ref="selectedMemberList" class="fp-member-selected-list">
        <li
          v-for="(member, index) in pagedSelectedMembers"
          :key="member.metadata.name"
          :class="{
            'is-dragging': draggedName === member.metadata.name,
            'is-drag-over': dragOverName === member.metadata.name,
            'has-drag-handle': orderMode === 'manual',
          }"
          @dragover="dragOverSelected($event, member)"
          @drop="dropSelected($event, member)"
        >
          <VButton
            v-if="orderMode === 'manual'"
            class="fp-drag-trigger"
            variant="ghost"
            size="sm"
            shape="circle"
            draggable="true"
            :label="`拖动调整 ${member.spec.name} 的顺序`"
            @dragstart="startSelectedDrag($event, member)"
            @dragend="endSelectedDrag"
            @keydown.up.prevent="move(member.metadata.name, -1)"
            @keydown.down.prevent="move(member.metadata.name, 1)"
          >
            <template #icon>
              <RiDragMoveLine />
            </template>
          </VButton>
          <span class="fp-group-member-index" aria-hidden="true">
            {{ selectedPageOffset + index + 1 }}
          </span>
          <span class="fp-member-thumb">
            <img
              v-if="footprintImage(member)"
              :src="footprintImage(member)"
              alt=""
              loading="lazy"
            />
            <RiMapPinLine v-else width="16" height="16" aria-hidden="true" />
          </span>
          <span class="fp-member-result-copy">
            <strong>{{ member.spec.name }}</strong>
            <small>{{
              [member.spec.city, member.spec.province].filter(Boolean).join(" / ")
            }}</small>
            <time v-if="visitTimeOf(member)" :datetime="visitTimeOf(member)">
              {{ formatDatetime(visitTimeOf(member)) }}
            </time>
          </span>
          <VButton
            color="danger"
            variant="ghost"
            size="sm"
            shape="circle"
            :label="`移除 ${member.spec.name}`"
            @click="remove(member.metadata.name)"
          >
            <template #icon>
              <RiCloseLine />
            </template>
          </VButton>
        </li>
      </ol>
      <div v-if="selectedMembers.length > MEMBER_PAGE_SIZE" class="fp-member-pagination">
        <VPagination
          v-model:page="selectedPage"
          :size="MEMBER_PAGE_SIZE"
          :size-options="[MEMBER_PAGE_SIZE]"
          :total="selectedMembers.length"
          :show-total="false"
        />
      </div>
      <VEmpty
        v-if="!selectedMembers.length"
        :title="footprints.length ? '还没有选择成员' : '还没有可选择的足迹'"
        size="sm"
        :show-image="false"
      />
    </section>
  </div>
</template>
