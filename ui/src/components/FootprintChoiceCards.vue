<script setup lang="ts" generic="T extends string">
import type { Component } from "vue";
import RiCalendarLine from "~icons/ri/calendar-line";
import RiCheckLine from "~icons/ri/check-line";
import RiFlag2Line from "~icons/ri/flag-2-line";
import RiGlobalLine from "~icons/ri/global-line";
import RiHeart3Line from "~icons/ri/heart-3-line";
import RiLock2Line from "~icons/ri/lock-2-line";
import RiTicket2Line from "~icons/ri/ticket-2-line";
import type { FootprintChoiceIcon, FootprintChoiceOption } from "@/utils/footprint-choices";

const props = withDefaults(
  defineProps<{
    modelValue: T;
    options: FootprintChoiceOption<T>[];
    name: string;
    label: string;
    help?: string;
    variant?: "segmented" | "cards";
  }>(),
  {
    help: "",
    variant: "cards",
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: T];
}>();

const iconComponents: Record<FootprintChoiceIcon, Component> = {
  public: RiGlobalLine,
  private: RiLock2Line,
  wish: RiHeart3Line,
  planning: RiCalendarLine,
  booked: RiTicket2Line,
  visited: RiFlag2Line,
};

function select(value: T) {
  if (value !== props.modelValue) {
    emit("update:modelValue", value);
  }
}
</script>

<template>
  <div
    class="fp-choice-field"
    role="radiogroup"
    :aria-labelledby="`${name}-label`"
    :data-variant="variant"
  >
    <div :id="`${name}-label`" class="fp-choice-label">{{ label }}</div>
    <div class="fp-choice-grid">
      <label
        v-for="option in options"
        :key="option.value"
        class="fp-choice-card"
        :class="{ 'is-selected': modelValue === option.value }"
        :data-option="option.value"
      >
        <input
          class="fp-choice-input"
          type="radio"
          :name="name"
          :value="option.value"
          :checked="modelValue === option.value"
          :aria-describedby="help ? `${name}-help` : undefined"
          @change="select(option.value)"
        />
        <span v-if="option.icon" class="fp-choice-icon" aria-hidden="true">
          <component :is="iconComponents[option.icon]" />
        </span>
        <span class="fp-choice-copy">
          <strong>{{ option.label }}</strong>
          <small v-if="option.description">{{ option.description }}</small>
        </span>
        <span class="fp-choice-check" aria-hidden="true">
          <RiCheckLine />
        </span>
      </label>
    </div>
    <p v-if="help" :id="`${name}-help`" class="fp-choice-help">{{ help }}</p>
  </div>
</template>
