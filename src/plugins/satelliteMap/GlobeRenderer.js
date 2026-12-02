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
 * WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Open MCT includes source code licensed under additional open source
 * licenses. See the Open Source Licenses file (LICENSES.md) included with
 * this source code distribution or the Licensing information page available
 * at runtime from the About dialog for additional information.
 *****************************************************************************/

// cspell:words antimeridian fract highp
import { SAA_OVERLAYS } from './saaContour.js';
import { toEarthCartesian } from './satelliteMath.js';
import { POWER_COLORS } from './satelliteOrbit.js';

const TRACKS = Object.fromEntries(
  Object.entries({ true: 'powered', false: 'unpowered', null: 'unknown' }).map(([state, name]) => [
    state,
    { name, ground: `${name}Ground`, color: colorComponents(POWER_COLORS[state]) }
  ])
);
export const SUN_DISPLAY_DISTANCE = 4.8;
const ATMOSPHERE_RADIUS = 1.026;

const VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec3 position;
uniform vec3 cameraNormal;
uniform vec3 cameraRight;
uniform vec3 cameraUp;
uniform vec3 cameraTarget;
uniform vec4 projection;
uniform float cameraDistance;
uniform float pixelRatio;
uniform int material;
uniform vec3 sunlight;
out vec3 worldPosition;

