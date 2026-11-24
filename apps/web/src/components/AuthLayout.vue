<script setup lang="ts">
import { PHASES } from '@aasb/contracts';

import BrandMark from './BrandMark.vue';

defineProps<{
  title: string;
  subtitle: string;
}>();

/** The live workflow, minus the two terminal states, as a quiet product detail rather than marketing copy. */
const phases = PHASES.filter((phase) => phase.code !== 'CANCELLED');
</script>

<template>
  <main class="auth">
    <div class="aurora" aria-hidden="true"></div>

    <div class="frame">
      <section class="story">
        <BrandMark />
        <h1>Every file,<br /><span>in its right place.</span></h1>
        <p class="story-copy">
          Bodily-injury case management for Malaysian loss adjusters. One workflow, one audit trail, one place to look.
        </p>

        <ol class="phases" aria-label="Casefile workflow">
          <li v-for="(phase, index) in phases" :key="phase.code">
            <span class="phase-index">{{ String(index + 1).padStart(2, '0') }}</span>
            <span class="phase-name">{{ phase.name_en }}</span>
          </li>
        </ol>
      </section>

      <section class="card" aria-labelledby="auth-title">
        <header class="card-head">
          <h2 id="auth-title">{{ title }}</h2>
          <p>{{ subtitle }}</p>
        </header>
        <slot />
      </section>
    </div>

    <footer class="foot">
      <span>AASB Online Reporting System</span>
      <span class="mono">V4 · Phase 3</span>
    </footer>
  </main>
</template>

<style scoped>
.auth {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
  overflow: hidden;
}

.aurora {
  position: absolute;
  top: 14%;
  right: 3%;
  width: 54%;
  height: 420px;
  background: var(--gradient-aurora);
  filter: blur(100px);
  opacity: 0.5;
  pointer-events: none;
  mask-image: radial-gradient(ellipse 62% 62% at 50% 52%, #000 28%, transparent 78%);
  -webkit-mask-image: radial-gradient(ellipse 62% 62% at 50% 52%, #000 28%, transparent 78%);
}

.frame {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 420px;
  align-items: center;
  gap: 72px;
  width: min(1080px, 100% - 64px);
  margin: auto;
  padding: 48px 0;
}

.story h1 {
  margin-top: 48px;
  font-size: var(--text-display);
  font-weight: var(--weight-medium);
  line-height: 1;
  letter-spacing: -2px;
}

.story h1 span {
  color: var(--color-ash-gray);
}

.story-copy {
  max-width: 40ch;
  margin-top: var(--space-24);
  color: var(--color-graphite);
  font-size: var(--text-body);
  line-height: 1.6;
}

.phases {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 var(--space-32);
  max-width: 520px;
  margin-top: var(--space-40);
  padding: 0;
  list-style: none;
  border-top: 1px solid var(--color-hairline);
}

.phases li {
  display: flex;
  align-items: baseline;
  gap: var(--space-12);
  padding: var(--space-8) 0;
  border-bottom: 1px solid var(--color-hairline);
}

.phase-index {
  color: var(--color-fog-gray);
  font-family: var(--font-mono);
  font-size: 10px;
}

.phase-name {
  font-size: var(--text-date);
  font-weight: var(--weight-w450);
}

.card {
  padding: var(--space-32);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow:
    var(--shadow-product-window),
    inset 0 0 0 1px rgba(0, 0, 0, 0.06);
  animation: rise 480ms var(--ease-out) 60ms both;
}

.card-head {
  display: grid;
  gap: var(--space-8);
  margin-bottom: var(--space-24);
}

.card-head h2 {
  font-size: var(--text-heading);
  letter-spacing: -0.28px;
}

.card-head p {
  color: var(--color-graphite);
  font-size: var(--text-ui);
  line-height: 1.54;
}

.foot {
  position: relative;
  z-index: 1;
  display: flex;
  justify-content: space-between;
  gap: var(--space-16);
  width: min(1080px, 100% - 64px);
  margin: 0 auto;
  padding: var(--space-22) 0 var(--space-24);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  border-top: 1px solid var(--color-hairline);
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
}

@media (max-width: 920px) {
  .aurora {
    top: 28%;
    right: -30%;
    width: 160%;
    height: 380px;
    opacity: 0.4;
  }

  .frame {
    grid-template-columns: 1fr;
    gap: var(--space-32);
    width: min(460px, 100% - 40px);
    padding: var(--space-32) 0;
  }

  .story h1 {
    margin-top: var(--space-32);
    font-size: 36px;
    letter-spacing: -1.2px;
  }

  .story-copy,
  .phases {
    display: none;
  }

  .card {
    padding: var(--space-24);
  }

  .foot {
    width: min(460px, 100% - 40px);
  }
}
</style>
