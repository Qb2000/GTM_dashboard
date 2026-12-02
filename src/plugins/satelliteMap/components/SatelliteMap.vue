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
  <div class="c-satellite-map-viewport abs" :class="{ 'c-satellite-map-viewport--miller': miller }">
    <div class="c-satellite-map">
      <div ref="map" class="c-satellite-map__leaflet" :aria-label="mapAriaLabel"></div>
      <div v-if="showHud" class="c-satellite-map__hud">
        <div class="c-satellite-map__title">{{ satelliteName }}</div>
        <div class="c-satellite-map__metric">
          <span>Lat</span>
          <strong>{{ latitudeText }}</strong>
        </div>
        <div class="c-satellite-map__metric">
          <span>Lon</span>
          <strong>{{ longitudeText }}</strong>
        </div>
        <div class="c-satellite-map__metric">
          <span>Alt</span>
          <strong>{{ altitudeText }}</strong>
        </div>
        <div class="c-satellite-map__metric">
          <span>State</span>
          <strong>{{ environmentText }}</strong>
        </div>
        <div v-if="satelliteScene.useSchedule && position" class="c-satellite-map__metric">
          <span>MCC power</span>
          <strong>{{ scheduledPowerText }}</strong>
        </div>
        <div class="c-satellite-map__metric">
          <span>Sunlit</span>
          <strong>{{ sunlitDurationText }}</strong>
        </div>
        <div class="c-satellite-map__metric">
          <span>AP9 SAA</span>
          <strong>{{ saaDurationText }}</strong>
        </div>
        <div class="c-satellite-map__metric">
          <span>Power-on</span>
          <strong>{{ powerOnDurationText }}</strong>
        </div>
        <div class="c-satellite-map__metric">
          <span>Power-off</span>
          <strong>{{ powerOffDurationText }}</strong>
        </div>
      </div>
      <div v-if="displayError" class="c-satellite-map__error" role="alert">
        {{ displayError }}
      </div>
    </div>
  </div>
</template>

<script>
// cspell:words Geographics Maxar
import {
  createMillerCrs,
  getMillerImagery,
  getMillerOverviewZoom,
  MILLER_WORLD_BOUNDS
} from '../millerProjection.js';
import { SAA_OVERLAYS } from '../saaContour.js';
import { formatOrbitDuration, getEnvironmentLabel, POWER_COLORS } from '../satelliteOrbit.js';
import { getNightPolygons } from '../spaceEnvironment.js';

const ESRI_WORLD_IMAGERY_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false';
const ESRI_ATTRIBUTION =
  'Tiles &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community';
const DEFAULT_CENTER = [0, 0];
const WORLD_BOUNDS = [
  [-85, -180],
  [85, 180]
];
const DEFAULT_ZOOM = 2;
const MAX_ZOOM = 18;
const WORLD_TILE_SIZE = 256;
const REGIONAL_IMAGERY_ZOOM = 8;
const BLUE_MARBLE_ATTRIBUTION = 'Blue Marble: NASA Earth Observatory / GIBS';

function getMinimumZoom(container) {
  const longestSide = Math.max(container.clientWidth, container.clientHeight, WORLD_TILE_SIZE);

  return Math.ceil(Math.log2(longestSide / WORLD_TILE_SIZE));
}

