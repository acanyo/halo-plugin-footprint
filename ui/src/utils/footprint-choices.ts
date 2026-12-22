import type { FootprintWishStatus } from "@/api/models";

export type FootprintChoiceIcon = "public" | "private" | "wish" | "planning" | "booked" | "visited";

export interface FootprintChoiceOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  icon?: FootprintChoiceIcon;
}

export const VISIBILITY_CHOICE_OPTIONS: FootprintChoiceOption<"public" | "private">[] = [
  {
    value: "public",
    label: "公开",
    description: "显示在前台",
    icon: "public",
  },
  {
    value: "private",
    label: "私密",
    description: "仅后台可见",
    icon: "private",
  },
];

export const WISH_STATUS_CHOICE_OPTIONS: FootprintChoiceOption<FootprintWishStatus>[] = [
  {
    value: "wish",
    label: "心愿",
    description: "只是想去",
    icon: "wish",
  },
  {
    value: "planning",
    label: "计划中",
    description: "正在考虑时间",
    icon: "planning",
  },
  {
    value: "booked",
    label: "已订票",
    description: "交通或住宿已确定",
    icon: "booked",
  },
  {
    value: "visited",
    label: "已实现",
    description: "已经实际到访",
    icon: "visited",
  },
];
