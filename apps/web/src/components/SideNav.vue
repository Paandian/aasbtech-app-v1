<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

import type { AdminNavIconName } from '../lib/adminIcons';
import type { AdminTone } from '../lib/adminUi';
import type { RouteLocationRaw } from 'vue-router';

import AdminNavIcon from './AdminNavIcon.vue';

/**
 * Contextual navigation for a section with sub-pages. The admin dashboard passes themed groups; a caller with one flat
 * list still passes `items`. Groups without a title render as a standalone card (the Overview item).
 *
 * `collapsed` turns the nav into an icon rail. Groups start closed every time the section mounts: the admin landing is
 * the overview, so nothing is expanded until the caller asks for it (or a deep link opens the group that owns the
 * current route).
 */
export type SideNavItem = {
  label: string;
  to: RouteLocationRaw;
  icon?: AdminNavIconName;
  badge?: string | number;
  /** Marks an item only a super administrator can see, so the restriction is visible rather than implied. */
  locked?: boolean;
};

export type SideNavGroup = {
  id?: string;
  title?: string;
  icon?: AdminNavIconName;
  tone?: AdminTone;
  locked?: boolean;
  items: SideNavItem[];
};

const props = withDefaults(
  defineProps<{
    title?: string;
    /** Small uppercase line above the title. Defaults to the admin shell's wording. */
    eyebrow?: string;
    /** Noun used by the collapse control's accessible name, e.g. "workspace" or "admin". */
    menuName?: string;
    /** Show the hover/focus label beside rail icons. Enable only where the rail's container can overflow visibly. */
    railLabels?: boolean;
    items?: SideNavItem[];
    groups?: SideNavGroup[];
    collapsible?: boolean;
    collapsed?: boolean;
  }>(),
  { eyebrow: 'Control panel', menuName: 'admin', railLabels: false, collapsible: false, collapsed: false },
);

const emit = defineEmits<{ 'toggle-collapse': [] }>();

const route = useRoute();
const openKeys = ref<string[]>([]);

const rendered = computed<SideNavGroup[]>(() => {
  if (props.groups) return props.groups;
  return [{ items: props.items ?? [] }];
});

const standaloneItems = computed<SideNavItem[]>(() =>
  rendered.value.filter((group) => !group.title).flatMap((group) => group.items),
);

function groupKey(group: SideNavGroup, index: number): string {
  return group.id ?? group.title ?? `group-${String(index)}`;
}

function isOpen(key: string): boolean {
  return openKeys.value.includes(key);
}

function toggleGroup(key: string): void {
  openKeys.value = isOpen(key) ? openKeys.value.filter((entry) => entry !== key) : [...openKeys.value, key];
}

function openGroup(key: string): void {
  if (!isOpen(key)) openKeys.value = [...openKeys.value, key];
}

function itemRouteName(item: SideNavItem): string | null {
  const to = item.to;
  if (typeof to === 'string') return null;
  if (typeof to === 'object' && to !== null && 'name' in to && to.name !== undefined) return String(to.name);
  return null;
}

function groupIsActive(group: SideNavGroup): boolean {
  const current = route.name === undefined || route.name === null ? '' : String(route.name);
  return current !== '' && group.items.some((item) => itemRouteName(item) === current);
}

/** A group icon click in the rail opens the rail and reveals that group instead of navigating nowhere. */
function openFromRail(group: SideNavGroup, index: number): void {
  if (props.collapsed) emit('toggle-collapse');
  openGroup(groupKey(group, index));
}

watch(
  () => route.name,
  () => {
    const active = rendered.value.find((group) => group.title && groupIsActive(group));
    if (!active) return;
    openGroup(groupKey(active, rendered.value.indexOf(active)));
  },
  { immediate: true },
);
</script>

