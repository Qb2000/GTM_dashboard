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
 WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the
 License for the specific language governing permissions and limitations
 under the License.

 Open MCT includes source code licensed under additional open source
 licenses. See the Open Source Licenses file (LICENSES.md) included with
 this source code distribution or the Licensing information page available
 at runtime from the About dialog for additional information.
-->

<template>
  <div class="c-satellite-split-viewport abs">
    <div class="c-satellite-split">
      <section class="c-satellite-split__pane" aria-label="2D Satellite Map">
        <SatelliteMap :show-hud="false" :show-saa="overlays.saa" :show-ap8="overlays.ap8" miller />
      </section>
      <section class="c-satellite-split__pane" aria-label="3D Earth">
        <SatelliteGlobe :show-hud="false" :overlays="overlays" />
      </section>
      <footer class="c-satellite-split__status" aria-label="Satellite dashboard information">
        <SatelliteOrbitInfo dashboard />
        <SatelliteOrbitLegend
          class="c-satellite-split__legend"
          :overlays="overlays"
          dashboard
          @update="Object.assign(overlays, $event)"
        />
      </footer>
    </div>
  </div>
</template>

<script>
import SatelliteGlobe from './SatelliteGlobe.vue';
import SatelliteMap from './SatelliteMap.vue';
import SatelliteOrbitInfo from './SatelliteOrbitInfo.vue';
import SatelliteOrbitLegend from './SatelliteOrbitLegend.vue';

export default {
  components: {
    SatelliteGlobe,
    SatelliteMap,
    SatelliteOrbitInfo,
    SatelliteOrbitLegend
  },
  data() {
    return {
      overlays: { groundTrack: false, saa: true, ap8: true }
    };
  }
};
</script>

<style scoped>
.c-satellite-split-viewport {
  display: grid;
  place-items: center;
  background: #050910;
  container-type: size;
}

.c-satellite-split {
  --border: #31465b;
  --muted: #a6bdcf;
  --ink: #eaf5ff;
  --accent: #5ce3ff;
  display: grid;
  width: min(100cqw, calc(100cqh * 16 / 9));
  aspect-ratio: 16 / 9;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-rows: minmax(0, 3fr) minmax(0, 1fr);
  gap: 1px;
  background: var(--border);
  color: var(--ink);
  container-type: size;
}

.c-satellite-split__pane {
  position: relative;
  overflow: hidden;
}

.c-satellite-split__status {
  grid-column: 1 / -1;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  gap: clamp(4px, 0.8cqw, 13px);
  min-height: 0;
  overflow: auto;
  padding: clamp(6px, 1.15cqw, 21px) clamp(8px, 1.45cqw, 27px) clamp(5px, 0.85cqw, 15px);
  background: #0a1522;
}

.c-satellite-split__legend {
  border-top: 1px solid var(--border);
  padding-top: clamp(4px, 0.8cqw, 13px);
  color: var(--muted);
  font-size: clamp(10px, 0.9cqw, 14px);
}
</style>