void main() {
  worldPosition = position;
  if (material == 3) {
    worldPosition = sunlight * ${SUN_DISPLAY_DISTANCE};
  } else if (material == 4) {
    worldPosition *= ${ATMOSPHERE_RADIUS};
  }
  vec3 relativePosition = worldPosition - cameraTarget;
  float distance = cameraDistance - dot(relativePosition, cameraNormal);
  gl_Position = vec4(
    dot(relativePosition, cameraRight) * projection.x,
    dot(relativePosition, cameraUp) * projection.y,
    distance * projection.z + projection.w,
    distance
  );
  gl_PointSize = (material == 3 ? 72.0 : 24.0) * pixelRatio;
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
uniform int material;
uniform bool showGrid;
uniform bool showSaa;
uniform bool showAp8;
uniform sampler2D imagery;
uniform sampler2D saaOverlay;
uniform sampler2D ap8Overlay;
uniform vec4 lineColor;
uniform vec3 cameraNormal;
uniform vec3 cameraTarget;
uniform float cameraDistance;
uniform vec3 sunlight;
in vec3 worldPosition;
out vec4 color;

const float PI = 3.14159265359;

float gridLine(float angle) {
  float distance = abs(fract(angle + 0.5) - 0.5);
  return 1.0 - smoothstep(0.0, min(fwidth(angle) * 1.3, 0.05), distance);
}

void main() {
  vec3 cameraPosition = cameraTarget + cameraNormal * cameraDistance;
  if (material == 0) {
    color = lineColor;
  } else if (material == 1) {
    vec3 normal = normalize(worldPosition);
    float longitude = atan(normal.y, normal.x);
    float latitude = asin(clamp(normal.z, -1.0, 1.0));
    // The bundled Blue Marble mosaic uses Web Mercator.
    float sinLatitude = clamp(normal.z, -0.996272, 0.996272);
    float mercator = 0.5 - log((1.0 + sinLatitude) / (1.0 - sinLatitude)) / (4.0 * PI);
    float x = longitude / (2.0 * PI) + 0.5;
    vec2 uv = vec2(x, mercator);
    // Keep the mip level continuous where longitude wraps at the antimeridian.
    vec2 dx = dFdx(uv);
    vec2 dy = dFdy(uv);
    dx.x -= round(dx.x);
    dy.x -= round(dy.x);
    vec3 surface = textureGrad(imagery, uv, dx, dy).rgb;
    vec3 pole = mix(vec3(0.81, 0.88, 0.89), vec3(0.32, 0.53, 0.67), step(0.0, latitude));
    surface = mix(surface, pole, smoothstep(1.48, 1.56, abs(latitude)));
    float incidence = dot(normal, sunlight);
    float day = smoothstep(-0.085, 0.24, incidence);
    float illumination = 0.012 + 0.25 * day + 0.78 * pow(max(incidence, 0.0), 0.55);
    vec3 view = normalize(cameraPosition - worldPosition);
    float rim = pow(1.0 - max(0.0, dot(normal, view)), 2.7);
    float twilightAngle = incidence - 0.045;
    float twilight = exp(-45.0 * twilightAngle * twilightAngle);
    twilight *= smoothstep(-0.10, 0.04, incidence);
    vec3 haze = vec3(0.14, 0.29, 0.63) * (0.035 + 0.18 * rim) * day;
    haze += vec3(0.22, 0.075, 0.018) * twilight * (0.029 + 0.060 * rim);
    vec3 shaded = pow(pow(surface, vec3(2.2)) * illumination + haze, vec3(1.0 / 2.2));
    if (showGrid) {
      float parallels = gridLine(latitude * (6.0 / PI));
      float meridians = gridLine(longitude * (6.0 / PI));
      meridians *= smoothstep(0.0, 0.25, cos(latitude));
      float grid = max(parallels, meridians) * mix(0.025, 0.10, day);
      shaded = mix(shaded, vec3(0.58, 0.81, 0.93), grid);
    }
    if (showSaa) {
      vec4 saa = texture(saaOverlay, vec2(x, 0.5 - latitude / PI));
      shaded = mix(shaded, saa.rgb, saa.a);
    }
    if (showAp8) {
      vec4 ap8 = texture(ap8Overlay, vec2(x, 0.5 - latitude / PI));
      shaded = mix(shaded, ap8.rgb, ap8.a);
    }
    color = vec4(shaded, 1.0);
  } else if (material == 2) {
    vec2 offset = abs(gl_PointCoord - 0.5);
    float diamond = offset.x + offset.y;
    float core = 1.0 - smoothstep(0.17, 0.22, diamond);
    float outline = 1.0 - smoothstep(0.23, 0.28, diamond);
    float glow = (1.0 - smoothstep(0.11, 0.49, length(offset))) * 0.28;
    color = vec4(mix(lineColor.rgb, vec3(1.0), core), max(outline, glow));
  } else if (material == 3) {
    // The compressed display distance does not change which side of Earth the camera is on.
    float cameraSunward = dot(normalize(cameraPosition), sunlight);
    float visibility = smoothstep(0.0, 0.055, -cameraSunward);
    float radius = length(gl_PointCoord - 0.5);
    float disk = 1.0 - smoothstep(0.042, 0.085, radius);
    float innerGlow = exp(-90.0 * radius * radius) * 0.42;
    float outerGlow = max(0.0, exp(-16.0 * radius * radius) - exp(-4.0)) * 0.19;
    vec3 warmLight = mix(vec3(1.0, 0.44, 0.12), vec3(1.0, 0.97, 0.90), max(disk, innerGlow));
    color = vec4(warmLight, visibility * max(disk, innerGlow + outerGlow));
  } else {
    vec3 view = normalize(cameraPosition - worldPosition);
    // Use the ray's closest approach to Earth for the glow outside the limb.
    vec3 tangent = cameraPosition - view * dot(cameraPosition, view);
    float impact = length(tangent);
    if (impact < 0.998 || dot(view, worldPosition) <= 0.0) {
      discard;
    }
    float altitude = clamp((impact - 1.0) / (${ATMOSPHERE_RADIUS} - 1.0), 0.0, 1.0);
    float incidence = dot(tangent / impact, sunlight);
    float lit = smoothstep(-0.15, 0.65, incidence);
    float dusk = (1.0 - smoothstep(0.0, 0.42, abs(incidence - 0.08)));
    vec3 sky = mix(vec3(0.35, 0.57, 1.0), vec3(0.90, 0.49, 0.28), dusk * 0.45);
    color = vec4(sky, pow(1.0 - altitude, 2.6) * (0.035 + 0.63 * lit + 0.18 * dusk));
  }
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(message);
  }

  return shader;
}

function createProgram(gl) {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  let fragment;
  try {
    fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(message);
    }

    return program;
  } finally {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment ?? null);
  }
}

