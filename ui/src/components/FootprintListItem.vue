<script setup lang="ts">
/**
 * 足迹列表项。
 *
 * 单行视图：勾选框、封面、名称/地址/类型、省市、经纬度、访问时间，外加右侧操作。
 * 只负责渲染一条足迹并把动作原样抛给父级，自己不做任何请求，也不持有状态。
 */

import { computed } from "vue";
import { VButton, VDropdownItem, VEntity, VEntityField, VTag } from "@halo-dev/components";
import RiImageLine from "~icons/ri/image-line";
import RiPencilLine from "~icons/ri/pencil-line";
import { formatDatetime } from "@/utils/date";
import type { Footprint } from "@/api/models";

const props = withDefaults(
  defineProps<{
    footprint: Footprint;
    selected: boolean;
    geocoding: boolean;
    showOrganizeIssues?: boolean;
  }>(),
  {
    showOrganizeIssues: false,
  },
);

function imageUrl(value: unknown) {
  if (typeof value === "string") return value.trim();
  if (!value || typeof value !== "object") return "";
  const image = value as { url?: unknown; src?: unknown; thumbnail?: unknown };
  return String(image.url || image.src || image.thumbnail || "").trim();
}

const hasGalleryImage = computed(() =>
  Array.isArray(props.footprint.spec.galleryImages)
    ? props.footprint.spec.galleryImages.some((image) => !!imageUrl(image))
    : false,
);
const missingPhoto = computed(
  () => !String(props.footprint.spec.image || "").trim() && !hasGalleryImage.value,
);
const missingTicket = computed(() => !String(props.footprint.spec.ticketImage || "").trim());
const missingTransportTicket = computed(() => {
  const images = props.footprint.spec.transportTicketImages;
  return !Array.isArray(images) || !images.some((image) => !!imageUrl(image));
});

const emit = defineEmits<{
  (e: "update:selected", value: boolean): void;
  (e: "edit", footprint: Footprint): void;
  (e: "update-location", footprint: Footprint): void;
  (e: "geocode", footprint: Footprint): void;
}>();
</script>

<template>
  <VEntity class="fp-row" :is-selected="selected">
    <template #checkbox>
      <input
        :checked="selected"
        type="checkbox"
        :aria-label="`选择 ${footprint.spec.name}`"
        @change="emit('update:selected', ($event.target as HTMLInputElement).checked)"
      />
    </template>
    <template #start>
      <span class="fp-row-thumb">
        <img v-if="footprint.spec.image" :src="footprint.spec.image" alt="" loading="lazy" />
        <RiImageLine v-else width="18" height="18" aria-hidden="true" />
      </span>
      <VEntityField
        class="fp-row-main"
        :title="footprint.spec.name"
        :description="footprint.spec.address || '未填写地址'"
        @click="emit('edit', footprint)"
      >
        <template #extra>
          <div class="fp-row-tags">
            <VTag v-if="footprint.spec.footprintType" size="md" color="neutral" variant="outline">
              {{ footprint.spec.footprintType }}
            </VTag>
            <VTag
              v-if="missingPhoto"
              size="md"
              color="warning"
              variant="outline"
            >
              待补照片
            </VTag>
            <template v-if="showOrganizeIssues">
              <VTag v-if="missingTicket" size="md" color="warning" variant="outline">
                待补票根
              </VTag>
              <VTag v-if="missingTransportTicket" size="md" color="warning" variant="outline">
                待补车票
              </VTag>
            </template>
            <span
              v-if="footprint.metadata.deletionTimestamp"
              v-tooltip="'删除中'"
              class="fp-status-dot is-warning"
            />
          </div>
        </template>
      </VEntityField>
    </template>
    <template #end>
      <span class="fp-row-cell is-province" :class="{ 'is-missing': !footprint.spec.province }">
        {{
          [footprint.spec.province, footprint.spec.city].filter(Boolean).join(" · ") ||
          "省 / 市未解析"
        }}
      </span>
      <span class="fp-row-cell is-coords fp-num">
        {{ footprint.spec.longitude }}, {{ footprint.spec.latitude }}
      </span>
      <span class="fp-row-cell is-date fp-num">
        {{ formatDatetime(footprint.spec.createTime) }}
      </span>
      <VButton
        variant="ghost"
        size="sm"
        shape="circle"
        label="编辑"
        @click="emit('edit', footprint)"
      >
        <template #icon>
          <RiPencilLine />
        </template>
      </VButton>
    </template>
    <template #dropdownItems>
      <VDropdownItem @click="emit('update-location', footprint)">手动修正经纬度</VDropdownItem>
      <VDropdownItem :disabled="geocoding" @click="emit('geocode', footprint)">
        重新解析省 / 市
      </VDropdownItem>
    </template>
  </VEntity>
</template>