export default {
  inject: ['satelliteScene'],
  props: {
    showHud: {
      type: Boolean,
      default: true
    },
    showSaa: {
      type: Boolean,
      default: true
    },
    showAp8: {
      type: Boolean,
      default: true
    },
    miller: Boolean
  },
  data() {
    return {
      mapErrorMessage: '',
      hasCenteredMap: false
    };
  },
  computed: {
    orbit() {
      return this.satelliteScene.orbit;
    },
    position() {
      return this.orbit?.position;
    },
    satelliteName() {
      return this.orbit?.satelliteName ?? 'Satellite';
    },
    worldBounds() {
      return this.miller ? MILLER_WORLD_BOUNDS : WORLD_BOUNDS;
    },
    latitudeText() {
      return this.position ? `${this.position.latitude.toFixed(3)} deg` : '--';
    },
    longitudeText() {
      return this.position ? `${this.position.longitude.toFixed(3)} deg` : '--';
    },
    altitudeText() {
      return this.position ? `${Math.round(this.position.altitudeKm)} km` : '--';
    },
    sunlitDurationText() {
      return formatOrbitDuration(this.orbit?.durations.sunlit ?? 0);
    },
    saaDurationText() {
      return formatOrbitDuration(this.orbit?.durations.saa ?? 0);
    },
    powerOnDurationText() {
      return formatOrbitDuration(this.orbit?.durations.powerOn ?? 0);
    },
    powerOffDurationText() {
      return formatOrbitDuration(this.orbit?.durations.powerOff ?? 0);
    },
    environmentText() {
      return getEnvironmentLabel(this.position);
    },
    scheduledPowerText() {
      return { true: 'ON', false: 'OFF', null: 'No schedule' }[this.position?.powerOn];
    },
    displayError() {
      return this.mapErrorMessage || this.satelliteScene.orbitError;
    },
    mapAriaLabel() {
      if (this.displayError) {
        return `Satellite imagery map error: ${this.displayError}`;
      }

      return `Satellite imagery map for ${this.satelliteName}. Latitude ${this.latitudeText}. Longitude ${this.longitudeText}. Altitude ${this.altitudeText}. State ${this.environmentText}.`;
    }
  },
  watch: {
    showSaa: 'drawSaaContours',
    showAp8: 'drawSaaContours',
    satelliteScene(current, previous) {
      if (current.configuration.showGrid !== previous.configuration.showGrid) {
        this.drawGrid();
      }

      this.updateMapLayers();
    }
  },
  mounted() {
    this.initializeMap();
    this.resizeObserver = new ResizeObserver(this.invalidateMapSize);
    this.resizeObserver.observe(this.$refs.map);
    this.updateMapLayers();
  },
  beforeUnmount() {
    this.resizeObserver?.disconnect();
    this.leafletMap?.remove();
    this.leafletMap = undefined;
  },
  methods: {
    initializeMap() {
      const leaflet = window.L;

      if (!leaflet) {
        this.mapErrorMessage =
          'Leaflet is unavailable. Check the Leaflet CDN scripts in index.html.';

        return;
      }

      const minZoom = this.getOverviewZoom();
      this.leafletMap = leaflet.map(this.$refs.map, {
        attributionControl: true,
        center: DEFAULT_CENTER,
        crs: this.miller ? createMillerCrs(leaflet) : leaflet.CRS.EPSG3857,
        maxBounds: this.worldBounds,
        maxBoundsViscosity: 1,
        maxZoom: MAX_ZOOM,
        minZoom,
        trackResize: false,
        zoom: this.miller ? minZoom : Math.max(DEFAULT_ZOOM, minZoom),
        zoomSnap: this.miller ? 0 : 1,
        zoomDelta: this.miller ? 0.5 : 1
      });

      this.mapErrorMessage = '';
      if (this.miller) {
        this.drawMillerImagery(leaflet);
      } else {
        this.drawMercatorImagery(leaflet);
      }

      this.shadowLayer = leaflet.layerGroup().addTo(this.leafletMap);
      this.saaLayer = leaflet.layerGroup().addTo(this.leafletMap);
      this.gridLayer = leaflet.layerGroup().addTo(this.leafletMap);
      this.trackLayer = leaflet.layerGroup().addTo(this.leafletMap);
      this.positionLayer = leaflet.layerGroup().addTo(this.leafletMap);
      this.drawSaaContours();
      this.drawGrid();
    },
    getOverviewZoom() {
      const container = this.$refs.map;
      return this.miller
        ? getMillerOverviewZoom(container.clientWidth, container.clientHeight)
        : getMinimumZoom(container);
    },
    async drawMillerImagery(leaflet) {
      const map = this.leafletMap;
      try {
        const image = await getMillerImagery();
        if (this.leafletMap === map) {
          leaflet
            .imageOverlay(image, this.worldBounds, {
              alt: 'Blue Marble world imagery in Miller cylindrical projection',
              attribution: BLUE_MARBLE_ATTRIBUTION
            })
            .addTo(map)
            .bringToBack();
        }
      } catch {
        if (this.leafletMap === map) {
          this.mapErrorMessage = 'Earth imagery could not be loaded.';
        }
      }
    },
    drawMercatorImagery(leaflet) {
      // The bundled Web Mercator mosaic is one 2048px world tile at zoom 3.
      const blueMarbleUrl = new URL('../blue-marble-mercator.jpg', import.meta.url).href;
      leaflet
        .tileLayer(blueMarbleUrl, {
          attribution: BLUE_MARBLE_ATTRIBUTION,
          bounds: WORLD_BOUNDS,
          tileSize: 2048,
          minNativeZoom: 3,
          maxNativeZoom: 3,
          maxZoom: MAX_ZOOM,
          noWrap: true,
          zIndex: 0
        })
        .addTo(this.leafletMap);

      const imageryOptions = {
        attribution: ESRI_ATTRIBUTION,
        bounds: WORLD_BOUNDS,
        errorTileUrl: leaflet.Util.emptyImageUrl,
        maxZoom: MAX_ZOOM,
        noWrap: true
      };
      // Keep regional imagery visible beneath any missing high-resolution tiles.
      leaflet
        .tileLayer(ESRI_WORLD_IMAGERY_URL, {
          ...imageryOptions,
          maxNativeZoom: REGIONAL_IMAGERY_ZOOM,
          zIndex: 1
        })
        .addTo(this.leafletMap);
      leaflet
        .tileLayer(ESRI_WORLD_IMAGERY_URL, {
          ...imageryOptions,
          minZoom: REGIONAL_IMAGERY_ZOOM + 1,
          zIndex: 2
        })
        .addTo(this.leafletMap);
    },
    updateMapLayers() {
      if (!this.leafletMap || !window.L) {
        return;
      }

      this.shadowLayer.clearLayers();
      this.trackLayer.clearLayers();
      this.positionLayer.clearLayers();

      this.drawGroundShadow();
      if (this.orbit) {
        this.drawTrack(this.orbit.pastTrack);
        this.drawTrack(this.orbit.futureTrack);
      }
      this.drawSatellite();

      if (this.position && !this.hasCenteredMap && !this.miller) {
        this.leafletMap.panTo([this.position.latitude, this.position.longitude], {
          animate: false
        });
        this.hasCenteredMap = true;
      }
    },
    drawGroundShadow() {
      getNightPolygons(this.satelliteScene.timestamp).forEach((polygon) => {
        window.L.polygon(polygon, {
          color: '#000000',
          fillColor: '#000000',
          fillOpacity: 0.42,
          interactive: false,
          opacity: 0,
          stroke: false
        }).addTo(this.shadowLayer);
      });
    },
    drawSaaContours() {
      if (!this.saaLayer || !window.L) {
        return;
      }

      this.saaLayer.clearLayers();

      const visible = { saa: this.showSaa, ap8: this.showAp8 };
      SAA_OVERLAYS.filter(({ key }) => visible[key]).forEach((contour) => {
        window.L.polygon(contour.polygons, {
          color: contour.color,
          dashArray: contour.key === 'saa' ? '6 4' : undefined,
          fillColor: contour.color,
          fillOpacity: contour.fillOpacity,
          interactive: false,
          opacity: 0.95,
          weight: 2
        }).addTo(this.saaLayer);
      });
    },
    drawTrack(track) {
      track.forEach(({ points, powerOn }) => {
        this.splitAtDateline(points).forEach((segment) => {
          if (segment.length < 2) {
            return;
          }

          window.L.polyline(
            segment.map((point) => [point.latitude, point.longitude]),
            {
              color: POWER_COLORS[powerOn],
              interactive: false,
              opacity: 0.95,
              weight: 3
            }
          ).addTo(this.trackLayer);
        });
      });
    },
    drawSatellite() {
      if (!this.position) {
        return;
      }

      const latitudeLongitude = [this.position.latitude, this.position.longitude];

      window.L.circleMarker(latitudeLongitude, {
        color: '#ffffff',
        fillColor: POWER_COLORS[this.position.powerOn],
        fillOpacity: 1,
        radius: 7,
        weight: 3
      })
        .bindTooltip(this.satelliteName, {
          direction: 'top',
          offset: [0, -8],
          opacity: 0.92,
          permanent: false
        })
        .addTo(this.positionLayer);
    },
    drawGrid() {
      if (!this.gridLayer || !window.L) {
        return;
      }

      this.gridLayer.clearLayers();

      if (!this.satelliteScene.configuration.showGrid) {
        return;
      }

      for (let longitude = -180; longitude <= 180; longitude += 30) {
        window.L.polyline(
          [
            [-85, longitude],
            [85, longitude]
          ],
          this.gridStyle()
        ).addTo(this.gridLayer);
      }

      for (let latitude = -60; latitude <= 60; latitude += 30) {
        window.L.polyline(
          [
            [latitude, -180],
            [latitude, 180]
          ],
          this.gridStyle()
        ).addTo(this.gridLayer);
      }
    },
    gridStyle() {
      return {
        color: '#ffffff',
        interactive: false,
        opacity: 0.2,
        weight: 1
      };
    },
    splitAtDateline(points) {
      const segments = [];
      let currentSegment = [];

      points.forEach((point) => {
        const previousPoint = currentSegment[currentSegment.length - 1];

        if (previousPoint && Math.abs(point.longitude - previousPoint.longitude) > 180) {
          segments.push(currentSegment);
          currentSegment = [];
        }

        currentSegment.push(point);
      });

      if (currentSegment.length > 0) {
        segments.push(currentSegment);
      }

      return segments;
    },
    invalidateMapSize() {
      const map = this.leafletMap;
      const container = this.$refs.map;
      if (!map || !container.clientWidth || !container.clientHeight) {
        return;
      }

      const wasFullyZoomedOut = map.getZoom() === map.getMinZoom();
      const minZoom = this.getOverviewZoom();
      map.invalidateSize();
      if (map.getZoom() < minZoom) {
        map.setZoom(minZoom, { animate: false });
      }

      map.setMinZoom(minZoom);
      if (wasFullyZoomedOut && map.getZoom() > minZoom) {
        map.setZoom(minZoom, { animate: false });
      }

      map.panInsideBounds(map.options.maxBounds, { animate: false });
    }
  }
};
</script>

