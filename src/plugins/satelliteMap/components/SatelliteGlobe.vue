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
  <div class="c-satellite-globe abs">
    <canvas
      ref="globe"
      class="c-satellite-globe__canvas"
      :class="{ 'is-dragging': dragging }"
      tabindex="0"
      aria-label="3D Earth. Use the arrow keys to rotate, plus and minus to zoom, and Home to reset."
      @pointerdown="startPointer"
      @pointermove="movePointer"
      @pointerup="endPointer"
      @pointercancel="endPointer"
      @lostpointercapture="endPointer"
      @wheel.prevent="zoomWithWheel"
      @keydown="handleKey"
      @webglcontextlost.prevent="loseRenderer"
      @webglcontextrestored="initializeRenderer"
    ></canvas>
    <SatelliteOrbitInfo v-if="showHud" class="c-satellite-globe__position" />
    <div class="c-satellite-globe__controls" role="group" aria-label="Globe controls">
      <button
        v-for="control in controls"
        :key="control.label"
        :class="control.icon"
        :aria-label="control.label"
        :title="control.label"
        type="button"
        @click="control.action"
      ></button>
      <button
        class="icon-target"
        aria-label="Follow satellite"
        title="Follow satellite"
        :aria-pressed="following"
        :disabled="!position"
        type="button"
        @click="toggleFollowing"
      ></button>
      <button
        class="icon-map"
        aria-label="Center on SAA"
        title="Center on SAA"
        type="button"
        @click="centerOnSaa"
      ></button>
      <button
        class="icon-brightness"
        aria-label="Sun and Earth view"
        title="Sun and Earth view"
        type="button"
        @click="showSunAndEarth"
      ></button>
    </div>
    <div class="c-satellite-globe__footer">
      <SatelliteOrbitLegend
        v-if="showHud"
        class="c-satellite-globe__legend"
        :overlays="overlays"
        @update="Object.assign(overlays, $event)"
      />
      <div v-if="textureLoaded" class="c-satellite-globe__attribution">NASA Blue Marble</div>
    </div>
    <div v-if="globeError || orbitError" class="c-satellite-globe__message" role="alert">
      {{ globeError || orbitError }}
    </div>
  </div>
</template>

<script>
// cspell:words webglcontextrestored
import { reactive } from 'vue';

import GlobeRenderer, { SUN_DISPLAY_DISTANCE } from '../GlobeRenderer.js';
import { SAA_OVERLAYS } from '../saaContour.js';
import { toEarthCartesian } from '../satelliteMath.js';
import { getSunPosition } from '../spaceEnvironment.js';
import SatelliteOrbitInfo from './SatelliteOrbitInfo.vue';
import SatelliteOrbitLegend from './SatelliteOrbitLegend.vue';

const OVERVIEW_DISTANCE = 3.4;
const MIN_DISTANCE = 1.12;

