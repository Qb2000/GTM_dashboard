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

import { generateGroundTrack, parseTle, propagateTle } from './satelliteMath.js';
import { enrichTrackPoint } from './spaceEnvironment.js';

export const POWER_ON_COLOR = '#40c4ff';
export const POWER_OFF_COLOR = '#ff1744';
export const POWER_UNKNOWN_COLOR = '#8799ae';

export const POWER_COLORS = {
  true: POWER_ON_COLOR,
  false: POWER_OFF_COLOR,
  null: POWER_UNKNOWN_COLOR
};

const BOUNDARY_ITERATIONS = 12;
const MILLISECONDS_PER_MINUTE = 60000;

const MAX_SCHEDULE_TRACK_SAMPLES = 5760;

export function getSatelliteOrbit(configuration, timestamp, { schedule, range } = {}) {
  const record = parseTle(configuration.tle);
  const periodMinutes = (2 * Math.PI) / record.meanMotionRadPerSecond / 60;
  // Dense samples keep state changes detectable even with coarse display settings.
  const step = Math.max(0.25, Math.min(configuration.sampleMinutes, periodMinutes / 90, 1));
  const currentOrbit = sampleTrack(periodMinutes / 2, periodMinutes / 2);
  const pastMinutes = range
    ? (timestamp - range.start) / MILLISECONDS_PER_MINUTE
    : configuration.trackPastMinutes;
  const futureMinutes = range
    ? (range.end - timestamp) / MILLISECONDS_PER_MINUTE
    : configuration.trackFutureMinutes;
  const pastTrack = buildTrack(pastMinutes, 0);
  const futureTrack = buildTrack(0, futureMinutes);
  let powerDurations;
  if (schedule) {
    powerDurations = { powerOn: 0, powerOff: 0, powerUnknown: 0 };
    const keys = { true: 'powerOn', false: 'powerOff', null: 'powerUnknown' };
    for (const { powerOn, points } of splitScheduleTrack(
      currentOrbit,
      schedule.states,
      positionAt
    )) {
      powerDurations[keys[powerOn]] += points.at(-1).timestamp - points[0].timestamp;
    }
  } else {
    const powerOn = activeDuration(currentOrbit, 'powerOn', positionAt);
    powerDurations = {
      powerOn,
      powerOff: Math.max(0, periodMinutes * MILLISECONDS_PER_MINUTE - powerOn)
    };
  }

  return {
    satelliteName: record.name,
    position: positionAt(timestamp),
    pastTrack,
    futureTrack,
    durations: {
      sunlit: activeDuration(currentOrbit, 'sunlit', positionAt),
      saa: activeDuration(currentOrbit, 'inSaa', positionAt),
      ...powerDurations
    },
    powerChanges: schedule
      ? schedule.commands.filter(
          (event) =>
            (range?.start ?? timestamp) <= event.timestamp &&
            event.timestamp <= (range?.end ?? timestamp + futureMinutes * MILLISECONDS_PER_MINUTE)
        )
      : futureTrack.slice(1).map(({ powerOn, points }) => ({
          timestamp: points[0].timestamp,
          powerOn
        }))
  };

  function sampleTrack(minutesBefore, minutesAfter) {
    return generateGroundTrack(
      record,
      timestamp,
      minutesBefore,
      minutesAfter,
      step,
      schedule ? MAX_SCHEDULE_TRACK_SAMPLES : undefined
    ).map(enrichTrackPoint);
  }

  function buildTrack(minutesBefore, minutesAfter) {
    const points = sampleTrack(minutesBefore, minutesAfter);
    return schedule
      ? splitScheduleTrack(points, schedule.states, positionAt)
      : splitPowerTrack(points, positionAt);
  }

  function positionAt(time) {
    const point = enrichTrackPoint(propagateTle(record, time));
    if (schedule) {
      point.powerOn = getScheduledPower(schedule.states, time);
      point.powerOff = point.powerOn === false;
    }

    return point;
  }
}

function getScheduledPower(states, timestamp) {
  for (let index = states.length - 1; index >= 0; index--) {
    if (states[index].timestamp <= timestamp) {
      return states[index].powerOn;
    }
  }
  return null;
}

function splitScheduleTrack(points, states, positionAt) {
  const start = points[0].timestamp;
  const end = points.at(-1).timestamp;
  let segment = { powerOn: getScheduledPower(states, start), points: [] };
  let index = 0;
  const segments = [segment];

  for (const { timestamp, powerOn } of states) {
    if (timestamp <= start || timestamp >= end) {
      continue;
    }
    while (points[index].timestamp < timestamp) {
      segment.points.push(points[index++]);
    }
    const boundary = positionAt(timestamp);
    segment.points.push(boundary);
    if (points[index].timestamp === timestamp) {
      index++;
    }
    segment = { powerOn, points: [boundary] };
    segments.push(segment);
  }
  segment.points.push(...points.slice(index));

  return segments;
}

function splitPowerTrack(points, positionAt) {
  let segment = { powerOn: points[0].powerOn, points: [points[0]] };
  const segments = [segment];

  for (let index = 1; index < points.length; index++) {
    const point = points[index];
    if (point.powerOn !== segment.powerOn) {
      const boundary = findStateBoundary(points[index - 1], point, 'powerOn', positionAt);
      segment.points.push(boundary);
      segment = { powerOn: point.powerOn, points: [boundary] };
      segments.push(segment);
    }

    segment.points.push(point);
  }

  return segments;
}

function activeDuration(points, property, positionAt) {
  let duration = 0;
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1];
    const end = points[index];
    if (start[property] && end[property]) {
      duration += end.timestamp - start.timestamp;
    } else if (start[property] !== end[property]) {
      const boundary = findStateBoundary(start, end, property, positionAt);
      duration += start[property]
        ? boundary.timestamp - start.timestamp
        : end.timestamp - boundary.timestamp;
    }
  }

  return duration;
}

function findStateBoundary(start, end, property, positionAt) {
  let lower = start.timestamp;
  let upper = end.timestamp;

  for (let iteration = 0; iteration < BOUNDARY_ITERATIONS; iteration++) {
    const midpoint = positionAt((lower + upper) / 2);
    if (midpoint[property] === start[property]) {
      lower = midpoint.timestamp;
    } else {
      upper = midpoint.timestamp;
    }
  }

  return positionAt((lower + upper) / 2);
}

export function formatOrbitDuration(durationMs) {
  const totalMinutes = Math.round(durationMs / MILLISECONDS_PER_MINUTE);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

export function getEnvironmentLabel(position) {
  if (!position) {
    return '--';
  }
  if (position.inSaa) {
    return position.sunlit ? 'SAA, sunlit' : 'SAA, eclipse';
  }

  return position.sunlit ? 'Sunlit' : 'Eclipse';
}
