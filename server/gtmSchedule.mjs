import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const TIMELINE_FILE = /^FS8B_SDC_\d{8}_timeline\.json$/i;
const PROCEDURE_FILE = /^FS8BSPL_PROC\d{7}(?:F\d+)?(?:_OFF)?\.json$/i;

function parseUtc(value) {
  const parts = /^(\d{4})\/(?:(\d{2})\/(\d{2})|(\d{3})) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!parts) {
    throw new Error(`Invalid MCC UTC time: ${value}`);
  }

  const [year, month, day, ordinal, hours, minutes, seconds] = parts.slice(1).map(Number);
  const timestamp = Date.UTC(year, month ? month - 1 : 0, day || ordinal, hours, minutes, seconds);
  const date = new Date(timestamp);
  if (
    date.getUTCFullYear() !== year ||
    (month && (date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day)) ||
    date.getUTCHours() !== hours ||
    date.getUTCMinutes() !== minutes ||
    date.getUTCSeconds() !== seconds
  ) {
    throw new Error(`Invalid MCC UTC time: ${value}`);
  }

  return timestamp;
}

function offsetMilliseconds(value) {
  const parts = /^(\d+):([0-5]\d):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(value);
  if (!parts) {
    throw new Error(`Invalid procedure offset: ${value}`);
  }

  const [, hours, minutes, seconds, fraction = ''] = parts;
  return (
    ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 +
    Number(fraction.padEnd(3, '0'))
  );
}

function readPowerOffsets(procedure) {
  if (
    procedure.spacecraft !== 'FS8B' ||
    procedure.instrument !== 'GTM' ||
    !Array.isArray(procedure.sections)
  ) {
    throw new Error('Expected an FS8B GTM procedure');
  }

  let previousOffset = 0;
  const changes = [];
  for (const { lines } of procedure.sections) {
    for (const { offset, symbol, content } of lines) {
      const milliseconds = offsetMilliseconds(offset);
      if (symbol === '^') {
        previousOffset += milliseconds;
      } else if (symbol === '' || (symbol === '-' && milliseconds === 0)) {
        previousOffset = milliseconds;
      } else {
        throw new Error(`Unsupported procedure time symbol: ${symbol}`);
      }

      const command = /^\s*CMD\s+(CSPEUBON|CSPEUBOFF)\b/.exec(content);
      if (command) {
        changes.push({ offset: previousOffset, powerOn: command[1] === 'CSPEUBON' });
      }
    }
  }
  if (!changes.length) {
    throw new Error('No GTM power commands in procedure');
  }

  return changes;
}

export function readPowerTimeline(name, timeline, procedures) {
  if (
    timeline.spacecraft !== 'FS8B' ||
    timeline.instrument !== 'GTM' ||
    !Array.isArray(timeline.events)
  ) {
    throw new Error('Expected an FS8B GTM timeline');
  }
  const start = parseUtc(timeline.requestWindow?.start);
  const end = parseUtc(timeline.requestWindow?.end);
  if (end <= start) {
    throw new Error('Invalid MCC request window');
  }

  const events = timeline.events
    .flatMap(({ utc, procedure }) => {
      const baseTime = parseUtc(utc);
      const offsets = procedures.get(String(procedure).toLowerCase());
      if (!offsets) {
        throw new Error(`Missing or invalid procedure: ${procedure}`);
      }

      return offsets.map(({ offset, powerOn }) => ({
        timestamp: baseTime + offset,
        powerOn,
        procedure
      }));
    })
    .sort((first, second) => first.timestamp - second.timestamp);

  return {
    name,
    issuedAt: parseUtc(timeline.dateTime),
    start,
    end: Math.max(end, (events.at(-1)?.timestamp ?? start) + 1),
    events
  };
}

export function mergePowerTimelines(timelines) {
  const ordered = timelines
    .slice()
    .sort(
      (first, second) => second.issuedAt - first.issuedAt || second.name.localeCompare(first.name)
    );
  const edges = new Set(
    ordered.flatMap(({ start, end, events }) => [
      start,
      end,
      ...events.map(({ timestamp }) => timestamp)
    ])
  );
  const states = [];
  const commands = [];

  for (const timestamp of [...edges].sort((first, second) => first - second)) {
    const plan = ordered.find(({ start, end }) => start <= timestamp && timestamp < end);
    let powerOn = null;
    if (plan) {
      powerOn = false;
      for (const event of plan.events) {
        if (event.timestamp > timestamp) {
          break;
        }
        powerOn = event.powerOn;
        if (event.timestamp === timestamp) {
          commands.push(event);
        }
      }
    }
    if ((states.at(-1)?.powerOn ?? null) !== powerOn) {
      states.push({ timestamp, powerOn });
    }
  }
  return { states, commands };
}

export function createGtmScheduleMiddleware(projectRoot, overrides = {}) {
  let signature;
  let snapshot;
  let inFlight;

  async function refresh() {
    const config = JSON.parse(
      await readFile(path.join(projectRoot, 'gtm-schedule.config.json'), 'utf8')
    );
    const directory = path.resolve(
      projectRoot,
      overrides.inputDirectory || process.env.GTM_SCHEDULE_DIR || config.inputDirectory
    );
    const entries = await readdir(directory, { withFileTypes: true });
    const names = entries
      .filter(
        (entry) =>
          entry.isFile() && (TIMELINE_FILE.test(entry.name) || PROCEDURE_FILE.test(entry.name))
      )
      .map(({ name }) => name)
      .sort();
    const versions = await Promise.all(
      names.map(async (name) => {
        const info = await stat(path.join(directory, name));
        return [name, info.size, info.mtimeMs];
      })
    );
    const nextSignature = JSON.stringify([directory, versions]);
    if (nextSignature === signature) {
      return snapshot;
    }

    const procedures = new Map();
    const errors = [];
    const timelines = [];
    for (const name of names.filter((filename) => PROCEDURE_FILE.test(filename))) {
      try {
        const procedure = JSON.parse(await readFile(path.join(directory, name), 'utf8'));
        procedures.set(name.toLowerCase(), readPowerOffsets(procedure));
      } catch (error) {
        errors.push(`${name}: ${error.message}`);
      }
    }
    for (const name of names.filter((filename) => TIMELINE_FILE.test(filename))) {
      try {
        const timeline = JSON.parse(await readFile(path.join(directory, name), 'utf8'));
        timelines.push(readPowerTimeline(name, timeline, procedures));
      } catch (error) {
        errors.push(`${name}: ${error.message}`);
      }
    }

    const { states, commands } = mergePowerTimelines(timelines);
    const schedule = {
      states,
      commands,
      timelines: timelines.map(({ name, start, end }) => ({ name, start, end })),
      errors
    };
    const revision = createHash('sha256').update(JSON.stringify(schedule)).digest('hex');
    snapshot = { ...schedule, revision };
    // Retry a failed scan on the next poll, even if a write completed within the same timestamp.
    signature = errors.length ? undefined : nextSignature;

    return snapshot;
  }

  return async function gtmScheduleMiddleware(req, res, next) {
    if (req.url.split('?')[0] !== '/api/gtm-schedule') {
      next();
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.end(JSON.stringify({ error: 'Read-only API' }));
      return;
    }

    try {
      inFlight ??= refresh().finally(() => {
        inFlight = undefined;
      });
      res.end(JSON.stringify(await inFlight));
    } catch (error) {
      res.statusCode = 503;
      res.end(JSON.stringify({ error: error.message }));
    }
  };
}