function sphereVertices() {
  const latitudeSteps = 64;
  const longitudeSteps = 128;
  const vertices = [];

  for (let row = 0; row < latitudeSteps; row++) {
    const south = (row / latitudeSteps) * 180 - 90;
    const north = ((row + 1) / latitudeSteps) * 180 - 90;
    for (let column = 0; column < longitudeSteps; column++) {
      const west = (column / longitudeSteps) * 360 - 180;
      const east = ((column + 1) / longitudeSteps) * 360 - 180;
      const southwest = toEarthCartesian({ latitude: south, longitude: west });
      const northwest = toEarthCartesian({ latitude: north, longitude: west });
      const southeast = toEarthCartesian({ latitude: south, longitude: east });
      const northeast = toEarthCartesian({ latitude: north, longitude: east });
      vertices.push(
        ...southwest,
        ...southeast,
        ...northwest,
        ...northwest,
        ...southeast,
        ...northeast
      );
    }
  }

  return vertices;
}

function colorComponents(hex) {
  return [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
}

function drawSaaOverlay({ key, polygons, color, fillOpacity }) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const context = canvas.getContext('2d');
  context.lineWidth = key === 'ap8' ? 3 : 4;
  context.lineJoin = 'round';

  context.beginPath();
  polygons.flat().forEach((points) => {
    points.forEach(([latitude, longitude], index) => {
      const x = ((longitude + 180) / 360) * canvas.width;
      const y = ((90 - latitude) / 180) * canvas.height;
      if (index === 0) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    });
    context.closePath();
  });
  context.fillStyle = color;
  context.globalAlpha = Math.min(1, fillOpacity * 2.5);
  context.fill('evenodd');
  context.strokeStyle = color;
  context.globalAlpha = 0.95;
  context.stroke();

  return canvas;
}

function toGroundCartesian({ latitude, longitude }) {
  // Keep ground tracks above the Earth mesh between samples.
  return toEarthCartesian({ latitude, longitude, altitudeKm: 22 });
}

export default class GlobeRenderer {
  constructor(canvas, onTextureLoaded, onTextureError) {
    const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) {
      throw new Error('WebGL 2 is unavailable.');
    }