<style scoped>
.c-satellite-map-viewport {
  background: #070b0f;
  container-type: size;
}

.c-satellite-map {
  color: #f5f7fa;
  contain: layout paint;
  inset: 0;
  isolation: isolate;
  overflow: hidden;
  position: absolute;
  z-index: 0;
}

.c-satellite-map__leaflet {
  inset: 0;
  position: absolute;
  z-index: 0;
}

.c-satellite-map-viewport--miller .c-satellite-map__leaflet {
  background: #07111c;
}

.c-satellite-map__hud {
  background: rgba(7, 10, 13, 0.84);
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 4px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  display: grid;
  gap: 6px;
  max-height: calc(100% - 32px);
  max-width: calc(100% - 56px);
  min-width: min(190px, calc(100% - 56px));
  overflow: auto;
  overflow-wrap: anywhere;
  padding: 10px 12px;
  pointer-events: none;
  position: absolute;
  right: 12px;
  top: 12px;
  z-index: 2;
}

@container (width < 384px) or (height < 216px) {
  .c-satellite-map__hud {
    gap: 3px;
    padding: 6px 8px;
    pointer-events: auto;
  }
}

.c-satellite-map__title {
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.2;
}

.c-satellite-map__metric {
  align-items: baseline;
  display: flex;
  font-size: 12px;
  gap: 10px;
  justify-content: space-between;
  line-height: 1.2;
}

.c-satellite-map__metric span {
  color: rgba(245, 247, 250, 0.66);
}

.c-satellite-map__metric strong {
  color: #ffffff;
  font-weight: 600;
}

.c-satellite-map__error {
  background: rgba(82, 31, 31, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 4px;
  bottom: 12px;
  color: #ffffff;
  left: 12px;
  max-width: min(420px, calc(100% - 24px));
  padding: 10px 12px;
  position: absolute;
  z-index: 3;
}
</style>
