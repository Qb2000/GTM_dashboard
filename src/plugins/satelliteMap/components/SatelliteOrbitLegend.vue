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
  <div
    class="c-satellite-orbit-legend"
    :style="legendColors"
    role="group"
    aria-label="Earth-fixed orbit legend"
  >
    <span><i class="power-on"></i>Power on</span>
    <span><i class="power-off"></i>Power off</span>
    <span v-if="satelliteScene.useSchedule"><i class="power-unknown"></i>No schedule</span>
    <span><i class="current"></i>Satellite</span>
    <span><i class="day-night"></i>Day / night</span>
    <label>
      <input
        :checked="overlays.groundTrack"
        type="checkbox"
        @change="$emit('update', { groundTrack: $event.target.checked })"
      />
      {{ dashboard ? '3D ground track' : 'Ground track' }}
    </label>
    <label v-for="contour in saaOverlays" :key="contour.key" :title="contour.label">
      <input
        :checked="overlays[contour.key]"
        type="checkbox"
        @change="$emit('update', { [contour.key]: $event.target.checked })"
      />
      <i class="saa" :style="{ '--saa': contour.color }"></i>{{ contour.model }} SAA
    </label>
  </div>
</template>

<script>
import { SAA_OVERLAYS } from '../saaContour.js';
import { POWER_OFF_COLOR, POWER_ON_COLOR, POWER_UNKNOWN_COLOR } from '../satelliteOrbit.js';

export default {
  inject: ['satelliteScene'],
  props: {
    overlays: { type: Object, required: true },
    dashboard: Boolean
  },
  emits: ['update'],
  data() {
    return {
      saaOverlays: SAA_OVERLAYS,
      legendColors: {
        '--power-on': POWER_ON_COLOR,
        '--power-off': POWER_OFF_COLOR,
        '--power-unknown': POWER_UNKNOWN_COLOR
      }
    };
  }
};
</script>

<style scoped>
.c-satellite-orbit-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 13px;
  align-items: center;
  font-size: 11px;
}

.c-satellite-orbit-legend span,
.c-satellite-orbit-legend label {
  display: flex;
  align-items: center;
  gap: 6px;
}

.c-satellite-orbit-legend label {
  pointer-events: auto;
  cursor: pointer;
}

.c-satellite-orbit-legend input {
  appearance: auto;
  accent-color: var(--accent);
  margin: 0;
}

.c-satellite-orbit-legend input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.c-satellite-orbit-legend i {
  display: inline-block;
  width: 14px;
  height: 2px;
  border-radius: 2px;
}

.power-on {
  background: var(--power-on);
}

.power-off {
  background: var(--power-off);
}

.power-unknown {
  background: var(--power-unknown);
}

.c-satellite-orbit-legend .saa {
  background: color-mix(in srgb, var(--saa) 30%, transparent);
  border: 1px solid var(--saa);
  height: 8px;
}

.c-satellite-orbit-legend .current {
  background: #fff;
  width: 6px;
  height: 6px;
  transform: rotate(45deg);
}

.c-satellite-orbit-legend .day-night {
  background: linear-gradient(90deg, #a2b5e3, #0b1020);
  border: 1px solid #7792b1;
  height: 8px;
}
</style>
