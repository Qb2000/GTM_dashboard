/*****************************************************************************
 * Open MCT, Copyright (c) 2014-2024, United States Government
 * as represented by the Administrator of the National Aeronautics and Space
 * Administration. All rights reserved.
 *
 * Open MCT is licensed under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 * http://www.apache.org/licenses/LICENSE-2.0.
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS, WITHOUT
 * WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the
 * License for the specific language governing permissions and limitations
 * under the License.
 *
 * Open MCT includes source code licensed under additional open source
 * licenses. See the Open Source Licenses file (LICENSES.md) included with
 * this source code distribution or the Licensing information page available
 * at runtime from the About dialog for additional information.
 *****************************************************************************/

// cspell:words FORMOSAT
import mount from 'utils/mount';
import { onBeforeUnmount, onMounted, provide, shallowRef } from 'vue';

import SatelliteMapComponent from './components/SatelliteMap.vue';
import { getSatelliteTimestamp, normalizeConfiguration } from './satelliteMath.js';
import { getSatelliteOrbit } from './satelliteOrbit.js';

const EMPTY_SCHEDULE = { states: [], commands: [], timelines: [], errors: [] };
const SCHEDULE_REFRESH_MS = 5000;

function provideSatelliteScene(openmct, domainObject) {
  const scene = shallowRef();
  let configuration = normalizeConfiguration(domainObject.configuration);
  let refreshTimer;
  let scheduleTimer;
  let unobserveConfiguration;
  let schedule = EMPTY_SCHEDULE;
  let scheduleError = '';
  let scheduleRequest;

  function canUseSchedule() {
    if (configuration.powerSource === 'mcc') {
      return true;
    }

    const tleName = String(configuration.tle ?? '')
      .trimStart()
      .split(/\r?\n/, 1)[0];
    return (
      configuration.powerSource === 'auto' &&
      /\b(?:GTM|FS[ -]?8[AB]|FORMOSAT[ -]?8B)\b/i.test(`${domainObject.name ?? ''} ${tleName}`)
    );
  }

  function updateScene() {
    const time = openmct.time;
    const useSchedule =
      canUseSchedule() &&
      (configuration.powerSource === 'mcc' ||
        schedule.timelines.length > 0 ||
        schedule.errors.length > 0);
    const bounds =
      useSchedule && time.getMode() === 'fixed' && time.getTimeSystem()?.isUTCBased !== false
        ? time.getBounds()
        : undefined;
    const range =
      bounds &&
      Number.isFinite(bounds.start) &&
      Number.isFinite(bounds.end) &&
      bounds.start < bounds.end
        ? bounds
        : undefined;
    let timestamp = getSatelliteTimestamp(time);
    if (range) {
      timestamp = Math.max(range.start, Math.min(range.end, timestamp));
    }

    const current = scene.value;
    if (
      current?.timestamp === timestamp &&
      current.configuration === configuration &&
      current.schedule === schedule &&
      current.scheduleError === scheduleError &&
      current.range?.start === range?.start &&
      current.range?.end === range?.end
    ) {
      return;
    }

    const sceneInfo = { configuration, timestamp, range, schedule, scheduleError, useSchedule };
    try {
      const orbit = getSatelliteOrbit(configuration, timestamp, {
        schedule: useSchedule ? schedule : undefined,
        range
      });
      scene.value = { ...sceneInfo, orbit, orbitError: '' };
    } catch (error) {
      scene.value = { ...sceneInfo, orbit: undefined, orbitError: error.message };
    }
  }

  async function refreshSchedule() {
    if (scheduleRequest || !canUseSchedule()) {
      return;
    }
    const request = new AbortController();
    scheduleRequest = request;
    try {
      const response = await fetch('/api/gtm-schedule', { signal: request.signal });
      if (!response.ok) {
        throw new Error('MCC schedule unavailable');
      }
      const loaded = await response.json();
      if (
        typeof loaded.revision !== 'string' ||
        !Array.isArray(loaded.states) ||
        !Array.isArray(loaded.commands) ||
        !Array.isArray(loaded.timelines) ||
        !Array.isArray(loaded.errors)
      ) {
        throw new Error('Invalid MCC schedule data');
      }
      if (loaded.revision !== schedule.revision) {
        schedule = loaded;
      }
      scheduleError = '';
    } catch {
      scheduleError = 'MCC schedule unavailable';
    } finally {
      scheduleRequest = undefined;
      if (!request.signal.aborted) {
        updateScene();
      }
    }
  }

  function startRefreshTimer() {
    window.clearInterval(refreshTimer);
    refreshTimer = window.setInterval(updateScene, configuration.refreshSeconds * 1000);
  }

  function updateConfiguration(value) {
    configuration = normalizeConfiguration(value);
    updateScene();
    startRefreshTimer();
    refreshSchedule();
  }

  function handleBoundsChanged(bounds, isTick) {
    if (!isTick) {
      updateScene();
    }
  }

  updateScene();
  provide('satelliteScene', scene);

  onMounted(() => {
    unobserveConfiguration = openmct.objects.observe(
      domainObject,
      'configuration',
      updateConfiguration
    );
    openmct.time.on('boundsChanged', handleBoundsChanged);
    openmct.time.on('modeChanged', updateScene);
    openmct.time.on('timeOfInterest', updateScene);
    startRefreshTimer();
    refreshSchedule();
    scheduleTimer = window.setInterval(refreshSchedule, SCHEDULE_REFRESH_MS);
  });

  onBeforeUnmount(() => {
    unobserveConfiguration?.();
    window.clearInterval(refreshTimer);
    window.clearInterval(scheduleTimer);
    scheduleRequest?.abort();
    openmct.time.off('boundsChanged', handleBoundsChanged);
    openmct.time.off('modeChanged', updateScene);
    openmct.time.off('timeOfInterest', updateScene);
  });
}

export default function SatelliteMapViewProvider(
  openmct,
  { key = 'satellite-map', name = 'Satellite Map', component = SatelliteMapComponent } = {}
) {
  return {
    key,
    name,
    cssClass: 'icon-map',
    canView(domainObject) {
      return domainObject.type === 'satelliteMap';
    },
    view(domainObject) {
      let destroyComponent = null;

      return {
        show(element) {
          const { destroy } = mount(
            {
              el: element,
              components: {
                SatelliteView: component
              },
              provide: {
                openmct,
                domainObject
              },
              setup() {
                provideSatelliteScene(openmct, domainObject);
              },
              template: '<satellite-view></satellite-view>'
            },
            {
              app: openmct.app,
              element
            }
          );
          destroyComponent = destroy;
        },
        destroy() {
          if (destroyComponent) {
            destroyComponent();
          }
        }
      };
    }
  };
}