    this.canvas = canvas;
    this.gl = gl;
    this.program = createProgram(gl);
    gl.useProgram(this.program);
    this.uniforms = Object.fromEntries(
      [
        'cameraNormal',
        'cameraRight',
        'cameraUp',
        'cameraTarget',
        'projection',
        'cameraDistance',
        'pixelRatio',
        'material',
        'showGrid',
        'showSaa',
        'showAp8',
        'lineColor',
        'sunlight'
      ].map((name) => [name, gl.getUniformLocation(this.program, name)])
    );
    gl.enableVertexAttribArray(0);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    this.geometry = Object.fromEntries(
      [
        'earth',
        'sun',
        ...Object.values(TRACKS).flatMap(({ name, ground }) => [name, ground]),
        'marker'
      ].map((name) => [name, { buffer: gl.createBuffer(), count: 0 }])
    );
    this.upload('earth', sphereVertices(), gl.STATIC_DRAW);
    // The vertex shader positions the distant light along the current Sun vector.
    this.upload('sun', [0, 0, 0], gl.STATIC_DRAW);
    this.saaTextures = SAA_OVERLAYS.map((overlay, index) => {
      const unit = index + 1;
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawSaaOverlay(overlay));
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.uniform1i(gl.getUniformLocation(this.program, `${overlay.key}Overlay`), unit);
      return texture;
    });
    gl.activeTexture(gl.TEXTURE0);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([30, 81, 113, 255])
    );
    this.image = new Image();
    this.image.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      onTextureLoaded();
    };
    this.image.onerror = onTextureError;
    this.image.src = new URL('./blue-marble-mercator.jpg', import.meta.url).href;
  }

  upload(name, vertices, usage = this.gl.DYNAMIC_DRAW) {
    const { gl } = this;
    const geometry = this.geometry[name];
    gl.bindBuffer(gl.ARRAY_BUFFER, geometry.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), usage);
    geometry.count = vertices.length / 3;
  }

  updateOrbit(track, position) {
    const vertices = Object.fromEntries(
      Object.values(TRACKS).flatMap(({ name, ground }) => [
        [name, []],
        [ground, []]
      ])
    );

    track.forEach(({ points, powerOn }) => {
      const style = TRACKS[powerOn];
      const orbit = vertices[style.name];
      const ground = vertices[style.ground];
      const coordinates = points.map(toEarthCartesian);
      const groundCoordinates = points.map(toGroundCartesian);

      for (let index = 1; index < points.length; index++) {
        orbit.push(...coordinates[index - 1], ...coordinates[index]);
        ground.push(...groundCoordinates[index - 1], ...groundCoordinates[index]);
      }
    });

    Object.entries(vertices).forEach(([name, coordinates]) => this.upload(name, coordinates));
    this.upload('marker', position ? toEarthCartesian(position) : []);
  }

  drawGeometry(name, mode, color) {
    const { gl, uniforms } = this;
    const { buffer, count } = this.geometry[name];
    if (!count) {
      return;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    if (color) {
      gl.uniform4fv(uniforms.lineColor, color);
    }

    gl.drawArrays(mode, 0, count);
  }

  draw({
    longitude,
    latitude,
    distance,
    target,
    far,
    sunlight,
    showGrid,
    showSaa,
    showAp8,
    showGroundTrack,
    powerOn
  }) {
    const { canvas, gl, uniforms } = this;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * pixelRatio);
    const height = Math.round(canvas.clientHeight * pixelRatio);
    if (!width || !height) {
      return;
    }

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const normal = toEarthCartesian({ latitude, longitude });
    const right = toEarthCartesian({ latitude: 0, longitude: longitude + 90 });
    const up = toEarthCartesian({ latitude: latitude + 90, longitude });
    const scale = 2.25;
    const near = 0.02;
    const farPlane = Math.max(far, distance + SUN_DISPLAY_DISTANCE + 1) + Math.hypot(...target);

    gl.viewport(0, 0, width, height);
    // eslint-disable-next-line no-bitwise
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform3fv(uniforms.cameraNormal, normal);
    gl.uniform3fv(uniforms.cameraRight, right);
    gl.uniform3fv(uniforms.cameraUp, up);
    gl.uniform3fv(uniforms.cameraTarget, target);
    gl.uniform1f(uniforms.cameraDistance, distance);
    gl.uniform1f(uniforms.pixelRatio, pixelRatio);
    gl.uniform4f(
      uniforms.projection,
      scale * Math.min(1, height / width),
      scale * Math.min(1, width / height),
      (farPlane + near) / (farPlane - near),
      (-2 * farPlane * near) / (farPlane - near)
    );

    gl.uniform3fv(uniforms.sunlight, sunlight);
    // The Earth and its tracks are drawn in front of the sky and atmosphere.
    gl.depthMask(false);
    gl.uniform1i(uniforms.material, 3);
    this.drawGeometry('sun', gl.POINTS);
    gl.uniform1i(uniforms.material, 4);
    this.drawGeometry('earth', gl.TRIANGLES);
    gl.depthMask(true);

    gl.uniform1i(uniforms.material, 1);
    gl.uniform1i(uniforms.showGrid, showGrid);
    gl.uniform1i(uniforms.showSaa, showSaa);
    gl.uniform1i(uniforms.showAp8, showAp8);
    this.drawGeometry('earth', gl.TRIANGLES);

    gl.uniform1i(uniforms.material, 0);
    if (showGroundTrack) {
      Object.values(TRACKS).forEach(({ ground, color }) => {
        this.drawGeometry(ground, gl.LINES, [...color, 0.55]);
      });
    }

    Object.values(TRACKS).forEach(({ name, color }) => {
      this.drawGeometry(name, gl.LINES, [...color, 1]);
    });
    gl.uniform1i(uniforms.material, 2);
    this.drawGeometry('marker', gl.POINTS, [...TRACKS[powerOn ?? null].color, 1]);
  }

  dispose() {
    const { gl } = this;
    this.image.onload = null;
    this.image.onerror = null;
    Object.values(this.geometry).forEach(({ buffer }) => gl.deleteBuffer(buffer));
    gl.deleteTexture(this.texture);
    this.saaTextures.forEach((texture) => gl.deleteTexture(texture));
    gl.deleteProgram(this.program);
  }
}