<template>
  <nav
    class="side-nav"
    :class="{ 'is-collapsed': collapsed, 'has-rail-labels': railLabels }"
    :aria-label="title ?? 'Section navigation'"
  >
    <div class="side-head">
      <div v-if="!collapsed" class="side-head-copy">
        <span class="side-eyebrow">{{ eyebrow }}</span>
        <span v-if="title" class="side-title">{{ title }}</span>
      </div>

      <button
        v-if="collapsible"
        class="side-collapse"
        type="button"
        :aria-label="collapsed ? `Expand the ${menuName} menu` : `Collapse the ${menuName} menu`"
        :title="collapsed ? 'Expand menu' : 'Collapse menu'"
        :aria-expanded="!collapsed"
        @click="emit('toggle-collapse')"
      >
        <AdminNavIcon :name="collapsed ? 'panelRight' : 'panelLeft'" />
      </button>
    </div>

    <template v-if="collapsed">
      <RouterLink
        v-for="item in standaloneItems"
        :key="item.label"
        class="side-rail-link"
        :to="item.to"
        active-class="is-current"
        :title="item.label"
        :aria-label="item.label"
        :data-label="item.label"
      >
        <AdminNavIcon :name="item.icon ?? 'overview'" />
      </RouterLink>

      <template v-for="(group, index) in rendered" :key="groupKey(group, index)">
        <button
          v-if="group.title"
          class="side-rail-group"
          :class="[`tone-${group.tone ?? 'blue'}`, { 'is-active': groupIsActive(group) }]"
          type="button"
          :title="group.locked ? `${group.title} (super administrator)` : group.title"
          :aria-label="`${group.title}${group.locked ? ' — super administrator' : ''}`"
          :data-label="group.locked ? `${group.title} (super)` : group.title"
          @click="openFromRail(group, index)"
        >
          <AdminNavIcon :name="group.icon ?? 'overview'" />
        </button>
      </template>
    </template>

    <template v-else>
      <template v-for="(group, index) in rendered" :key="groupKey(group, index)">
        <section
          v-if="group.title"
          class="side-group"
          :class="[
            `tone-${group.tone ?? 'blue'}`,
            { 'is-open': isOpen(groupKey(group, index)), 'is-active': groupIsActive(group) },
          ]"
        >
          <button
            class="side-group-head"
            type="button"
            :aria-expanded="isOpen(groupKey(group, index))"
            :aria-controls="`side-group-${index}`"
            @click="toggleGroup(groupKey(group, index))"
          >
            <span class="side-group-icon">
              <AdminNavIcon :name="group.icon ?? 'overview'" />
            </span>
            <span class="side-group-label">{{ group.title }}</span>
            <span v-if="group.locked" class="side-lock">Super</span>
            <AdminNavIcon class="side-group-chevron" name="chevron" />
          </button>

          <div v-show="isOpen(groupKey(group, index))" :id="`side-group-${index}`" class="side-items">
            <RouterLink
              v-for="item in group.items"
              :key="item.label"
              class="side-link"
              :to="item.to"
              active-class="is-current"
            >
              <span class="side-link-main">
                <AdminNavIcon class="side-item-icon" :name="item.icon ?? 'chevron'" />
                <span class="side-label">{{ item.label }}</span>
                <span v-if="item.locked" class="side-lock">Super</span>
              </span>
              <span v-if="item.badge !== undefined" class="side-badge">{{ item.badge }}</span>
            </RouterLink>
          </div>
        </section>

        <section v-else class="side-standalone" :class="`tone-${group.tone ?? 'blue'}`">
          <RouterLink
            v-for="item in group.items"
            :key="item.label"
            class="side-link is-standalone"
            :to="item.to"
            active-class="is-current"
          >
            <span class="side-link-main">
              <AdminNavIcon class="side-item-icon" :name="item.icon ?? 'overview'" />
              <span class="side-label">{{ item.label }}</span>
            </span>
            <span v-if="item.badge !== undefined" class="side-badge">{{ item.badge }}</span>
          </RouterLink>
        </section>
      </template>
    </template>
  </nav>
</template>

<style scoped>
.side-nav {
  display: grid;
  gap: var(--space-8);
  padding: var(--space-8);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  transition: padding 180ms var(--ease-out);
}

.side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-8);
  padding: 2px 2px 4px;
}

.side-head-copy {
  display: grid;
  gap: 1px;
  padding-left: 6px;
  min-width: 0;
}

.side-eyebrow {
  color: var(--color-ash-gray);
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.55px;
  text-transform: uppercase;
}

.side-title {
  color: var(--color-ink);
  font-size: 14px;
  font-weight: var(--weight-medium);
  line-height: 1.3;
}

.side-collapse {
  display: grid;
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid transparent;
  border-radius: var(--radius-nav);
  background: none;
  color: var(--color-graphite);
  cursor: pointer;
  transition:
    background 140ms var(--ease-out),
    color 140ms var(--ease-out),
    border-color 140ms var(--ease-out);
}

.side-collapse:hover {
  border-color: var(--color-hairline);
  background: var(--color-mist-panel);
  color: var(--color-ink);
}

/* Standalone card (Overview) ----------------------------------------------------------------------------------- */

