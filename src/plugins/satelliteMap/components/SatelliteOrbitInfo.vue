<!--
 Open MCT, Copyright (c) 2014-2024, United States Government
 as represented by the Administrator of the National Aeronautics and Space
 Administration. All rights reserved.

 Open MCT is licensed under the Apache License, Version 2.0 (the
 "License"); you may not use this file except in compliance with the License.
 You may obtain a copy of the License at
 http://www.apache.org/licenses/LICENSE-2.0.

 Unless required by applicable law or agreed to in writing, software
 distributed under the License is distributed on an "AS IS" BASIS, WITHOUT
 WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 See the License for the specific language governing permissions and
 limitations under the License.

 Open MCT includes source code licensed under additional open source
 licenses. See the Open Source Licenses file (LICENSES.md) included with
 this source code distribution or the Licensing information page available
 at runtime from the About dialog for additional information.
-->

<template>
  <section
    class="c-satellite-orbit-info"
    :class="{ 'c-satellite-orbit-info--dashboard': dashboard }"
    :style="powerColors"
    aria-label="Satellite position"
  >
    <header class="c-satellite-orbit-info__identity">
      <h2>{{ satelliteName }}</h2>
      <time :datetime="sceneTime">{{ formatUtc(sceneTime) }} UTC</time>
      <div v-if="position" class="c-satellite-orbit-info__state">
        <strong :style="{ color: powerPalette[position.powerOn] }">{{ powerLabel }}</strong>
        <span>{{ environmentText }}</span>
      </div>
      <p class="c-satellite-orbit-info__source" :title="scheduleDetails">{{ sourceLabel }}</p>
    </header>
    <section v-if="position" class="c-satellite-orbit-info__location" aria-label="Coordinates">
      <h3 v-if="dashboard">Position</h3>
      <dl>
        <div>
          <dt>Latitude</dt>
          <dd>{{ position.latitude.toFixed(3) }}°</dd>
        </div>
        <div>
          <dt>Longitude</dt>
          <dd>{{ position.longitude.toFixed(3) }}°</dd>
        </div>
        <div>
          <dt>Altitude</dt>
          <dd>{{ Math.round(position.altitudeKm) }} km</dd>
        </div>
      </dl>
    </section>
    <section v-if="position" class="c-satellite-orbit-info__durations" aria-label="Time per orbit">
      <h3>Time per orbit</h3>
      <dl>
        <div>
          <dt>Power on</dt>
          <dd class="power-on">{{ durationText.powerOn }}</dd>
        </div>
        <div>
          <dt>Power off</dt>
          <dd class="power-off">{{ durationText.powerOff }}</dd>
        </div>
        <div>
          <dt>Sunlit</dt>
          <dd>{{ durationText.sunlit }}</dd>
        </div>
        <div>
          <dt>In AP9 SAA</dt>
          <dd>{{ durationText.saa }}</dd>
        </div>
        <div v-if="orbit.durations.powerUnknown > 0">
          <dt>No schedule</dt>
          <dd>{{ durationText.powerUnknown }}</dd>
        </div>
      </dl>
    </section>
    <details v-if="position" class="c-satellite-orbit-info__schedule" open>
      <summary>
        {{
          satelliteScene.useSchedule ? 'MCC power commands (UTC)' : 'Predicted power changes (UTC)'
        }}
      </summary>
      <ol v-if="powerChanges.length">
        <li v-for="(change, index) in powerChanges" :key="index">
          <time :datetime="change.isoTime" :title="change.procedure">{{
            formatUtc(change.isoTime, true)
          }}</time>
          <strong :class="change.powerOn ? 'power-on' : 'power-off'">
            {{ change.powerOn ? 'ON' : 'OFF' }}
          </strong>
        </li>
      </ol>
      <p v-else>
        {{
          satelliteScene.useSchedule
            ? 'No MCC power commands in this time span.'
            : 'No power changes in the future track.'
        }}
      </p>
    </details>
  </section>
</template>

<script>
import {
  formatOrbitDuration,
  getEnvironmentLabel,
  POWER_COLORS,
  POWER_OFF_COLOR,
  POWER_ON_COLOR
} from '../satelliteOrbit.js';

export default {
  inject: ['domainObject', 'satelliteScene'],
  props: {
    dashboard: Boolean
  },
  data() {
    return {
      powerColors: { '--power-on': POWER_ON_COLOR, '--power-off': POWER_OFF_COLOR },
      powerPalette: POWER_COLORS
    };
  },
  computed: {
    orbit() {
      return this.satelliteScene.orbit;
    },
    position() {
      return this.orbit?.position;
    },
    powerLabel() {
      return { true: 'Power ON', false: 'Power OFF', null: 'No schedule' }[this.position?.powerOn];
    },
    sourceLabel() {
      const { useSchedule, schedule, scheduleError, configuration } = this.satelliteScene;
      if (!useSchedule) {
        return configuration.powerSource === 'auto' && schedule.errors.length
          ? 'Environment model · MCC file errors'
          : 'Environment model';
      }
      if (scheduleError) {
        return 'MCC schedule · folder unavailable';
      }

      return schedule.errors.length
        ? `MCC schedule · ${schedule.errors.length} file errors`
        : `MCC schedule · ${schedule.timelines.length} timelines`;
    },
    scheduleDetails() {
      const { scheduleError, schedule, configuration } = this.satelliteScene;
      return configuration.powerSource === 'model'
        ? ''
        : [scheduleError, ...schedule.errors, ...schedule.timelines.map(({ name }) => name)]
            .filter(Boolean)
            .join('\n');
    },
    satelliteName() {
      return this.orbit?.satelliteName ?? (this.domainObject.name || 'Satellite');
    },
    sceneTime() {
      return new Date(this.satelliteScene.timestamp).toISOString();
    },
    environmentText() {
      return getEnvironmentLabel(this.position);
    },
    durationText() {
      return Object.fromEntries(
        Object.entries(this.orbit?.durations ?? {}).map(([state, duration]) => [
          state,
          formatOrbitDuration(duration)
        ])
      );
    },
    powerChanges() {
      return (this.orbit?.powerChanges ?? []).map((change) => ({
        ...change,
        isoTime: new Date(change.timestamp).toISOString()
      }));
    }
  },
  methods: {
    formatUtc(isoTime, includeMilliseconds = false) {
      const time = includeMilliseconds
        ? isoTime.slice(0, -1).replace(/\.000$/, '')
        : isoTime.slice(0, 19);
      return time.replace('T', ' ');
    }
  }
};
</script>

