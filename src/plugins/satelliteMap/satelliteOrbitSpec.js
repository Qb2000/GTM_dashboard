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

import { DEFAULT_TLE, normalizeConfiguration, parseTle, propagateTle } from './satelliteMath.js';
import { getSatelliteOrbit } from './satelliteOrbit.js';
import { enrichTrackPoint } from './spaceEnvironment.js';

describe('Satellite operation predictions', () => {
  const record = parseTle(DEFAULT_TLE);
  const timestamp = record.epochMs;

  it('uses the same transition points for the track colors and the power schedule', () => {
    const configuration = normalizeConfiguration({ trackFutureMinutes: 360, sampleMinutes: 0.25 });
    const orbit = getSatelliteOrbit(configuration, timestamp);

    expect(orbit.powerChanges.some(({ powerOn }) => powerOn)).toBeTrue();
    expect(orbit.powerChanges.some(({ powerOn }) => !powerOn)).toBeTrue();

    orbit.powerChanges.forEach((change, index) => {
      const preceding = orbit.futureTrack[index];
      const following = orbit.futureTrack[index + 1];

      expect(preceding.points.at(-1)).toBe(following.points[0]);
      expect(following.points[0].timestamp).toBe(change.timestamp);
      expect(following.powerOn).toBe(change.powerOn);
      expect(enrichTrackPoint(propagateTle(record, change.timestamp - 1000)).powerOn).toBe(
        preceding.powerOn
      );
      expect(enrichTrackPoint(propagateTle(record, change.timestamp + 1000)).powerOn).toBe(
        following.powerOn
      );
    });
  });

  it('partitions an orbit into predicted on and off time', () => {
    const { durations } = getSatelliteOrbit(normalizeConfiguration(), timestamp);
    const periodMs = ((2 * Math.PI) / record.meanMotionRadPerSecond) * 1000;

    expect(durations.powerOn).toBeGreaterThan(0);
    expect(durations.powerOff).toBeGreaterThan(0);
    expect(durations.powerOn + durations.powerOff).toBeCloseTo(periodMs);
    expect(durations.powerOn + durations.sunlit).toBeLessThanOrEqual(periodMs);
    expect(durations.saa).toBeGreaterThan(0);
  });

  it('keeps the current position and omits events when the future track is disabled', () => {
    const orbit = getSatelliteOrbit(normalizeConfiguration({ trackFutureMinutes: 0 }), timestamp);

    expect(orbit.futureTrack[0].points).toEqual([orbit.position]);
    expect(orbit.powerChanges).toEqual([]);
  });

  it('places MCC transitions between samples and leaves uncovered time unclassified', () => {
    const epoch = Math.round(timestamp);
    const commands = [
      { timestamp: epoch + 5000, powerOn: true },
      { timestamp: epoch + 9000, powerOn: false }
    ];
    const states = [
      { timestamp: epoch, powerOn: false },
      ...commands,
      { timestamp: epoch + 12000, powerOn: null }
    ];
    const range = { start: epoch - 60000, end: epoch + 60000 };
    const orbit = getSatelliteOrbit(normalizeConfiguration(), epoch + 7000, {
      schedule: { commands, states },
      range
    });

    expect(orbit.position.powerOn).toBeTrue();
    expect(orbit.pastTrack.map(({ powerOn }) => powerOn)).toEqual([null, false, true]);
    expect(orbit.futureTrack.map(({ powerOn }) => powerOn)).toEqual([true, false, null]);
    expect(orbit.pastTrack[2].points[0].timestamp).toBe(commands[0].timestamp);
    expect(orbit.futureTrack[1].points[0].timestamp).toBe(commands[1].timestamp);
    expect(orbit.durations.powerOn).toBe(4000);
    expect(orbit.durations.powerOff).toBe(8000);
    expect(orbit.powerChanges).toEqual(commands);
  });
});