export default {
  components: { SatelliteOrbitInfo, SatelliteOrbitLegend },
  inject: ['satelliteScene'],
  props: {
    showHud: { type: Boolean, default: true },
    overlays: {
      type: Object,
      default: () => reactive({ groundTrack: false, saa: true, ap8: true })
    }
  },
  data() {
    return {
      globeError: '',
      textureLoaded: false,
      dragging: false,
      following: false
    };
  },
  computed: {
    orbit() {
      return this.satelliteScene.orbit;
    },
    orbitError() {
      return this.satelliteScene.orbitError;
    },
    position() {
      return this.orbit?.position;
    },
    sunPosition() {
      return getSunPosition(this.satelliteScene.timestamp);
    },
    controls() {
      return [
        { icon: 'icon-plus', label: 'Zoom in', action: () => this.zoom(0.8) },
        { icon: 'icon-minus', label: 'Zoom out', action: () => this.zoom(1.25) },
        { icon: 'icon-reset', label: 'Reset view', action: this.resetView }
      ];
    }
  },
  watch: {
    satelliteScene: 'updateScene',
    'overlays.saa': 'scheduleDraw',
    'overlays.ap8': 'scheduleDraw',
    'overlays.groundTrack': 'scheduleDraw'
  },
  created() {
    this.camera = { latitude: 22, longitude: 120, distance: OVERVIEW_DISTANCE, target: [0, 0, 0] };
    this.pointers = new Map();
    this.orbitRadius = 1;
  },
  mounted() {
    this.initializeRenderer();
    this.resizeObserver = new ResizeObserver(this.scheduleDraw);
    this.resizeObserver.observe(this.$refs.globe);
  },
  beforeUnmount() {
    this.resizeObserver?.disconnect();
    window.cancelAnimationFrame(this.frame);
    this.renderer?.dispose();
  },
  methods: {
    initializeRenderer() {
      this.globeError = '';
      this.textureLoaded = false;
      try {
        this.renderer = new GlobeRenderer(
          this.$refs.globe,
          () => {
            this.textureLoaded = true;
            this.scheduleDraw();
          },
          () => {
            this.globeError = 'Earth imagery could not be loaded.';
          }
        );
      } catch (error) {
        console.error('Could not initialize the satellite globe.', error);
        this.globeError = '3D Earth requires a browser with WebGL 2 support.';
      }

      this.updateScene();
    },
    loseRenderer() {
      this.renderer?.dispose();
      this.renderer = undefined;
      this.globeError = 'The 3D graphics context was lost. Waiting for it to recover.';
    },
    updateScene() {
      const orbit = this.orbit;
      if (orbit) {
        const track = orbit.pastTrack.concat(orbit.futureTrack);
        const altitudeKm = Math.max(
          ...track.flatMap(({ points }) => points.map((point) => point.altitudeKm))
        );
        this.orbitRadius = toEarthCartesian({ latitude: 0, longitude: 0, altitudeKm })[0];
        this.renderer?.updateOrbit(track, this.position);

        if (!this.hasCentered) {
          this.resetView();
          this.hasCentered = true;
        } else if (this.following) {
          this.centerOnSatellite();
        }
      } else {
        this.orbitRadius = 1;
        this.following = false;
        this.renderer?.updateOrbit([]);
      }

      this.scheduleDraw();
    },
    scheduleDraw() {
      if (!this.renderer || this.frame) {
        return;
      }

      this.frame = window.requestAnimationFrame(() => {
        this.frame = undefined;
        this.renderer?.draw({
          ...this.camera,
          sunlight: toEarthCartesian(this.sunPosition),
          far: this.camera.distance + this.orbitRadius + 2,
          showGrid: this.satelliteScene.configuration.showGrid,
          showSaa: this.overlays.saa,
          showAp8: this.overlays.ap8,
          powerOn: this.position?.powerOn,
          showGroundTrack: this.overlays.groundTrack
        });
      });
    },
    resetView() {
      this.following = false;
      this.camera.latitude = Math.max(-75, Math.min(75, (this.position?.latitude ?? 8) + 14));
      this.camera.longitude = (this.position?.longitude ?? 148) - 28;
      this.camera.distance = Math.max(OVERVIEW_DISTANCE, this.orbitRadius * 2.7);
      this.camera.target = [0, 0, 0];
      this.scheduleDraw();
    },
    toggleFollowing() {
      this.following = !this.following;
      if (this.following) {
        this.centerOnSatellite();
      }
    },
    centerOnSatellite() {
      const { latitude, longitude } = this.position;
      this.camera.latitude = latitude;
      this.camera.longitude = longitude;
      this.camera.target = [0, 0, 0];
      this.zoom(1);
    },
    centerOnSaa() {
      if (!this.overlays.saa && !this.overlays.ap8) {
        this.overlays.saa = true;
      }

      const points = SAA_OVERLAYS.filter(({ key }) => this.overlays[key]).flatMap(({ polygons }) =>
        polygons.flat(2)
      );
      const latitudes = points.map(([latitude]) => latitude);
      const longitudes = points.map(([, longitude]) => longitude);
      this.camera.latitude = (Math.min(...latitudes) + Math.max(...latitudes)) / 2;
      this.camera.longitude = (Math.min(...longitudes) + Math.max(...longitudes)) / 2;
      this.camera.distance = OVERVIEW_DISTANCE;
      this.camera.target = [0, 0, 0];
      this.following = false;
      this.scheduleDraw();
    },
    showSunAndEarth() {
      const { longitude } = this.sunPosition;
      const { clientWidth: width, clientHeight: height } = this.$refs.globe;
      const scale = Math.min(1, height / Math.max(1, width));
      const sunlight = toEarthCartesian(this.sunPosition);
      const east = toEarthCartesian({ latitude: 0, longitude: longitude + 90 });
      // Keep the camera on the night side even with the offset that frames both bodies.
      const angle = (112 * Math.PI) / 180;
      const [x, y, z] = sunlight.map(
        (component, index) => component * Math.cos(angle) + east[index] * Math.sin(angle)
      );
      this.camera.latitude = (Math.asin(z) * 180) / Math.PI;
      this.camera.longitude = (Math.atan2(y, x) * 180) / Math.PI;
      this.camera.distance = Math.max(5.3, 7.65 * scale);
      this.camera.target = sunlight.map((component) => component * SUN_DISPLAY_DISTANCE * 0.34);
      this.following = false;
      this.scheduleDraw();
    },
    zoom(factor) {
      const surfaceLimit = Math.hypot(...this.camera.target) + MIN_DISTANCE;
      const minimum = this.following
        ? Math.max(surfaceLimit, Math.hypot(...toEarthCartesian(this.position)) + 0.08)
        : surfaceLimit;
      const maximum = Math.max(16, this.orbitRadius * 5);
      this.camera.distance = Math.max(minimum, Math.min(maximum, this.camera.distance * factor));
      this.scheduleDraw();
    },
    rotate(longitudeChange, latitudeChange) {
      this.following = false;
      this.camera.longitude = (this.camera.longitude + longitudeChange) % 360;
      this.camera.latitude = Math.max(-89.8, Math.min(89.8, this.camera.latitude + latitudeChange));
      this.scheduleDraw();
    },
    startPointer(event) {
      if (event.button !== 0) {
        return;
      }

      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      event.currentTarget.setPointerCapture(event.pointerId);
      this.dragging = true;
    },
    movePointer(event) {
      const previous = this.pointers.get(event.pointerId);
      if (!previous) {
        return;
      }

      const oldDistance = this.pinchDistance();
      const { clientX: x, clientY: y, currentTarget } = event;
      this.pointers.set(event.pointerId, { x, y });
      if (this.pointers.size > 1) {
        const distance = this.pinchDistance();
        if (distance > 0 && oldDistance > 0) {
          this.zoom(oldDistance / distance);
        }

        return;
      }

      const degreesPerPixel =
        130 / Math.max(1, Math.min(currentTarget.clientWidth, currentTarget.clientHeight));
      this.rotate((previous.x - x) * degreesPerPixel, (y - previous.y) * degreesPerPixel);
    },
    endPointer(event) {
      this.pointers.delete(event.pointerId);
      this.dragging = this.pointers.size > 0;
    },
    pinchDistance() {
      if (this.pointers.size < 2) {
        return 0;
      }

      const [first, second] = this.pointers.values();

      return Math.hypot(first.x - second.x, first.y - second.y);
    },
    zoomWithWheel(event) {
      const pixels = event.deltaY * [1, 16, this.$refs.globe.clientHeight][event.deltaMode];
      this.zoom(Math.exp(Math.max(-300, Math.min(300, pixels)) * 0.0015));
    },
    handleKey(event) {
      const rotation = {
        ArrowLeft: [-8, 0],
        ArrowRight: [8, 0],
        ArrowUp: [0, 8],
        ArrowDown: [0, -8]
      };
      if (Object.hasOwn(rotation, event.key)) {
        this.rotate(...rotation[event.key]);
      } else if (event.key === '+' || event.key === '=') {
        this.zoom(0.8);
      } else if (event.key === '-') {
        this.zoom(1.25);
      } else if (event.key === 'Home') {
        this.resetView();
      } else {
        return;
      }

      event.preventDefault();
    }
  }
};
</script>