<style scoped>
.c-satellite-orbit-info {
  color: var(--ink);
}

.c-satellite-orbit-info h2 {
  color: inherit;
  font-size: 17px;
  line-height: 1.25;
  margin: 0;
  overflow-wrap: anywhere;
}

.c-satellite-orbit-info time,
.c-satellite-orbit-info dt,
.c-satellite-orbit-info h3,
.c-satellite-orbit-info__state span,
.c-satellite-orbit-info__source,
.c-satellite-orbit-info__schedule p {
  color: var(--muted);
  font-size: 11px;
}

.c-satellite-orbit-info h3 {
  margin: 0;
}

.c-satellite-orbit-info__source {
  margin: 6px 0 0;
  pointer-events: auto;
}

.c-satellite-orbit-info dl {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 16px;
  margin: 4px 0 0;
}

.c-satellite-orbit-info dd {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  margin: 2px 0 0;
}

.c-satellite-orbit-info__state {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 9px;
  align-items: baseline;
  margin-top: 8px;
}

.c-satellite-orbit-info__location,
.c-satellite-orbit-info__durations,
.c-satellite-orbit-info__schedule {
  border-top: 1px solid var(--border);
  margin-top: 9px;
  padding-top: 8px;
}

.c-satellite-orbit-info__schedule {
  font-size: 11px;
  pointer-events: auto;
}

.c-satellite-orbit-info__schedule summary {
  cursor: pointer;
  font-weight: 600;
}

.c-satellite-orbit-info__schedule summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.c-satellite-orbit-info__schedule ol {
  list-style: none;
  margin: 5px 0 0;
  max-height: min(84px, 18cqh);
  overflow: auto;
  overscroll-behavior: contain;
  padding: 0;
}

.c-satellite-orbit-info__schedule li {
  align-items: center;
  display: flex;
  font-variant-numeric: tabular-nums;
  gap: 12px;
  justify-content: space-between;
  padding: 2px 5px 2px 0;
}

.c-satellite-orbit-info__schedule p {
  margin: 5px 0 0;
}

.power-on {
  color: var(--power-on);
}

.power-off {
  color: var(--power-off);
}

.c-satellite-orbit-info--dashboard {
  display: grid;
  grid-template-columns: 1fr 1fr 1.18fr 1.32fr;
  align-items: start;
  min-height: 0;
  overflow: auto;
}

.c-satellite-orbit-info--dashboard h2 {
  font-size: clamp(17px, 1.65cqw, 28px);
  margin-bottom: 5px;
}

.c-satellite-orbit-info--dashboard time {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.c-satellite-orbit-info--dashboard .c-satellite-orbit-info__identity > time {
  font-size: clamp(11px, 1.05cqw, 17px);
}

.c-satellite-orbit-info--dashboard .c-satellite-orbit-info__location,
.c-satellite-orbit-info--dashboard .c-satellite-orbit-info__durations,
.c-satellite-orbit-info--dashboard .c-satellite-orbit-info__schedule {
  border-top: 0;
  border-left: 1px solid var(--border);
  margin: 0;
  padding: 0 clamp(8px, 1.3cqw, 24px);
  min-width: 0;
}

.c-satellite-orbit-info--dashboard dl {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 12px;
  margin-top: 8px;
}

.c-satellite-orbit-info--dashboard h3,
.c-satellite-orbit-info--dashboard summary {
  font-size: clamp(12px, 1cqw, 16px);
  line-height: 1.2;
}

.c-satellite-orbit-info--dashboard dd {
  font-size: clamp(12px, 1.25cqw, 21px);
  white-space: nowrap;
}

.c-satellite-orbit-info--dashboard dt,
.c-satellite-orbit-info--dashboard li time,
.c-satellite-orbit-info--dashboard li strong {
  font-size: clamp(10px, 0.89cqw, 15px);
}

.c-satellite-orbit-info--dashboard .c-satellite-orbit-info__schedule ol {
  max-height: 13cqh;
}

@container (width < 425px) or (height < 280px) {
  .c-satellite-orbit-info:not(.c-satellite-orbit-info--dashboard) h2 {
    font-size: 13px;
  }

  .c-satellite-orbit-info:not(.c-satellite-orbit-info--dashboard)
    :is(
      .c-satellite-orbit-info__location,
      .c-satellite-orbit-info__durations,
      .c-satellite-orbit-info__schedule
    ) {
    margin-top: 5px;
    padding-top: 4px;
  }
}

@container (width < 680px) {
  .c-satellite-orbit-info--dashboard {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .c-satellite-orbit-info--dashboard .c-satellite-orbit-info__durations {
    border-left: 0;
    padding-left: 0;
  }
}
</style>
