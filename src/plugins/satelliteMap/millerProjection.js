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

// cspell:words unproject
const DEGREES_TO_RADIANS = Math.PI / 180;
const MAX_LATITUDE = 85;

export const MILLER_WORLD_BOUNDS = [
  [-MAX_LATITUDE, -180],
  [MAX_LATITUDE, 180]
];

let imageryPromise;

// Snyder's Miller cylindrical projection with longitude and northing in degrees.
function projectLatitude(latitude) {
  return Math.asinh(Math.tan(0.8 * latitude * DEGREES_TO_RADIANS)) / (0.8 * DEGREES_TO_RADIANS);
}

function unprojectLatitude(northing) {
  return Math.atan(Math.sinh(0.8 * northing * DEGREES_TO_RADIANS)) / (0.8 * DEGREES_TO_RADIANS);
}

export function createMillerCrs(leaflet) {
  return {
    ...leaflet.CRS.Simple,
    code: 'Miller',
    projection: {
      project({ lat, lng }) {
        return leaflet.point(lng, projectLatitude(lat));
      },
      unproject({ x, y }) {
        return leaflet.latLng(unprojectLatitude(y), x);
      }
    }
  };
}

export function getMillerOverviewZoom(width, height) {
  const scale = Math.min(width / 360, height / (2 * projectLatitude(MAX_LATITUDE)));

  return scale > 0 ? Math.log2(scale) : 0;
}

export function getMillerImagery() {
  imageryPromise ??= reprojectImagery().catch((error) => {
    imageryPromise = undefined;
    throw error;
  });

  return imageryPromise;
}

async function reprojectImagery() {
  const source = new Image();
  source.src = new URL('./blue-marble-mercator.jpg', import.meta.url).href;
  await source.decode();

  const northing = projectLatitude(MAX_LATITUDE);
  const canvas = document.createElement('canvas');
  canvas.width = source.naturalWidth;
  canvas.height = Math.round((canvas.width * 2 * northing) / 360);
  const context = canvas.getContext('2d');
  let sourceTop = mercatorRow(northing);

  // Longitude is linear in both projections, so only the image rows need resampling.
  for (let row = 0; row < canvas.height; row++) {
    const sourceBottom = mercatorRow(northing * (1 - (2 * (row + 1)) / canvas.height));
    context.drawImage(
      source,
      0,
      sourceTop,
      canvas.width,
      sourceBottom - sourceTop,
      0,
      row,
      canvas.width,
      1
    );
    sourceTop = sourceBottom;
  }

  return canvas.toDataURL('image/jpeg', 0.94);

  function mercatorRow(y) {
    const latitude = unprojectLatitude(y) * DEGREES_TO_RADIANS;

    return (0.5 - Math.asinh(Math.tan(latitude)) / (2 * Math.PI)) * source.naturalHeight;
  }
}