<style scoped>
.c-satellite-globe {
  --panel: #0a1725ed;
  --border: #31465b;
  --muted: #a6bdcf;
  --ink: #eaf5ff;
  --accent: #5ce3ff;
  background: radial-gradient(ellipse at 54% 46%, #080c16, #020306 76%);
  color: var(--ink);
  container-type: size;
  isolation: isolate;
  overflow: hidden;
}

.c-satellite-globe__canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
}

.c-satellite-globe__canvas.is-dragging {
  cursor: grabbing;
}

.c-satellite-globe__canvas:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.c-satellite-globe__position,
.c-satellite-globe__legend,
.c-satellite-globe__controls,
.c-satellite-globe__message {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 6px 20px #0005;
}

.c-satellite-globe__position {
  position: absolute;
  top: 16px;
  left: 16px;
  max-width: calc(100% - 80px);
  max-height: calc(100% - 72px);
  overflow: auto;
  padding: 12px 15px;
  width: max-content;
  pointer-events: none;
}

.c-satellite-globe__attribution {
  color: var(--muted);
  font-size: 11px;
}

.c-satellite-globe__controls {
  position: absolute;
  top: 16px;
  right: 16px;
  display: grid;
  padding: 3px;
}

.c-satellite-globe__controls button {
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--ink);
  cursor: pointer;
  width: 32px;
  height: 32px;
}

.c-satellite-globe__controls button:not(:disabled):hover,
.c-satellite-globe__controls button[aria-pressed='true'] {
  background: #214057;
  color: var(--accent);
}

.c-satellite-globe__controls button:disabled {
  opacity: 0.4;
  cursor: default;
}

.c-satellite-globe__controls button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -1px;
}

.c-satellite-globe__footer {
  position: absolute;
  right: 16px;
  bottom: 16px;
  left: 16px;
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 5px 12px;
  pointer-events: none;
}

.c-satellite-globe__legend {
  padding: 7px 10px;
}

.c-satellite-globe__attribution {
  margin-left: auto;
}

.c-satellite-globe__message {
  position: absolute;
  top: 50%;
  left: 50%;
  width: max-content;
  max-width: calc(100% - 32px);
  padding: 8px 12px;
  color: #ffdcb4;
  transform: translate(-50%, -50%);
}

@container (width < 425px) or (height < 280px) {
  .c-satellite-globe__position,
  .c-satellite-globe__controls {
    top: 6px;
  }

  .c-satellite-globe__position {
    left: 6px;
    max-width: calc(100% - 52px);
    padding: 6px 8px;
    pointer-events: auto;
  }

  .c-satellite-globe__controls {
    right: 6px;
  }

  .c-satellite-globe__controls button {
    width: 27px;
    height: 25px;
  }

  .c-satellite-globe__footer {
    right: 6px;
    bottom: 6px;
    left: 6px;
  }
}
</style>