.side-standalone {
  display: grid;
  gap: 2px;
  padding: 5px;
  border: 1px solid var(--tone-border, #d6e6f5);
  border-radius: var(--radius-card);
  background: var(--tone-wash, var(--color-info-wash));
}

.side-standalone .side-link {
  background: var(--color-paper);
}

.side-standalone .side-link.is-current {
  background: var(--color-paper);
  box-shadow: inset 3px 0 0 var(--tone, var(--color-primary));
}

/* Group card --------------------------------------------------------------------------------------------------- */

.side-group {
  overflow: hidden;
  border: 1px solid var(--tone-border, #d6e6f5);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.side-group.is-active {
  box-shadow: inset 3px 0 0 var(--tone, var(--color-primary));
}

.side-group-head {
  display: flex;
  width: 100%;
  align-items: center;
  gap: var(--space-8);
  padding: 7px 9px;
  border: 0;
  background: var(--tone-wash, var(--color-info-wash));
  color: var(--tone-ink, var(--color-primary));
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: filter 140ms var(--ease-out);
}

.side-group-head:hover {
  filter: saturate(1.2);
}

.side-group-icon {
  display: grid;
  width: 24px;
  height: 24px;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 7px;
  background: var(--color-paper);
  box-shadow: inset 0 0 0 1px var(--tone-border, #d6e6f5);
  color: var(--tone, var(--color-primary));
}

.side-group-label {
  flex: 1;
  overflow: hidden;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.45px;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
}

.side-group-chevron {
  width: 14px;
  height: 14px;
  color: var(--tone-ink, var(--color-primary));
  transition: transform 160ms var(--ease-out);
}

.side-group.is-open .side-group-chevron {
  transform: rotate(180deg);
}

.side-items {
  display: grid;
  gap: 2px;
  padding: 5px;
  background: var(--color-paper);
}

/* Links -------------------------------------------------------------------------------------------------------- */

.side-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-8);
  padding: 6px 8px;
  border-radius: 7px;
  color: var(--color-graphite);
  font-size: var(--text-ui);
  text-decoration: none;
  transition:
    background 140ms var(--ease-out),
    color 140ms var(--ease-out);
}

.side-link:hover {
  background: var(--tone-wash, var(--color-mist-panel));
  color: var(--tone-ink, var(--color-ink));
}

.side-link.is-current {
  background: var(--tone-wash, var(--color-info-wash));
  color: var(--tone-ink, var(--color-primary));
  font-weight: var(--weight-medium);
  box-shadow: inset 2px 0 0 var(--tone, var(--color-primary));
}

.side-link-main {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  gap: 7px;
}

.side-item-icon {
  width: 14px;
  height: 14px;
  color: var(--color-fog-gray);
  transition: color 140ms var(--ease-out);
}

.side-link:hover .side-item-icon,
.side-link.is-current .side-item-icon {
  color: var(--tone, var(--color-primary));
}

.side-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.side-lock {
  display: inline-flex;
  align-items: center;
  height: 16px;
  flex: 0 0 auto;
  padding: 0 5px;
  border-radius: var(--radius-pill);
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.2px;
  text-transform: uppercase;
}

.side-badge {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
  color: var(--color-graphite);
  font-size: 10px;
  font-weight: var(--weight-medium);
}

/* Folded rail -------------------------------------------------------------------------------------------------- */

.side-nav.is-collapsed {
  justify-items: center;
  gap: 6px;
  padding: 6px;
}

.is-collapsed .side-head {
  justify-content: center;
  padding: 0 0 2px;
}

.side-rail-link,
.side-rail-group {
  position: relative;
  display: grid;
  width: 42px;
  height: 42px;
  place-items: center;
  border: 1px solid transparent;
  border-radius: 10px;
  background: var(--color-paper);
  color: var(--color-graphite);
  cursor: pointer;
  text-decoration: none;
  transition:
    background 140ms var(--ease-out),
    border-color 140ms var(--ease-out),
    color 140ms var(--ease-out);
}

/* The collapsed rail relies on a hover/focus label so an icon is never the only explanation. */
.has-rail-labels .side-rail-link::after,
.has-rail-labels .side-rail-group::after {
  position: absolute;
  z-index: 60;
  top: 50%;
  left: calc(100% + 10px);
  padding: 5px 9px;
  border-radius: 6px;
  background: var(--color-ink);
  box-shadow: 0 6px 18px rgba(15, 23, 42, 0.16);
  color: var(--color-paper);
  content: attr(data-label);
  font-size: 11px;
  font-weight: var(--weight-medium);
  line-height: 1.2;
  opacity: 0;
  pointer-events: none;
  transform: translateY(-50%);
  transition: opacity 120ms var(--ease-out);
  visibility: hidden;
  white-space: nowrap;
}

.has-rail-labels .side-rail-link:hover::after,
.has-rail-labels .side-rail-link:focus-visible::after,
.has-rail-labels .side-rail-group:hover::after,
.has-rail-labels .side-rail-group:focus-visible::after {
  opacity: 1;
  visibility: visible;
}

.side-rail-link:hover {
  border-color: #d6e6f5;
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.side-rail-link.is-current {
  border-color: #d6e6f5;
  background: var(--color-info-wash);
  color: var(--color-primary);
  box-shadow: inset 0 0 0 1px var(--color-primary);
}

.side-rail-group {
  border-color: var(--tone-border, #d6e6f5);
  background: var(--tone-wash, var(--color-info-wash));
  color: var(--tone-ink, var(--color-primary));
}

.side-rail-group:hover {
  filter: saturate(1.2);
}

.side-rail-group.is-active {
  box-shadow: inset 0 0 0 1.5px var(--tone, var(--color-primary));
}

.is-collapsed .admin-nav-icon {
  width: 17px;
  height: 17px;
}
</style>
